// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createSubagentDelegationRuntime } from './ai-subagent-delegation';

const makeGrounding = (allowed: Record<string, boolean>) => ({
  agentStates: Object.fromEntries(
    Object.entries(allowed).map(([key, ok]) => [
      key,
      {
        canUse: ok,
        canView: ok,
        canChat: ok,
        orgEnabled: ok,
        planAllowed: ok,
        rbacAllowed: ok,
        definition: { titleFa: key },
      },
    ]),
  ),
}) as any;

describe('ai-subagent-delegation', () => {
  it('blocks delegation to agents disallowed by RBAC/plan and prevents self-delegation', async () => {
    const runner = vi.fn(async () => ({ summary: 'نتیجه' }));
    const runtime = createSubagentDelegationRuntime({
      callerAgentKey: 'lead_orchestrator',
      grounding: makeGrounding({
        lead_orchestrator: true,
        sales_leads: true,
        instagrammer: false,
      }),
      runSpecialist: runner,
    });

    expect(runtime.permittedAgents).toEqual(['sales_leads']);

    const blockedPlan = await runtime.delegate({
      targetAgentKey: 'instagrammer',
      objective: 'تحلیل پست‌های اینستاگرام این هفته',
    });
    expect(blockedPlan.ok).toBe(false);
    expect(blockedPlan.status).toBe('blocked');
    expect(runner).not.toHaveBeenCalled();

    const selfBlocked = await runtime.delegate({
      targetAgentKey: 'lead_orchestrator',
      objective: 'هماهنگی مجدد با خودم',
    });
    expect(selfBlocked.ok).toBe(false);
    expect(selfBlocked.status).toBe('blocked');
  });

  it('prevents recursive nested delegation when depth >= maxDepth', async () => {
    const runtime = createSubagentDelegationRuntime({
      callerAgentKey: 'sales_leads',
      grounding: makeGrounding({ sales_leads: true, purchase_supply: true }),
      depth: 1,
      maxDepth: 1,
      runSpecialist: async () => ({ summary: 'x' }),
    });
    expect(runtime.tool).toBeNull();
    const res = await runtime.delegate({
      targetAgentKey: 'purchase_supply',
      objective: 'بررسی موجودی کالا',
    });
    expect(res.ok).toBe(false);
    expect(res.status).toBe('blocked');
  });

  it('executes permitted specialist delegation and returns structured summary', async () => {
    const runtime = createSubagentDelegationRuntime({
      callerAgentKey: 'lead_orchestrator',
      grounding: makeGrounding({ lead_orchestrator: true, sales_leads: true, purchase_supply: true }),
      runSpecialist: async ({ targetAgentKey }) => ({
        summary: `گزارش تخصصی از ${targetAgentKey}`,
        findings: ['۳ لید داغ بدون پیگیری'],
        tokensUsed: 210,
      }),
    });

    const results = await runtime.delegateBatch([
      { targetAgentKey: 'sales_leads', objective: 'بررسی لیدهای داغ امروز', expectedOutput: 'findings' },
      { targetAgentKey: 'purchase_supply', objective: 'بررسی کسری موجودی کالاهای پرفروش', expectedOutput: 'summary' },
    ]);
    expect(results).toHaveLength(2);
    expect(results.every((r) => r.ok && r.status === 'completed')).toBe(true);
    expect(runtime.getDelegationsUsed()).toBe(2);
  });
});
