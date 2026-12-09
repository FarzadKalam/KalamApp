export const customerClubMessageVariables = [
  { key: 'previous_level_name', label: 'نام سطح قبلی', example: 'نقره‌ای', events: ['promotion', 'manual_promotion', 'downgrade'] },
  { key: 'current_level_name', label: 'نام سطح فعلی', example: 'طلایی', events: ['promotion', 'manual_promotion', 'downgrade'] },
  { key: 'issued_rewards_count', label: 'تعداد پاداش‌های این رویداد', example: '۳' },
  { key: 'issued_reward_names', label: 'نام همهٔ پاداش‌های این رویداد', example: 'اعتبار، ارسال رایگان و تخفیف خرید' },
  { key: 'issued_reward_summary', label: 'خلاصهٔ پاداش‌های این رویداد', example: 'اعتبار، ارسال رایگان و ۱ مورد دیگر' },
  { key: 'issued_reward_line', label: 'جملهٔ پاداش‌های تازه', example: 'اعتبار و ارسال رایگان به پاداش‌های شما اضافه شد.' },
  { key: 'available_rewards_count', label: 'تعداد پاداش‌های قابل استفاده', example: '۲' },
  { key: 'available_reward_names', label: 'نام پاداش‌های قابل استفاده', example: 'اعتبار، ارسال رایگان' },
  { key: 'available_reward_summary', label: 'خلاصهٔ پاداش‌های قابل استفاده', example: 'اعتبار، ارسال رایگان و ۱ مورد دیگر' },
  { key: 'next_reward_expiry_at', label: 'نزدیک‌ترین انقضای پاداش', example: '۱۴۰۵/۱۰/۰۳' },
  { key: 'plan_activated_at', label: 'تاریخ فعال‌سازی طرح', example: '۱۴۰۵/۰۹/۰۹', events: ['activation', 'condition_met', 'redemption', 'reminder'] },
  { key: 'plan_expires_at', label: 'تاریخ انقضای طرح', example: '۱۴۰۵/۱۰/۰۳', events: ['activation', 'condition_met', 'redemption', 'reminder'] },
  { key: 'plan_duration_days', label: 'مدت طرح به روز', example: '۳۰', events: ['activation', 'condition_met', 'redemption', 'reminder'] },
  { key: 'rewards_url', label: 'لینک پاداش‌های قابل‌استفاده', example: 'لینک ورود به پنل مشتری' },
  { key: 'level_rewards_url', label: 'لینک پاداش‌های همین تغییر سطح', example: 'لینک ورود و مشاهدهٔ پاداش‌های ارتقا', events: ['promotion', 'manual_promotion', 'downgrade'] },
  { key: 'rewards_link_line', label: 'جملهٔ مشاهدهٔ پاداش‌ها همراه لینک', example: 'مشاهدهٔ پاداش‌ها در پنل: …' },
];

export function getCustomerClubSuggestedMessage(event: string): string {
  switch (event) {
    case 'promotion': return '{{full_name}} عزیز، به سطح {{current_level_name}} رسیدید.\n{{issued_reward_line}}\n{{rewards_link_line}}';
    case 'manual_promotion': return '{{full_name}} عزیز، سطح شما به‌صورت ویژه به {{current_level_name}} ارتقا یافت. {{rewards_link_line}}';
    case 'downgrade': return '{{full_name}} عزیز، سطح شما به {{current_level_name}} تغییر کرد.\n{{rewards_link_line}}';
    case 'reminder': return '{{full_name}} عزیز، مهلت طرح {{rule_name}} تا {{plan_expires_at}} است.\n{{rewards_link_line}}';
    case 'redemption': return '{{full_name}} عزیز، استفاده از پاداش باشگاه ثبت شد.\n{{rewards_link_line}}';
    case 'activation': return 'طرح {{rule_name}} فعال شد.\n{{rewards_link_line}}';
    default: return '{{full_name}} عزیز، {{issued_reward_line}}\n{{rewards_link_line}}';
  }
}

const digits = new Intl.NumberFormat('fa-IR', { useGrouping: false });

export function summarizeClubRewardNames(names: string[], total = names.length) {
  const visible = names.slice(0, 2).join(total === 2 ? ' و ' : '، ');
  return total > 2 ? `${visible} و ${digits.format(total - 2)} مورد دیگر` : visible;
}
