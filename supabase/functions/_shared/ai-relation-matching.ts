export type RankedRelationCandidate = {
  id: string;
  label: string;
  systemCode: string | null;
  score: number;
  exactNormalized: boolean;
};

const PERSIAN_DIGIT_MAP: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export const normalizePersianLookupText = (value: unknown): string => {
  return String(value ?? '')
    .replace(/[۰-۹٠-٩]/g, (digit) => PERSIAN_DIGIT_MAP[digit] || digit)
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
    .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200c\u200d\u200e\u200f]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
};

export const computeLookupTokens = (value: unknown): string[] => {
  const normalized = normalizePersianLookupText(value);
  if (!normalized) return [];
  return Array.from(new Set(normalized.split(' ').filter((token) => token.length >= 2)));
};

/** Select a few distinctive tokens to keep PostgREST candidate scans small and fast. */
export const pickRelationProbeTokens = (value: unknown, maxTokens = 2): string[] => {
  const tokens = computeLookupTokens(value)
    .filter((token) => token.length >= 3)
    .sort((a, b) => b.length - a.length);
  if (tokens.length > 0) return tokens.slice(0, maxTokens);
  return computeLookupTokens(value).slice(0, maxTokens);
};

const bigrams = (text: string): string[] => {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 2) return compact ? [compact] : [];
  const result: string[] = [];
  for (let i = 0; i < compact.length - 1; i += 1) {
    result.push(compact.slice(i, i + 2));
  }
  return result;
};

export const computeCharBigramSimilarity = (a: string, b: string): number => {
  const left = bigrams(a);
  const right = bigrams(b);
  if (!left.length || !right.length) return 0;
  const counts = new Map<string, number>();
  for (const gram of left) counts.set(gram, (counts.get(gram) || 0) + 1);
  let overlap = 0;
  for (const gram of right) {
    const count = counts.get(gram) || 0;
    if (count > 0) {
      overlap += 1;
      counts.set(gram, count - 1);
    }
  }
  return (2 * overlap) / (left.length + right.length);
};

export const scoreRelationTextMatch = (query: string, candidate: string): number => {
  const q = normalizePersianLookupText(query);
  const c = normalizePersianLookupText(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1;

  const qCompact = q.replace(/\s+/g, '');
  const cCompact = c.replace(/\s+/g, '');
  if (qCompact && qCompact === cCompact) return 1;

  const qTokens = computeLookupTokens(q);
  const cTokens = computeLookupTokens(c);
  const matchedTokens = qTokens.filter((qt) =>
    cTokens.some((ct) => ct === qt || (qt.length >= 3 && (ct.includes(qt) || qt.includes(ct))))
  ).length;
  const tokenCoverage = qTokens.length > 0 ? matchedTokens / qTokens.length : 0;
  const containsScore = (c.includes(q) || q.includes(c)) ? 0.82 : 0;
  const diceScore = computeCharBigramSimilarity(q, c);
  return Math.max(containsScore, tokenCoverage * 0.55 + diceScore * 0.45);
};

export const rankRelationCandidates = (
  query: string,
  rows: Array<Record<string, any>>,
  searchFields: string[],
  maxResults = 5,
): RankedRelationCandidate[] => {
  const normalizedQuery = normalizePersianLookupText(query);
  if (!normalizedQuery || !Array.isArray(rows) || rows.length === 0) return [];

  const byId = new Map<string, RankedRelationCandidate>();
  for (const row of rows) {
    const id = String(row?.id || '').trim();
    if (!id) continue;
    let bestScore = 0;
    let exactNormalized = false;
    for (const key of searchFields) {
      const value = row?.[key];
      if (!value) continue;
      const text = String(value).trim();
      const score = scoreRelationTextMatch(normalizedQuery, text);
      if (score >= 1) exactNormalized = true;
      if (score > bestScore) bestScore = score;
    }
    if (bestScore < 0.35 && !exactNormalized) continue;

    const systemCode = String(row?.system_code || '').trim() || null;
    const label = ['name', 'title', 'full_name', 'business_name', 'sku', 'invoice_number', 'system_code']
      .map((key) => String(row?.[key] || '').trim())
      .find(Boolean) || '[بدون عنوان]';

    const existing = byId.get(id);
    if (!existing || bestScore > existing.score) {
      byId.set(id, { id, label, systemCode, score: bestScore, exactNormalized });
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => Number(b.exactNormalized) - Number(a.exactNormalized) || b.score - a.score)
    .slice(0, maxResults);
};

export const formatRelationSuggestionsMessage = (
  fieldLabel: string,
  query: string,
  candidates: RankedRelationCandidate[],
): string => {
  const safeLabel = String(fieldLabel || 'ارتباط').trim() || 'ارتباط';
  const safeQuery = String(query || '').trim();
  const base = safeQuery
    ? `مقدار «${safeLabel}» («${safeQuery}») به‌صورت دقیق یا یکتا پیدا نشد.`
    : `مقدار «${safeLabel}» یکتا یا در دسترس نیست.`;

  if (!candidates.length) {
    return `${base} گزینهٔ مجاز را دقیق‌تر مشخص کنید.`;
  }

  const formatted = candidates
    .map((item) => item.systemCode && item.systemCode !== item.label
      ? `«${item.label}» (${item.systemCode})`
      : `«${item.label}»`)
    .join('، ');

  return `${base} نزدیک‌ترین گزینه‌های مجاز: ${formatted}. لطفاً نام یا کد دقیق را مشخص کنید.`;
};
