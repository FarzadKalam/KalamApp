// Real isolated Subagent Delegation runtime for lead_orchestrator & multi-agent workflows.
// Enforces RBAC/plan/org boundaries (no privilege escalation), anti-cycle depth limits,
// per-delegation timeouts, and structured specialist reports.

import { getAgentTitleFa, type AgentKey } from './ai-agent-catalog.ts';
import type { CentralAiGrounding } from './ai-grounding.ts';
import { resolveRunnableAgentsForActor } from './ai-skill-registry.ts';

export type DelegationExpectedOutput = 'summary' | 'findings' | 'draft_plan';

export type SubagentDelegationRequest = {
  targetAgentKey: AgentKey;
  objective: string;
  contextSummary?: string;
  expectedOutput?: DelegationExpectedOutput;
  constraints?: string[];
};

export type SubagentDelegationResult = {
  ok: boolean;
  targetAgentKey: AgentKey;
  targetAgentTitleFa: string;
  status: 'completed' | 'blocked' | 'timeout' | 'failed';
  summary: string;
  findings: string[];
  caveats: string[];
  durationMs: number;
  tokensUsed?: number;
  reasonFa?: string;
};

export type SpecialistRunner = (input: {
  targetAgentKey: AgentKey;
  systemPrompt: string;
  userPrompt: string;
  signal: AbortSignal;
}) => Promise<{
  summary: string;
  findings?: string[];
  caveats?: string[];
  tokensUsed?: number;
}>;

export const DEFAULT_MAX_DELEGATION_DEPTH = 1;
export const DEFAULT_MAX_DELEGATIONS_PER_TURN = 3;
export const DEFAULT_DELEGATION_TIMEOUT_MS = 20_000;
export const DEFAULT_MAX_SUMMARY_CHARS = 2400;

export const buildSpecialistDelegationPrompts = (params: {
  targetAgentKey: AgentKey;
  objective: string;
  contextSummary?: string;
  expectedOutput: DelegationExpectedOutput;
  constraints?: string[];
}): { systemPrompt: string; userPrompt: string } => {
  const titleFa = getAgentTitleFa(params.targetAgentKey);
  const outputGuidance =
    params.expectedOutput === 'findings'
      ? 'خروجی را به صورت یافته‌های دقیق، عددی و قابل استناد ارائه بده.'
      : params.expectedOutput === 'draft_plan'
      ? 'خروجی را به صورت گام‌های پیشنهادی قابل تأیید و بدون اجرای تغییر مستقیم ارائه بده.'
      : 'خروجی را کوتاه، اجرایی و فارسی خلاصه کن.';

  const systemPrompt = [
    `تو ایجنت تخصصی «${titleFa}» هستی و یک زیرکار مستقل از هماهنگ‌کننده دریافت کرده‌ای.`,
    'قوانین سخت‌گیرانه:',
    '- فقط در محدودهٔ مجوز و دادهٔ مجاز همین سازمان پاسخ بده؛ هرگز داده حدس نزن و UUID خام ننویس.',
    '- هیچ تغییر مستقیم در پایگاه‌داده یا ارسال بیرونی انجام نده؛ اگر اقدامی لازم است، فقط پیشنهاد قابل تأیید بنویس.',
    `- ${outputGuidance}`,
  ].join('\n');

  const parts = [`هدف زیرکار: ${params.objective.trim()}`];
  if (params.contextSummary?.trim()) {
    parts.push(`زمینهٔ خلاصه:\n${params.contextSummary.trim().slice(0, 1800)}`);
  }
  if (params.constraints?.length) {
    parts.push(`محدودیت‌ها:\n${params.constraints.slice(0, 6).map((c) => `- ${c}`).join('\n')}`);
  }
  return { systemPrompt, userPrompt: parts.join('\n\n') };
};

export const createSubagentDelegationRuntime = (params: {
  callerAgentKey: AgentKey;
  grounding: CentralAiGrounding;
  depth?: number;
  maxDepth?: number;
  maxDelegationsPerTurn?: number;
  timeoutMs?: number;
  runSpecialist: SpecialistRunner;
}) => {
  const depth = params.depth ?? 0;
  const maxDepth = params.maxDepth ?? DEFAULT_MAX_DELEGATION_DEPTH;
  const maxDelegations = params.maxDelegationsPerTurn ?? DEFAULT_MAX_DELEGATIONS_PER_TURN;
  const timeoutMs = params.timeoutMs ?? DEFAULT_DELEGATION_TIMEOUT_MS;

  // Discover all specialist agents this actor is permitted to use (excluding self).
  const allOtherKeys = (Object.keys(params.grounding.agentStates || {}) as AgentKey[]).filter(
    (key) => key !== params.callerAgentKey,
  );
  const { permittedAgents } = resolveRunnableAgentsForActor({
    requestedAgents: allOtherKeys,
    grounding: params.grounding,
  });

  let delegationsUsed = 0;

  const delegate = async (req: SubagentDelegationRequest): Promise<SubagentDelegationResult> => {
    const startMs = Date.now();
    const targetKey = req.targetAgentKey;
    const titleFa = getAgentTitleFa(targetKey);

    if (depth >= maxDepth) {
      return {
        ok: false,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: 'blocked',
        summary: '',
        findings: [],
        caveats: [],
        durationMs: Date.now() - startMs,
        reasonFa: 'واگذاری تو‌در‌تو مجاز نیست؛ نتیجه را مستقیم آماده کن.',
      };
    }

    if (targetKey === params.callerAgentKey) {
      return {
        ok: false,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: 'blocked',
        summary: '',
        findings: [],
        caveats: [],
        durationMs: Date.now() - startMs,
        reasonFa: 'واگذاری کار به خود همان ایجنت مجاز نیست.',
      };
    }

    if (delegationsUsed >= maxDelegations) {
      return {
        ok: false,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: 'blocked',
        summary: '',
        findings: [],
        caveats: [],
        durationMs: Date.now() - startMs,
        reasonFa: `حداکثر ${maxDelegations.toLocaleString('fa-IR')} واگذاری در هر نوبت مجاز است.`,
      };
    }

    const permissionCheck = resolveRunnableAgentsForActor({
      requestedAgents: [targetKey],
      grounding: params.grounding,
    });
    if (!permissionCheck.permittedAgents.includes(targetKey)) {
      const reasonFa = permissionCheck.blockedAgents[0]?.reasonFa || `دسترسی به ${titleFa} مجاز نیست.`;
      return {
        ok: false,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: 'blocked',
        summary: '',
        findings: [],
        caveats: [],
        durationMs: Date.now() - startMs,
        reasonFa,
      };
    }

    const objective = String(req.objective || '').trim();
    if (objective.length < 6) {
      return {
        ok: false,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: 'failed',
        summary: '',
        findings: [],
        caveats: [],
        durationMs: Date.now() - startMs,
        reasonFa: 'شرح هدف زیرکار برای واگذاری کافی نیست.',
      };
    }

    delegationsUsed += 1;
    const expectedOutput: DelegationExpectedOutput =
      req.expectedOutput === 'findings' || req.expectedOutput === 'draft_plan'
        ? req.expectedOutput
        : 'summary';

    const { systemPrompt, userPrompt } = buildSpecialistDelegationPrompts({
      targetAgentKey: targetKey,
      objective,
      contextSummary: req.contextSummary,
      expectedOutput,
      constraints: req.constraints,
    });

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const out = await params.runSpecialist({
        targetAgentKey: targetKey,
        systemPrompt,
        userPrompt,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      if (!String(out.summary || '').trim() && !out.findings?.length) throw new Error('پاسخ متخصص معتبر نیست.');
      return {
        ok: true,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: 'completed',
        summary: String(out.summary || '').trim().slice(0, DEFAULT_MAX_SUMMARY_CHARS),
        findings: Array.isArray(out.findings) ? out.findings.map((f) => String(f).trim()).filter(Boolean).slice(0, 12) : [],
        caveats: Array.isArray(out.caveats) ? out.caveats.map((c) => String(c).trim()).filter(Boolean).slice(0, 6) : [],
        durationMs: Date.now() - startMs,
        tokensUsed: out.tokensUsed,
      };
    } catch (error) {
      return {
        ok: false,
        targetAgentKey: targetKey,
        targetAgentTitleFa: titleFa,
        status: timedOut ? 'timeout' : 'failed',
        summary: '',
        findings: [],
        caveats: [],
        durationMs: Date.now() - startMs,
        reasonFa: timedOut
          ? `زمان اجرای ${titleFa} به پایان رسید.`
          : String((error as { message?: unknown })?.message || `اجرای ${titleFa} با خطا مواجه شد.`).slice(0, 200),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const delegateBatch = async (requests: SubagentDelegationRequest[]): Promise<SubagentDelegationResult[]> => {
    const bounded = (requests || []).slice(0, maxDelegations);
    return await Promise.all(bounded.map((req) => delegate(req)));
  };

  const tool = permittedAgents.length > 0 && depth < maxDepth
    ? {
      type: 'function',
      function: {
        name: 'delegate_to_specialist_agent',
        description:
          'واگذاری یک زیرکار مستقل به یکی از ایجنت‌های تخصصی مجاز همین کاربر (با زمینهٔ ایزوله و دریافت گزارش ساختاریافته).',
        parameters: {
          type: 'object',
          properties: {
            targetAgentKey: {
              type: 'string',
              enum: permittedAgents,
              description: 'کلید ایجنت تخصصی مقصد از فهرست ایجنت‌های مجاز.',
            },
            objective: {
              type: 'string',
              description: 'شرح دقیق و مستقل زیرکاری که ایجنت تخصصی باید انجام دهد.',
            },
            contextSummary: {
              type: 'string',
              description: 'خلاصهٔ کوتاه زمینه و داده‌های لازم برای زیرکار.',
            },
            expectedOutput: {
              type: 'string',
              enum: ['summary', 'findings', 'draft_plan'],
            },
            constraints: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['targetAgentKey', 'objective'],
          additionalProperties: false,
        },
      },
    }
    : null;

  return {
    permittedAgents,
    tool,
    delegate,
    delegateBatch,
    getDelegationsUsed: () => delegationsUsed,
  };
};
