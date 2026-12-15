export type CustomerGroupReplyMode = 'all' | 'addressed' | 'off';
export const CUSTOMER_REPLY_CHANNEL_FIELDS = {
  bot_private: 'bot_private_instructions',
  bot_group: 'bot_group_instructions',
  voip: 'voice_instructions',
  instagram_direct: 'instagram_direct_instructions',
  website: 'website_chat_instructions',
} as const;
export type CustomerReplyChannel = keyof typeof CUSTOMER_REPLY_CHANNEL_FIELDS;
export const CUSTOMER_CHANNEL_INSTRUCTION_LIMIT = 4000;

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

export function buildCustomerResponsePolicyText(
  policy: Record<string, unknown> | null | undefined,
  channel?: CustomerReplyChannel,
): string {
  const fields = {
    customer_persona: 'هویت و لحن پاسخ‌گو',
    custom_instructions: 'دستورالعمل مشترک سازمان',
    escalation_red_lines: 'خط قرمز و موارد ارجاع به کارشناس',
    internal_relay_routing: 'مسیر ارجاع داخل سازمان',
  } as const;
  const rules = Object.entries(fields).flatMap(([key, label]) => {
    const value = policy?.[key];
    return typeof value === 'string' && value.trim() ? [`${label} — ${value.trim().slice(0, 6000)}`] : [];
  });
  const specific = channel ? policy?.[CUSTOMER_REPLY_CHANNEL_FIELDS[channel]] : null;
  if (typeof specific === 'string' && specific.trim()) {
    rules.push(`دستورالعمل اختصاصی این کانال — ${specific.trim().slice(0, channel === 'voip' ? 12000 : CUSTOMER_CHANNEL_INSTRUCTION_LIMIT)}`);
  }
  return rules.join('\n');
}
