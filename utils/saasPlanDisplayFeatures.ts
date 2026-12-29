export type SaasPlanDisplayFeature = { text: string; featured: boolean };

export const PLAN_CARD_ANCESTOR_MAP: Record<string, string[]> = {
  cloud_growth: ['cloud_starter'],
  cloud_enterprise: ['cloud_starter', 'cloud_growth'],
  cloud_messaging_pro: ['cloud_messaging_basic'],
};

const INHERITANCE_HEADER_RE = /^همه\s*امکانات/;

export const normalizePlanFeatureBulletText = (text: string): string =>
  String(text ?? '')
    .toLowerCase()
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/[\u200c\u200f\u200e]+/g, ' ')
    .replace(/[.,،:؛!؟()\[\]{}\-+–—/\\|"'«»]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const parseSaasPlanDisplayFeatures = (raw: unknown): SaasPlanDisplayFeature[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, index) => {
      if (typeof item === 'string') return { text: item.trim(), featured: index < 6 };
      return {
        text: String((item as { text?: unknown } | null)?.text ?? '').trim(),
        featured: Boolean((item as { featured?: unknown } | null)?.featured),
      };
    })
    .filter((item) => item.text);
};

export const buildNonRepeatingPlanCardFeatures = (
  plans: Array<{ code?: string | null; display_features?: unknown }>,
): Map<string, SaasPlanDisplayFeature[]> => {
  const rawByCode = new Map<string, SaasPlanDisplayFeature[]>();
  for (const plan of plans) {
    const code = String(plan?.code ?? '').trim().toLowerCase();
    if (!code) continue;
    rawByCode.set(code, parseSaasPlanDisplayFeatures(plan?.display_features));
  }

  const result = new Map<string, SaasPlanDisplayFeature[]>();
  plans.forEach((plan, index) => {
    const code = String(plan?.code ?? '').trim().toLowerCase();
    const mapKey = code || `__idx_${index}`;
    const parsed = code ? (rawByCode.get(code) ?? []) : parseSaasPlanDisplayFeatures(plan?.display_features);
    const ancestors = code ? (PLAN_CARD_ANCESTOR_MAP[code] ?? []) : [];

    const seenInAncestors = new Set<string>();
    for (const ancestorCode of ancestors) {
      const ancestorFeatures = rawByCode.get(ancestorCode);
      if (!ancestorFeatures) continue;
      for (const item of ancestorFeatures) {
        if (INHERITANCE_HEADER_RE.test(item.text.trim())) continue;
        const normalized = normalizePlanFeatureBulletText(item.text);
        if (normalized) seenInAncestors.add(normalized);
      }
    }

    const seenInSelf = new Set<string>();
    const deduped: SaasPlanDisplayFeature[] = [];
    for (const item of parsed) {
      const isInheritanceHeader = INHERITANCE_HEADER_RE.test(item.text.trim());
      const normalized = normalizePlanFeatureBulletText(item.text);
      if (!normalized) continue;
      if (!isInheritanceHeader && (seenInAncestors.has(normalized) || seenInSelf.has(normalized))) {
        continue;
      }
      seenInSelf.add(normalized);
      deduped.push(item);
    }

    result.set(mapKey, deduped);
  });

  return result;
};

export const getPlanCardDisplayFeatures = (
  plan: { code?: string | null; display_features?: unknown },
  featureMap: Map<string, SaasPlanDisplayFeature[]>,
  fallbackIndex?: number,
): SaasPlanDisplayFeature[] => {
  const code = String(plan?.code ?? '').trim().toLowerCase();
  if (code && featureMap.has(code)) {
    return featureMap.get(code) ?? [];
  }
  if (typeof fallbackIndex === 'number' && featureMap.has(`__idx_${fallbackIndex}`)) {
    return featureMap.get(`__idx_${fallbackIndex}`) ?? [];
  }
  return parseSaasPlanDisplayFeatures(plan?.display_features);
};
