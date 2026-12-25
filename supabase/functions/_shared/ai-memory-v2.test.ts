// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  buildMemoryV2PromptSection,
  extractExplicitMemoryDirective,
  reconcileMemoryCandidate,
  selectRelevantMemoriesForPrompt,
  type StructuredAiMemory,
} from './ai-memory-v2';

describe('ai-memory-v2', () => {
  it('rejects casual queries containing همیشه or دوست دارم (fixes old noisy regex bug)', () => {
    expect(extractExplicitMemoryDirective('این مشتری همیشه دیر پرداخت میکنه فاکتورشو بیار')).toBeNull();
    expect(extractExplicitMemoryDirective('دوست دارم ببینم فروش این ماه چقدره؟')).toBeNull();
    expect(extractExplicitMemoryDirective('ترجیح میدم الان گزارش امروز رو بفرستی')).toBeNull();
  });

  it('accepts genuine explicit durable preference directives without sensitive info', () => {
    const extracted = extractExplicitMemoryDirective('یادت باشه گزارش‌های مالی رو با فرمت جدول کوتاه فارسی بنویس');
    expect(extracted).toBe('گزارش های مالی رو با فرمت جدول کوتاه فارسی بنویس');
  });

  it('rejects sensitive secrets in memory directives', () => {
    expect(extractExplicitMemoryDirective('یادت باشه رمز عبور پنل مالی من Pass12345 هست')).toBeNull();
  });

  it('reconciles candidates into ADD, UPDATE, or NOOP (Mem0 pattern)', () => {
    const existing: StructuredAiMemory[] = [
      {
        id: 'm1',
        content: 'گزارش فروش را با جدول کوتاه و واحد تومان بنویس',
        source: 'manual',
        scope: 'user',
        category: 'preference',
        status: 'active',
        confidence: 1,
        keywords: ['گزارش', 'فروش', 'جدول', 'کوتاه', 'واحد', 'تومان', 'بنویس'],
        usage_count: 2,
      },
    ];

    const noop = reconcileMemoryCandidate({
      candidateContent: 'گزارش فروش را با جدول کوتاه و واحد تومان بنویس',
      existingMemories: existing,
    });
    expect(noop.decision).toBe('NOOP');

    const update = reconcileMemoryCandidate({
      candidateContent: 'گزارش فروش را با جدول کوتاه و واحد ریال و درصد رشد بنویس',
      existingMemories: existing,
    });
    expect(update.decision).toBe('UPDATE');
    if (update.decision === 'UPDATE') expect(update.targetId).toBe('m1');

    const add = reconcileMemoryCandidate({
      candidateContent: 'لحن پاسخ به مشتریان اینستاگرام صمیمی و کوتاه باشد',
      existingMemories: existing,
    });
    expect(add.decision).toBe('ADD');
  });

  it('injects only relevant top-K memories and drops unrelated AI memories', () => {
    const memories: StructuredAiMemory[] = [
      {
        id: 'm-sales',
        content: 'گزارش فروش ماهانه به تفکیک فروشنده و با واحد تومان باشد',
        source: 'ai',
        scope: 'user',
        category: 'preference',
        status: 'active',
        confidence: 0.9,
        keywords: ['گزارش', 'فروش', 'ماهانه', 'تفکیک', 'فروشنده', 'تومان'],
        usage_count: 1,
      },
      {
        id: 'm-unrelated',
        content: 'رنگ دکور غرفه نمایشگاه آبی فیروزه‌ای است',
        source: 'ai',
        scope: 'user',
        category: 'terminology',
        status: 'active',
        confidence: 0.9,
        keywords: ['رنگ', 'دکور', 'غرفه', 'نمایشگاه', 'آبی', 'فیروزه'],
        usage_count: 0,
      },
    ];

    const selected = selectRelevantMemoriesForPrompt({
      query: 'گزارش فروش ماهانه فروشنده‌ها رو بده',
      memories,
    });
    expect(selected.map((m) => m.id)).toEqual(['m-sales']);
    expect(buildMemoryV2PromptSection(selected)).toContain('گزارش فروش ماهانه');
  });
});
