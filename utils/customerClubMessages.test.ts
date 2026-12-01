import { describe, expect, it } from 'vitest';
import { getCustomerClubSuggestedMessage, summarizeClubRewardNames } from '../supabase/functions/_shared/customer-club-message-variables';
import { buildClubMessageFields, getClubBirthDates, usesPrivateClubVariables } from '../supabase/functions/workflow-interval-runner/customer-club';

describe('customer club message variables', () => {
  it('separates new rewards from the rewards currently available to the customer', () => {
    const fields = buildClubMessageFields({ current_level_name: 'طلایی', plan_duration_days: 14 }, {
      issued_names: ['اعتبار', 'ارسال رایگان', 'تخفیف'],
      available_names: ['ارسال رایگان'],
      available_count: 1,
      link_path: '/portal/rewards',
      level_event_id: '10000000-0000-0000-0000-000000000001',
    }, 'https://brand.example');
    expect(fields).toMatchObject({
      current_level_name: 'طلایی',
      plan_duration_days: '۱۴',
      issued_rewards_count: '۳',
      issued_reward_names: 'اعتبار، ارسال رایگان، تخفیف',
      issued_reward_summary: 'اعتبار، ارسال رایگان و ۱ مورد دیگر',
      available_reward_names: 'ارسال رایگان',
      available_rewards_count: '۱',
      rewards_url: 'https://brand.example/portal/rewards',
      level_rewards_url: 'https://brand.example/portal/rewards/10000000-0000-0000-0000-000000000001',
    });
  });

  it('omits optional lines when an event has no rewards and the portal link is unavailable', () => {
    expect(buildClubMessageFields({}, { link_path: '//unexpected.example/path' }, 'https://brand.example')).toMatchObject({
      issued_reward_line: '', rewards_url: '', rewards_link_line: '', next_reward_expiry_at: '',
    });
    expect(buildClubMessageFields({}, { link_path: '/portal/brand/rewards' }, 'https://brand.example').rewards_url).toBe('');
    expect(summarizeClubRewardNames(['اعتبار', 'ارسال رایگان'])).toBe('اعتبار و ارسال رایگان');
  });

  it('classifies the suggested promotion as a personal message and plan dates as general context', () => {
    expect(usesPrivateClubVariables({ message: getCustomerClubSuggestedMessage('promotion') })).toBe(true);
    expect(usesPrivateClubVariables({ message: '{{ available_reward_names }}' })).toBe(true);
    expect(usesPrivateClubVariables({ message: 'مهلت {{plan_expires_at}}' })).toBe(false);
  });
});

describe('Persian birthdays', () => {
  it('finds leap Esfand 30 birthdays on Esfand 29 of a common year', () => {
    const result = getClubBirthDates(new Date('2026-03-20T11:00:00Z'));
    expect(result.year).toBe(1404);
    expect(result.dates).toContain('2025-03-20');
  });

  it('resolves the business day in Tehran near UTC midnight', () => {
    const result = getClubBirthDates(new Date('2026-03-20T22:00:00Z'));
    expect(result.year).toBe(1405);
    expect(result.dates).toContain('2026-03-21');
  });
});
