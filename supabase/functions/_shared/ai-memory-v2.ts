// Long-Term Memory v2 (Mem0-inspired, Persian-safe, multi-tenant).
// Fixes the noisy regex auto-capture bug by:
// 1) Never dumping casual raw user messages containing "همیشه" / "دوست دارم" into permanent memory.
// 2) Providing explicit structured memory tools (remember_preference, recall_memories, forget_memory).
// 3) Reconciling candidates (ADD / UPDATE / NOOP) to prevent duplicate/contradicting entries.
// 4) Relevance-based top-K retrieval (max 5 items, tight char budget) instead of blindly stuffing 15 old items.

export type MemoryScope = 'user' | 'org';
export type MemoryCategory = 'preference' | 'workflow_rule' | 'terminology' | 'correction';
export type MemoryStatus = 'active' | 'superseded' | 'archived';

export type StructuredAiMemory = {
  id: string;
  org_id?: string;
  user_id?: string;
  content: string;
  source: 'manual' | 'ai';
  scope: MemoryScope;
  category: MemoryCategory;
  status: MemoryStatus;
  confidence: number;
  keywords: string[];
  usage_count: number;
  last_used_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export const MEMORY_V2_MAX_CONTENT_CHARS = 240;
export const MEMORY_V2_PROMPT_MAX_ITEMS = 5;
export const MEMORY_V2_PROMPT_MAX_CHARS = 1200;

const SENSITIVE_MEMORY_RE =
  /(?:رمز\s*عبور|پسورد|password|secret|api[_\s-]?key|bearer\s+[a-z0-9._-]+|sk-[a-z0-9]{12,}|کد\s*ملی|شماره\s*کارت|شبا|ir\d{22,24}|cvv2?)/i;

// Transient request verbs / question markers that indicate a one-off task, NOT a durable preference.
const TRANSIENT_TASK_RE =
  /(?:چقدر|چندتا|چند\s*تا|نشون\s*بده|نشان\s*بده|بیار|بفرست|گزارش\s*(?:امروز|دیروز|این\s*ماه)|ثبت\s*کن|حذف\s*کن|ویرایش\s*کن|فاکتور\s*بزن|\?|؟)/i;

// Strict explicit directive: only triggers when the user explicitly commands the AI to remember a rule.
const EXPLICIT_DIRECTIVE_RE =
  /^(?:لطفاً\s*|لطفا\s*)?(?:یادت\s*باشه|به\s*خاطر\s*بسپار|به\s*یاد\s*بسپار|از\s*این\s*به\s*بعد\s*(?:همیشه\s*)?(?:برام|برای\s*من|پاسخ|خروجی|متن|فرمت|گزارش))/i;

const PERSIAN_STOPWORDS = new Set([
  'از', 'به', 'در', 'با', 'برای', 'که', 'این', 'آن', 'را', 'و', 'یا', 'تا', 'بر', 'هم',
  'است', 'هست', 'بود', 'شد', 'شود', 'می', 'کن', 'کنید', 'بده', 'من', 'ما', 'شما', 'او',
  'های', 'ها', 'یک', 'فقط', 'همیشه', 'لطفا', 'لطفاً', 'یادت', 'باشه', 'خاطر', 'بسپار',
]);

export const normalizePersianText = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const tokenizePersianKeywords = (raw: unknown): string[] => {
  const clean = normalizePersianText(raw).toLocaleLowerCase('fa-IR');
  const tokens = clean
    .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !PERSIAN_STOPWORDS.has(token));
  return [...new Set(tokens)].slice(0, 24);
};

export const containsSensitiveMemoryV2 = (raw: unknown): boolean =>
  SENSITIVE_MEMORY_RE.test(normalizePersianText(raw));

export const normalizeMemoryV2Content = (raw: unknown): string =>
  normalizePersianText(raw).slice(0, MEMORY_V2_MAX_CONTENT_CHARS);

/**
 * Strict, conservative check for explicit memory directives.
 * Returns cleaned preference text ONLY when the user explicitly asks the AI to remember a durable rule
 * and the message is NOT a transient query/command. Otherwise returns null.
 */
export const extractExplicitMemoryDirective = (rawMessage: string): string | null => {
  const normalized = normalizePersianText(rawMessage);
  if (normalized.length < 16 || normalized.length > 260) return null;
  if (containsSensitiveMemoryV2(normalized)) return null;
  if (!EXPLICIT_DIRECTIVE_RE.test(normalized)) return null;
  if (TRANSIENT_TASK_RE.test(normalized)) return null;
  const stripped = normalized
    .replace(/^(?:لطفاً\s*|لطفا\s*)?(?:یادت\s*باشه|به\s*خاطر\s*بسپار|به\s*یاد\s*بسپار)\s*(?:که\s*)?/i, '')
    .trim();
  if (stripped.length < 10) return null;
  return stripped.slice(0, MEMORY_V2_MAX_CONTENT_CHARS);
};

const jaccardSimilarity = (a: string[], b: string[]): number => {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
};

export type MemoryReconciliationResult =
  | { decision: 'NOOP'; existingId: string; reason: string }
  | { decision: 'UPDATE'; targetId: string; content: string; keywords: string[]; reason: string }
  | { decision: 'ADD'; content: string; keywords: string[]; reason: string }
  | { decision: 'REJECT'; reason: string };

/**
 * Mem0-style reconciliation: decides whether a candidate memory should be ADDed, UPDATEd (superseding a
 * closely overlapping memory), NOOPed (already known), or REJECTed (sensitive/empty/transient).
 */
export const reconcileMemoryCandidate = (params: {
  candidateContent: string;
  category?: MemoryCategory;
  scope?: MemoryScope;
  existingMemories: StructuredAiMemory[];
}): MemoryReconciliationResult => {
  const content = normalizeMemoryV2Content(params.candidateContent);
  if (content.length < 8) return { decision: 'REJECT', reason: 'متن حافظه بیش از حد کوتاه است.' };
  if (containsSensitiveMemoryV2(content)) {
    return { decision: 'REJECT', reason: 'اطلاعات حساس در حافظه هوش مصنوعی ذخیره نمی‌شود.' };
  }
  const candidateTokens = tokenizePersianKeywords(content);
  if (candidateTokens.length < 2) {
    return { decision: 'REJECT', reason: 'متن حافظه باید شامل یک ترجیح یا قاعدهٔ مشخص باشد.' };
  }

  const scope = params.scope || 'user';
  const activeSameScope = (params.existingMemories || []).filter(
    (m) => m.status === 'active' && m.scope === scope,
  );

  let bestMatch: { memory: StructuredAiMemory; score: number } | null = null;
  for (const existing of activeSameScope) {
    const existingNorm = normalizeMemoryV2Content(existing.content);
    if (existingNorm.toLocaleLowerCase('fa-IR') === content.toLocaleLowerCase('fa-IR')) {
      return { decision: 'NOOP', existingId: existing.id, reason: 'این مورد قبلاً ثبت شده است.' };
    }
    const existingTokens = existing.keywords?.length ? existing.keywords : tokenizePersianKeywords(existingNorm);
    const score = jaccardSimilarity(candidateTokens, existingTokens);
    if (!bestMatch || score > bestMatch.score) {
      bestMatch = { memory: existing, score };
    }
  }

  if (bestMatch && bestMatch.score >= 0.78) {
    return {
      decision: 'NOOP',
      existingId: bestMatch.memory.id,
      reason: 'حافظهٔ بسیار مشابه قبلاً ثبت شده است.',
    };
  }
  if (bestMatch && bestMatch.score >= 0.45) {
    return {
      decision: 'UPDATE',
      targetId: bestMatch.memory.id,
      content,
      keywords: candidateTokens,
      reason: 'حافظهٔ مرتبط قبلی به‌روزرسانی می‌شود.',
    };
  }
  return {
    decision: 'ADD',
    content,
    keywords: candidateTokens,
    reason: 'حافظهٔ جدید ثبت می‌شود.',
  };
};

export const normalizeLegacyMemoryRow = (row: Record<string, unknown>): StructuredAiMemory | null => {
  const content = normalizeMemoryV2Content(row?.content);
  if (!content) return null;
  const source = String(row?.source || 'manual') === 'ai' ? 'ai' : 'manual';
  const scope: MemoryScope = String(row?.scope || 'user') === 'org' ? 'org' : 'user';
  const rawCategory = String(row?.category || 'preference');
  const category: MemoryCategory =
    rawCategory === 'workflow_rule' || rawCategory === 'terminology' || rawCategory === 'correction'
      ? rawCategory
      : 'preference';
  const rawStatus = String(row?.status || 'active');
  const status: MemoryStatus =
    rawStatus === 'superseded' || rawStatus === 'archived' ? rawStatus : 'active';
  const confidenceRaw = Number(row?.confidence ?? (source === 'manual' ? 1 : 0.8));
  const confidence = Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(1, confidenceRaw)) : 0.8;
  const keywords = Array.isArray(row?.keywords) && row.keywords.length
    ? (row.keywords as unknown[]).map((k) => normalizePersianText(k)).filter(Boolean)
    : tokenizePersianKeywords(content);
  return {
    id: String(row?.id || ''),
    org_id: row?.org_id ? String(row.org_id) : undefined,
    user_id: row?.user_id ? String(row.user_id) : undefined,
    content,
    source,
    scope,
    category,
    status,
    confidence,
    keywords,
    usage_count: Number.isFinite(Number(row?.usage_count)) ? Math.max(0, Number(row.usage_count)) : 0,
    last_used_at: row?.last_used_at ? String(row.last_used_at) : null,
    created_at: row?.created_at ? String(row.created_at) : null,
    updated_at: row?.updated_at ? String(row.updated_at) : null,
  };
};

/**
 * Selects only the top-K relevant active memories for the current turn, preventing prompt pollution.
 * Manual preferences get a modest baseline boost; noisy/low-confidence unrelated AI memories are excluded.
 */
export const selectRelevantMemoriesForPrompt = (params: {
  query: string;
  memories: StructuredAiMemory[];
  maxItems?: number;
  maxChars?: number;
}): StructuredAiMemory[] => {
  const maxItems = Math.max(1, Math.min(10, params.maxItems ?? MEMORY_V2_PROMPT_MAX_ITEMS));
  const maxChars = Math.max(200, params.maxChars ?? MEMORY_V2_PROMPT_MAX_CHARS);
  const queryTokens = tokenizePersianKeywords(params.query);
  const active = (params.memories || []).filter((m) => m.status === 'active' && m.confidence >= 0.5 && m.content);
  if (!active.length) return [];

  const scored = active.map((memory) => {
    const memTokens = memory.keywords?.length ? memory.keywords : tokenizePersianKeywords(memory.content);
    let overlap = 0;
    if (queryTokens.length && memTokens.length) {
      const memSet = new Set(memTokens);
      for (const token of queryTokens) {
        if (memSet.has(token)) overlap += 1;
      }
    }
    const relevance = queryTokens.length ? overlap / Math.sqrt(queryTokens.length * Math.max(1, memTokens.length)) : 0;
    // Always allow explicit manual user preferences with a modest floor; require relevance for AI-captured memories.
    const manualFloor = memory.source === 'manual' ? 0.25 : 0;
    const categoryBoost = memory.category === 'preference' || memory.category === 'correction' ? 0.08 : 0;
    const score = relevance * 1.4 + manualFloor + categoryBoost + memory.confidence * 0.1;
    const passesThreshold = memory.source === 'manual' || relevance >= 0.18 || memory.category === 'correction';
    return { memory, score, passesThreshold };
  });

  const filtered = scored
    .filter((entry) => entry.passesThreshold)
    .sort((a, b) => b.score - a.score);

  const selected: StructuredAiMemory[] = [];
  let usedChars = 0;
  for (const entry of filtered) {
    if (selected.length >= maxItems) break;
    if (usedChars + entry.memory.content.length > maxChars) continue;
    selected.push(entry.memory);
    usedChars += entry.memory.content.length;
  }
  return selected;
};

export const buildMemoryV2PromptSection = (memories: StructuredAiMemory[]): string => {
  if (!memories.length) return '';
  const lines = memories.map((m) => {
    const tag = m.scope === 'org' ? 'سازمانی' : m.category === 'correction' ? 'اصلاح قبلی' : 'ترجیح کاربر';
    return `- [${tag}] ${m.content}`;
  });
  return `حافظهٔ مرتبط (فقط در حد مرتبط رعایت کن و آن را جایگزین دادهٔ واقعی پایگاه‌داده یا مجوزها نکن):\n${lines.join('\n')}`;
};

export const MEMORY_V2_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'remember_preference',
      description:
        'ذخیرهٔ یک ترجیح پایدار، قاعدهٔ کاری یا اصلاح مهم که کاربر صریحاً خواسته برای گفتگوهای بعدی به خاطر سپرده شود. هرگز برای درخواست‌های یک‌باره یا اطلاعات حساس استفاده نکن.',
      parameters: {
        type: 'object',
        properties: {
          content: {
            type: 'string',
            description: 'متن کوتاه، تمیز و مستقل (حداکثر ۲۴۰ کاراکتر) از ترجیح یا قاعدهٔ پایدار.',
          },
          category: {
            type: 'string',
            enum: ['preference', 'workflow_rule', 'terminology', 'correction'],
            description: 'دستهٔ حافظه.',
          },
          scope: {
            type: 'string',
            enum: ['user', 'org'],
            description: 'پیش‌فرض user است؛ org فقط وقتی کاربر مدیر سازمان است و قاعده برای کل سازمان است.',
          },
        },
        required: ['content'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'recall_memories',
      description: 'جست‌وجوی حافظه‌های پایدار مرتبط با موضوع فعلی کاربر یا سازمان.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'موضوع یا کلیدواژهٔ جست‌وجو در حافظه.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 8,
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'forget_memory',
      description: 'حذف یا بایگانی یک مورد حافظهٔ قدیمی که کاربر دیگر نمی‌خواهد اعمال شود.',
      parameters: {
        type: 'object',
        properties: {
          memoryId: {
            type: 'string',
            description: 'شناسهٔ مورد حافظه از خروجی recall_memories.',
          },
        },
        required: ['memoryId'],
        additionalProperties: false,
      },
    },
  },
] as const;
