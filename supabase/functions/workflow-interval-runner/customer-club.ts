import { customerClubMessageVariables, summarizeClubRewardNames } from '../_shared/customer-club-message-variables.ts';

const persianDate = new Intl.DateTimeFormat('en-u-ca-persian', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
const tehranDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
const displayDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'Asia/Tehran', dateStyle: 'short', timeStyle: 'short' });
const numbers = new Intl.NumberFormat('fa-IR', { useGrouping: false });
const parts = (formatter: Intl.DateTimeFormat, value: Date) => Object.fromEntries(formatter.formatToParts(value).map(({ type, value }) => [type, Number(value)]));
let birthdays: { key: string; dates: string[]; year: number } | undefined;

export function getClubBirthDates(now: Date) {
  const { year, month, day } = parts(tehranDate, now);
  const key = `${year}-${month}-${day}`;
  if (birthdays?.key === key) return birthdays;
  const localDay = Date.UTC(year, month - 1, day);
  const today = parts(persianDate, new Date(localDay));
  const tomorrow = parts(persianDate, new Date(localDay + 86400000));
  const shortEsfand = today.month === 12 && today.day === 29 && tomorrow.month === 1;
  const dates = new Set<string>();
  for (let age = 0; age <= 130; age += 1) {
    for (let offset = -5; offset <= 5; offset += 1) {
      const candidate = new Date(Date.UTC(year - age, month - 1, day + offset));
      const birth = parts(persianDate, candidate);
      if (candidate.getTime() <= localDay && birth.month === today.month && (birth.day === today.day || (shortEsfand && birth.day === 30))) {
        dates.add(candidate.toISOString().slice(0, 10));
      }
    }
  }
  birthdays = { key, dates: [...dates], year: today.year };
  return birthdays;
}

function formatDate(value: unknown) {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? displayDate.format(date) : '';
}

export function buildClubMessageFields(context: Record<string, any>, rewards: Record<string, any>, base: string) {
  const names = Array.isArray(rewards.issued_names) ? rewards.issued_names.map(String) : [];
  const available = Array.isArray(rewards.available_names) ? rewards.available_names.map(String) : [];
  const count = Number(rewards.available_count) || 0;
  const path = String(rewards.link_path || '');
  const rewardsUrl = base && /^\/portal\/[a-z0-9-]+\/rewards$/.test(path) ? new URL(path, base).href : '';
  const levelId = String(rewards.level_event_id || '');
  const levelUrl = rewardsUrl && /^[a-f\d-]{36}$/.test(levelId) ? `${rewardsUrl}/${levelId}` : '';
  const issuedSummary = summarizeClubRewardNames(names);
  return {
    previous_level_name: String(context.previous_level_name || ''),
    current_level_name: String(context.current_level_name || ''),
    issued_rewards_count: numbers.format(names.length),
    issued_reward_names: names.join('، '),
    issued_reward_summary: issuedSummary,
    issued_reward_line: issuedSummary ? `${issuedSummary} به پاداش‌های شما اضافه شد.` : '',
    available_rewards_count: numbers.format(count),
    available_reward_names: available.join('، '),
    available_reward_summary: summarizeClubRewardNames(available, count),
    plan_activated_at: formatDate(context.plan_activated_at),
    plan_expires_at: formatDate(context.plan_expires_at),
    plan_duration_days: context.plan_duration_days == null ? '' : numbers.format(Number(context.plan_duration_days)),
    next_reward_expiry_at: formatDate(rewards.next_expiry_at),
    rewards_url: rewardsUrl,
    level_rewards_url: levelUrl,
    rewards_link_line: levelUrl || rewardsUrl ? `مشاهدهٔ پاداش‌ها در پنل ${levelUrl || rewardsUrl}` : '',
  };
}

export function usesPrivateClubVariables(config: Record<string, unknown>) {
  const text = JSON.stringify(config);
  return customerClubMessageVariables.some(({ key }) => !key.startsWith('plan_') && new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`).test(text));
}
