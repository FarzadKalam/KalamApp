// @vitest-environment node
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { getAiDeliveryChannels, normalizeAiDraftText, readAiChannelDraft } from '../_shared/ai-channel-drafts';
import { extractTemplateTokens } from '../../../shared/recordRuntime';
import { summarizeAgentTaskDeliveries } from '../_shared/ai-agent-task-contract';
import { needsScheduledAiDeliveryScope, WORKFLOW_AI_DELIVERY_SCOPE_MESSAGE } from '../_shared/workflow-ai-delivery-scope';

const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const branchStart = source.indexOf("  if (action.type === 'run_ai_prompt') {");
const branchEnd = source.indexOf('  // ── send_web_form_link', branchStart);
const branch = source.slice(branchStart, branchEnd);
const compile = (body: string, deps: Record<string, unknown>) => new Function(...Object.keys(deps),
  ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)(...Object.values(deps));

describe('actual conversational task workflow adapter', () => {
  const start = source.indexOf("  if (action.type === 'run_agent_task') {");
  const end = source.indexOf("  if (action.type === 'send_message')", start);
  it.each(['scheduled', 'event'])('carries the approved revision and durable claim for %s runs', async mode => {
    const fetch = vi.fn(async (_url, request) => {
      const body = JSON.parse(request.body);
      expect(body).toMatchObject({ workflowId: 'workflow-1', orgId: 'org-1', revision: 3, executionKey: 'claim-1', eventRecordId: mode === 'event' ? 'record-1' : null });
      expect(body.deadlineAt).toBeGreaterThan(Date.now());
      expect(request.headers['x-kalam-internal']).toBe('workflow-interval-runner');
      return new Response('{"status":"success","message":"ارسال تأیید شد"}');
    });
    const run = compile(`return async function(action) { const config = action.config; const orgId='org-1',url='https://test.invalid',key='fake',recordId='${mode === 'event' ? 'record-1' : 'workflow-1'}'; ${source.slice(start,end)} }`, {
      fetch, actionResult: (_action: any, status: string) => ({ status }),
    });
    const config = { __workflow_id: 'workflow-1', __durable_execution_key: 'claim-1',
      ...(mode === 'scheduled' ? { workflow_id: 'workflow-1', task_revision: 3 } : { revision: 3 }) };
    expect((await run({ type: 'run_agent_task', config })).status).toBe('success');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await run({ type: 'run_agent_task', config: { ...config, __durable_execution_key: '' } })).status).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

const aiDelivery = (statuses: Record<string, string>, channels: string[], overrides: Record<string, any> = {}) => {
  const readWorkflowAiRecord = vi.fn(async () => ({ fields: { amount: 125000 }, label: 'فاکتور' }));
  const callWorkflowAiPrompt = vi.fn(async (_url, _key, _org, _prompt, options) => ({ answer: options.deliveryChannels?.length
    ? JSON.stringify({ status: 'ready', answer: 'خلاصهٔ گزارش', hasFindings: true,
      messages: { note: 'فاکتور معوق است. شرایط تسویه را بررسی کنید.', sms: 'فاکتور نیازمند پیگیری است.', email: 'گزارش کامل پیگیری فاکتور' }, ...overrides })
    : 'گزارش آماده است' }));
  const executeAction = vi.fn(async (action: any, data: any) => ({ action_type: action.type, status: statuses[action.type], recipient_count: 1, delivered_text: data.ai_answer }));
  const run = compile(`return async function(action) {
    const config = action.config; const record = { id: 'record-1' }; const recordId = record.id;
    const moduleId = 'marketing_leads', orgId = 'org-1', url = 'test://', key = 'test', actorUserId = 'user-1';
    ${branch}
  }`, { executeAction, summarizeAgentTaskDeliveries,
    renderTemplateAsync: async () => 'بررسی کن', callWorkflowAiPrompt, readWorkflowAiRecord, extractTemplateTokens,
    getAiDeliveryChannels, normalizeAiDraftText, readAiChannelDraft, extractJsonObjectFromText: JSON.parse,
    resolveAssigneesToMentionTargets: async () => ({ mentionUserIds: [], mentionRoleIds: [], groupTargets: [] }),
    createWorkflowAiThread: async () => null, dbInsert: async () => null,
    actionResult: (action: any, status: string, message: string, extra: any) => ({ action_type: action.type, status, message, ...extra }),
  });
  return { executeAction, readWorkflowAiRecord, callWorkflowAiPrompt, run: () => run({ type: 'run_ai_prompt', config: { output_mode: 'text', prompt: 'مبلغ {{amount}} را بررسی کن', delivery_channels: channels } }) };
};

describe('actual workflow AI delivery branch', () => {
  it('does not report successful delivery when one requested transport fails', async () => {
    const fixture = aiDelivery({ send_sms: 'success', send_email: 'failed' }, ['sms', 'email']);
    const result = await fixture.run();
    expect(result.status).toBe('failed'); expect(fixture.executeAction).toHaveBeenCalledTimes(2);
    expect(result.details.channel_results.map((item: any) => item.status)).toEqual(['success', 'failed']);
  });
  it('grounds the prompt in the scoped record and uses the matching draft even for legacy templates', async () => {
    const fixture = aiDelivery({ send_sms: 'success', send_note: 'success' }, ['sms', 'note']);
    const result = await fixture.run();
    expect(result.details.channel_results.map((channel: any) => channel.delivered_text))
      .toEqual(['فاکتور نیازمند پیگیری است.', 'فاکتور معوق است. شرایط تسویه را بررسی کنید.']);
    expect(fixture.readWorkflowAiRecord).toHaveBeenCalledWith('test://', 'test', expect.objectContaining({ userId: 'user-1', recordId: 'record-1' }));
    expect(fixture.callWorkflowAiPrompt.mock.calls[0][3]).toContain('{{amount}}');
    expect(fixture.callWorkflowAiPrompt.mock.calls[0][4].sourceRecord.fields).toEqual({ amount: 125000 });
  });
  it('does not send a diagnostic when the request needs additional data', async () => {
    const fixture = aiDelivery({ send_sms: 'success' }, ['sms'], { status: 'needs_data' });
    expect((await fixture.run()).status).toBe('failed');
    expect(fixture.executeAction).not.toHaveBeenCalled();
  });
  it('does not report a skipped delivery as successful', async () => {
    expect((await aiDelivery({ send_email: 'skipped' }, ['email']).run()).status).toBe('failed');
  });
  it('accepts a text-only generation and verified successful deliveries', async () => {
    expect((await aiDelivery({}, []).run()).status).toBe('success');
    expect((await aiDelivery({ send_sms: 'success', send_email: 'success' }, ['sms', 'email']).run()).status).toBe('success');
  });
});

describe('actual durable workflow job completion', () => {
  const declaration = source.slice(source.indexOf('async function processWorkflowActionJob('), source.indexOf('async function processProcessAutomationIntervalJob('));
  it.each([['success', 'succeeded'], ['failed', 'failed'], ['skipped', 'skipped']])('preserves action status %s in queue status %s', async (status, expected) => {
    const completeIntervalJob = vi.fn(async () => {});
    const run = compile(`${declaration}\nreturn processWorkflowActionJob;`, { executeDurableAction: async () => ({ status }),
      completeIntervalJob, finalizeWorkflowActionReport: async () => {}, appendWorkflowOriginExecutionKey: () => '',
      needsScheduledAiDeliveryScope });
    await run('test://', 'test', { org_id: 'org-1', module_id: 'marketing_leads', action_index: 0,
      payload: { workflow: { id: 'workflow-1' }, action: { type: 'run_ai_prompt', config: {} }, record: { id: 'record-1' } } });
    expect(completeIntervalJob.mock.calls[0][3]).toBe(expected);
  });

  it('skips an unfiltered per-record AI action configured to send SMS', async () => {
    const completeIntervalJob = vi.fn(async () => {});
    const executeDurableAction = vi.fn();
    const run = compile(`${declaration}\nreturn processWorkflowActionJob;`, {
      needsScheduledAiDeliveryScope, WORKFLOW_AI_DELIVERY_SCOPE_MESSAGE, executeDurableAction,
      actionResult: (_action: unknown, status: string, message: string) => ({ status, message }),
      completeIntervalJob, finalizeWorkflowActionReport: async () => {}, appendWorkflowOriginExecutionKey: () => '',
    });
    const job = { org_id: 'org-1', module_id: 'invoices', action_index: 0,
      payload: { workflow: { id: 'workflow-1', conditions_all: [{ field: 'status', operator: 'changed' }] },
        action: { type: 'run_ai_prompt', config: { delivery_channels: ['note', 'sms'] } }, record: { id: 'record-1' } } };
    expect(await run('test://', 'test', job)).toEqual({ status: 'skipped', message: WORKFLOW_AI_DELIVERY_SCOPE_MESSAGE });
    expect(executeDurableAction).not.toHaveBeenCalled();
    expect(completeIntervalJob).toHaveBeenCalledWith('test://', 'test', job, 'skipped', expect.any(Object));
  });

  it('requires record scope for scheduled AI delivery to whatsapp as well', () => {
    expect(needsScheduledAiDeliveryScope(
      [{ type: 'run_ai_prompt', config: { delivery_channels: ['whatsapp'] } }],
      [{ field: 'status', operator: 'changed' }],
    )).toBe(true);
  });
});

describe('paused interval workflows', () => {
  const start = source.indexOf('async function scheduledWorkflowIsActive(');
  const end = source.indexOf('async function drainIntervalJobs(', start);
  const declarations = source.slice(start, end);

  it.each(['workflow_scan', 'workflow_action'])('skips a queued %s when its workflow is disabled or missing', async (jobKind) => {
    const dbGet = vi.fn(async () => []);
    const completeIntervalJob = vi.fn(async () => {});
    const processWorkflowScanJob = vi.fn();
    const processWorkflowActionJob = vi.fn();
    const run = compile(`${declarations}\nreturn processIntervalJob;`, {
      dbGet, completeIntervalJob, processWorkflowScanJob, processWorkflowActionJob,
    });
    const job = { job_kind: jobKind, org_id: 'org-1', workflow_id: 'workflow-1',
      payload: { workflow: { id: 'workflow-1' } } };

    expect(await run('test://', 'test', job)).toBe('skipped');
    expect(dbGet).toHaveBeenCalledWith('test://', 'test', expect.stringContaining('org_id=eq.org-1&id=eq.workflow-1&is_active=eq.true'));
    expect(completeIntervalJob).toHaveBeenCalledWith('test://', 'test', job, 'skipped', expect.any(Object));
    expect(processWorkflowScanJob).not.toHaveBeenCalled();
    expect(processWorkflowActionJob).not.toHaveBeenCalled();
  });
});
