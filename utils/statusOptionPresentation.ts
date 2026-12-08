const STATUS_ICON_HINTS: Array<[RegExp, string]> = [
  [/cancel|لغو|ممنوع|رد/i, 'cancel'],
  [/done|complete|تکمیل|آماده|موفق/i, 'approve'],
  [/review|بازبین|بررسی/i, 'audit'],
  [/process|progress|انجام|فعال|running|در حال/i, 'play'],
  [/wait|pending|todo|شروع|انتظار|برنامه/i, 'clock'],
  [/fail|error|ناموفق|خطا/i, 'warning'],
  [/pause|متوقف|مکث/i, 'pause'],
  [/draft|پیش.?نویس/i, 'file'],
];

export const resolveStatusIconKey = (value?: string | number, label?: unknown, explicit?: string) => {
  const configured = String(explicit || '').trim();
  if (configured) return configured;
  const haystack = `${String(value || '')} ${String(label || '')}`;
  return STATUS_ICON_HINTS.find(([pattern]) => pattern.test(haystack))?.[1] || 'circle';
};
