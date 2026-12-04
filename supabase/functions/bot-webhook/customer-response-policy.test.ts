// @vitest-environment node
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { buildCustomerResponsePolicyText, canReplyToCustomerGroupMessage, getCustomerGroupReplyMode } from '../_shared/customer-response-policy';

const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const start = source.indexOf('const maybeSendBotAiAutoReply =');
const end = source.indexOf('const insertCounterpartyBotMessage =', start);
const executable = ts.transpileModule(`${source.slice(start, end)}\nreturn maybeSendBotAiAutoReply;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(policy: Record<string, unknown> = {}, enabled = true) {
  const agent = { agent_key: 'customer_response', is_enabled: enabled, policy_json: policy };
  const group = { id: 'group', metadata: { ai_auto_reply_enabled: true, ai_counterparty_guide: 'راهنمای همین گروه' } };
  const deps = {
    getCustomerGroupReplyMode, canReplyToCustomerGroupMessage, buildCustomerResponsePolicyText,
    loadBotCustomerAgentConfig: vi.fn(async () => ({ ...agent })),
    loadOrgPlanAccess: vi.fn(async () => ({ available: true })),
    getAgentDefinition: () => ({}), isAgentPlanAllowed: () => true, isPlanFeatureEnabled: () => true,
    loadBotAiProviderConfig: vi.fn(async () => ({ model: 'customer-model' })),
    loadBotTenantIdentity: async () => ({}),
    loadConversationCounterpartyBotMessages: async () => [{ direction: 'outbound', content_text: 'پاسخ قبلی' }],
    loadCounterpartyLabel: async () => 'مشتری',
    readExternalCustomerReplyKnowledge: vi.fn(async () => []),
    callBotAutoReplyAi: vi.fn(async () => ({ text: 'پاسخ گروه', requiresHandoff: false })),
    restSelectRows: async () => [group], patchCounterpartyBotGroup: vi.fn(async () => null),
    sendBotTextMessage: vi.fn(async () => ({})), insertCounterpartyBotMessage: async () => null,
    pick: () => '',
  };
  const run = new Function(...Object.keys(deps), executable)(...Object.values(deps));
  return { agent, group, deps, run: (text = 'سلام', repliesToBot = false) => run({
    supabaseUrl: 'test://', serviceRoleKey: 'test', integration: { org_id: 'org', settings: { bot_username: 'SupportBot' } },
    channel: 'telegram', contact: { isGroup: true, chatId: 'chat' }, matchedGroup: group, inboundText: text, repliesToBot,
  }) };
}

describe('customer group reply policy', () => {
  it.each([{ enabled: false, policy: {} }, { enabled: true, policy: { bot_group_reply_mode: 'off' } }])(
    'honors central pause before loading a model: %o', async ({ enabled, policy }) => {
      const { run, deps } = fixture(policy, enabled);
      await run();
      expect(deps.callBotAutoReplyAi).not.toHaveBeenCalled();
    },
  );

  it('answers only an exact mention or reply to the bot in addressed mode', async () => {
    const { run, deps } = fixture({ bot_group_reply_mode: 'addressed' });
    await run('برای @SupportBot2 یا mail@SupportBot.ir');
    expect(deps.sendBotTextMessage).not.toHaveBeenCalled();
    await run('سلام @supportbot');
    await run('در ادامهٔ پاسخ شما', true);
    expect(deps.sendBotTextMessage).toHaveBeenCalledTimes(2);
  });

  it('passes the centrally chosen policy and the group-specific guide with correct conversation roles', async () => {
    const { run, deps } = fixture({ escalation_red_lines: 'تخفیف نیازمند کارشناس است', bot_group_instructions: 'راهنمای همه گروه‌ها', bot_private_instructions: 'فقط پیام خصوصی' });
    await run();
    expect(deps.callBotAutoReplyAi).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({
      customerPolicy: expect.stringContaining('تخفیف نیازمند کارشناس است'),
      guide: 'راهنمای همین گروه', conversation: [expect.objectContaining({ role: 'organization' })],
    }));
    const policy = (deps.callBotAutoReplyAi.mock.calls as unknown as Array<[unknown, { customerPolicy: string }]>)[0][1].customerPolicy;
    expect(policy).toContain('راهنمای همه گروه‌ها');
    expect(policy).not.toContain('فقط پیام خصوصی');
  });

  it('stops delivery if the agent is turned off while composing the reply', async () => {
    const { agent, run, deps } = fixture();
    deps.callBotAutoReplyAi.mockImplementationOnce(async () => {
      agent.is_enabled = false;
      return { text: 'پاسخ گروه', requiresHandoff: false };
    });
    await run();
    expect(deps.sendBotTextMessage).not.toHaveBeenCalled();
  });
});
