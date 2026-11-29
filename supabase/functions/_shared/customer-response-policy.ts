export type CustomerGroupReplyMode = 'all' | 'addressed' | 'off';

export function getCustomerGroupReplyMode(policy: Record<string, unknown> | null | undefined): CustomerGroupReplyMode {
  const mode = policy?.bot_group_reply_mode;
  return mode === 'addressed' || mode === 'off' ? mode : 'all';
}

export function canReplyToCustomerGroupMessage(input: {
  mode: CustomerGroupReplyMode;
  text: string;
  botUsername?: string | null;
  repliesToBot: boolean;
}): boolean {
  if (input.mode === 'off') return false;
  if (input.mode === 'all' || input.repliesToBot) return true;
  const username = String(input.botUsername || '').trim().replace(/^@/, '').toLowerCase();
  return Boolean(username && [...input.text.matchAll(/(?<![\p{L}\p{N}._%+@-])@([a-z0-9_]+)/giu)]
    .some(mention => mention[1].toLowerCase() === username));
}

export function buildCustomerResponsePolicyText(policy: Record<string, unknown> | null | undefined): string {
  const fields = {
    customer_persona: 'هویت و لحن پاسخ‌گو',
    custom_instructions: 'دستورالعمل مشترک سازمان',
    escalation_red_lines: 'خط قرمز و موارد ارجاع به کارشناس',
    internal_relay_routing: 'مسیر ارجاع داخل سازمان',
  } as const;
  return Object.entries(fields).flatMap(([key, label]) => {
    const value = policy?.[key];
    return typeof value === 'string' && value.trim() ? [`${label} — ${value.trim().slice(0, 6000)}`] : [];
  }).join('\n');
}
