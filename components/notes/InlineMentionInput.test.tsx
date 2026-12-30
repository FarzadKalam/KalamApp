import { describe, expect, it } from 'vitest';
import { mentionAt, retainedMentions } from './inlineMentionHelpers';

describe('inline group mentions', () => {
  it('searches at the caret with Persian normalization, excluding email addresses', () => {
    expect(mentionAt('سلام @علي ادامه', 9)).toEqual({ start: 5, query: 'علی' });
    expect(mentionAt('a@b', 3)).toBeNull();
    expect(mentionAt('@', 1)).toEqual({ start: 0, query: '' });
  });
  it('retains only explicitly selected names still present', () => {
    const options = [{ value: 'user:1', label: 'عضو: علی' }, { value: 'role:2', label: 'نقش: تیم فروش' }];
    expect(retainedMentions('@علیرضا و @تیم فروش، لطفاً', ['user:1', 'role:2'], options)).toEqual(['role:2']);
    expect(retainedMentions('@علی @تیم فروش', ['user:1'], options)).toEqual(['user:1']);
  });
});
