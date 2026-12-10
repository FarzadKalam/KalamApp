import { FieldType } from '../types';
import { PROCESS_TASK_STATUS_COLOR_META } from './processTaskStatusOptions';
import { resolveStatusIconKey } from './statusOptionPresentation';

/**
 * فیلد وضعیت اصلی هر ماژول. پیش‌فرض کلید `status` است؛
 * ماژول‌های استثنا اینجا نگاشت می‌شوند.
 * - customers: سطح مشتری (rank) که گزینه‌های آن از باشگاه مشتریان می‌آید.
 */
const PRIMARY_STATUS_FIELD_KEY_BY_MODULE: Record<string, string> = {
  customers: 'rank',
};
const DEFAULT_PRIMARY_STATUS_FIELD_KEY = 'status';

export const getPrimaryStatusFieldKey = (moduleId?: string | null): string =>
  (moduleId && PRIMARY_STATUS_FIELD_KEY_BY_MODULE[moduleId]) || DEFAULT_PRIMARY_STATUS_FIELD_KEY;

export const getPrimaryStatusField = <T extends { key: string; type?: unknown }>(
  fields: T[] | null | undefined,
  moduleId?: string | null,
): T | null => {
  const key = getPrimaryStatusFieldKey(moduleId);
  return (fields || []).find((field) => field.key === key && field.type === FieldType.STATUS) || null;
};

const DEFAULT_STATUS_SWATCH = '#9ca3af';
const EXTRA_STATUS_SWATCHES: Record<string, string> = {
  cyan: '#06b6d4',
  yellow: '#eab308',
  magenta: '#d946ef',
};

export const getStatusOptionSwatchColor = (_value: string, option: { color?: string }): string => {
  const raw = String(option?.color || '').trim();
  if (raw.startsWith('#')) return raw;
  return PROCESS_TASK_STATUS_COLOR_META.find((item) => item.value === raw)?.hex
    || EXTRA_STATUS_SWATCHES[raw]
    || DEFAULT_STATUS_SWATCH;
};

// سطح‌های باشگاه مشتریان با کلید ثابت (normal/silver/gold/vip) آیکون ثابت دارند؛
// سطح‌های سفارشی بر اساس ترتیب، از همین نردبان آیکون می‌گیرند.
const CUSTOMER_LEVEL_ICON_BY_KEY: Record<string, string> = {
  normal: 'user',
  silver: 'star',
  gold: 'trophy',
  vip: 'crown',
};
const CUSTOMER_LEVEL_FALLBACK_ICON = 'star';

export const getStatusOptionIconKey = (
  value: string,
  option: { label?: unknown; icon?: string },
  moduleId?: string | null,
): string => {
  const explicit = String(option?.icon || '').trim();
  if (explicit) return explicit;
  if (moduleId === 'customers') {
    const byKey = CUSTOMER_LEVEL_ICON_BY_KEY[String(value || '').trim()];
    if (byKey) return byKey;
    const hinted = resolveStatusIconKey(value, option?.label);
    return hinted === 'circle' ? CUSTOMER_LEVEL_FALLBACK_ICON : hinted;
  }
  return resolveStatusIconKey(value, option?.label);
};
