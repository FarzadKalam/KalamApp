import { describe, expect, it } from 'vitest';
import {
  formatRelationSuggestionsMessage,
  normalizePersianLookupText,
  pickRelationProbeTokens,
  rankRelationCandidates,
} from './ai-relation-matching';

describe('ai-relation-matching', () => {
  const products = [
    { id: '1', name: 'تیزر تبلیغاتی اشتراکی', system_code: 'P613' },
    { id: '2', name: 'ساخت تیزر هوش مصنوعی - اقتصادی', system_code: 'P611' },
    { id: '3', name: 'نوشتن سناریو تیزر تبلیغاتی', system_code: 'P384' },
    { id: '4', name: 'چاپ کارت ویزیت لمینت', system_code: 'P101' },
  ];

  it('normalizes Arabic letters, digits, ZWNJ, and punctuation', () => {
    expect(normalizePersianLookupText('كارت ويزيت\u200cلمینت ۱۲۳')).toBe('کارت ویزیت لمینت 123');
  });

  it('picks the most distinctive tokens for bounded DB probes', () => {
    expect(pickRelationProbeTokens('تیزر تبلیغاتی است اکی')).toEqual(['تبلیغاتی', 'تیزر']);
  });

  it('ranks the typo "تیزر تبلیغاتی است اکی" to "تیزر تبلیغاتی اشتراکی" first without auto-selecting it', () => {
    const ranked = rankRelationCandidates('تیزر تبلیغاتی است اکی', products, ['system_code', 'name']);
    expect(ranked.length).toBeGreaterThanOrEqual(2);
    expect(ranked[0].id).toBe('1');
    expect(ranked[0].exactNormalized).toBe(false);
    expect(ranked.some((item) => item.id === '4')).toBe(false);

    const message = formatRelationSuggestionsMessage('نام محصول', 'تیزر تبلیغاتی است اکی', ranked);
    expect(message).toContain('تیزر تبلیغاتی اشتراکی');
    expect(message).toContain('P613');
    expect(message).not.toContain('id');
  });

  it('flags exact normalized matches (Arabic yeh/kaf, ZWNJ, spaces) for safe resolution', () => {
    const ranked = rankRelationCandidates('تيزر تبليغاتی\u200cاشتراكي', products, ['name']);
    expect(ranked[0].id).toBe('1');
    expect(ranked[0].exactNormalized).toBe(true);
  });
});
