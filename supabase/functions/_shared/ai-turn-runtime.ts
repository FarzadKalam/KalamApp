import { normalizeSelectedAgents, type AgentKey } from './ai-agent-catalog.ts';
import type { AgentToolBatchObserver } from './ai-tool-calls.ts';

// Only inherit a team for a continuation, never an old authorization decision.
export function continuationTeam(message: string, recent: any[], userId: string): AgentKey[] {
  const last = recent[0];
  const prior = last?.role === 'assistant' ? recent[1] : last;
  if (!userId || prior?.role !== 'user' || prior.metadata?.author?.user_id !== userId ||
      prior.metadata?.free_chat || prior.metadata?.internal_agent_step) return [];
  const text = message.trim().replace(/[ي]/g, 'ی').replace(/ك/g, 'ک').replace(/[.!؟،\s]+$/u, '');
  const followUp = /^(?:لطفا[ً]?\s+)?(?:ادامه(?: بده| بدید| دهید)?|ادامه کار|از همون جا ادامه بده|دوباره (?:تلاش|امتحان) کن|مجدد تلاش کن|پیگیری کن|بله|آره|اره|اوکی|باشه|تایید|تأیید|تاییده|تأییده|درسته|موافقم|انجام بده|همین خوبه|همینو انجام بده|continue|retry|resume)(?:$|[.،!\n])/iu.test(text);
  const questions = last?.metadata?.clarification_questions;
  const answered = last?.role === 'assistant' && last.metadata?.reply_to_user_message_id === prior.id &&
    Array.isArray(questions) && questions.some(q => {
      const label = String(q?.title || q?.question || q?.text || q?.label || (typeof q === 'string' ? q : '')).trim();
      return label.length > 4 && message.includes(label);
    });
  if (!followUp && !answered) return [];
  return normalizeSelectedAgents([prior.metadata.agent_key, ...normalizeSelectedAgents(prior.metadata.selected_agents)]);
}

type Store = {
  insert: (table: string, rows: any[]) => Promise<any[]>;
  patch: (table: string, filters: Record<string, string>, values: Record<string, unknown>) => Promise<any[]>;
};

// A chat turn is distinct from a later approval or execution of a business action.
// Retain step identities only. Tool arguments and business records stay out of audit data.
export async function beginChatRun(store: Store, scope: {
  org: string; user: string; thread: string; message: string; agents: AgentKey[]; channel: string;
}) {
  const { org, user, thread, message, agents, channel } = scope;
  if (!org || !user || !thread || !message || !agents.length) return;
  const [run] = await store.insert('ai_agent_runs', [{
    org_id: org, initiated_by: user, thread_id: thread, execution_policy: 'interactive_chat',
    status: 'running', channel, agent_key: agents[0], selected_agents: agents,
    source_metadata: { source: 'chat_stream', user_message_id: message },
  }]);
  if (!run?.id) throw new Error('ثبت اجرای گفتگو ناموفق بود.');
  let step = 0;
  const observe = (next?: AgentToolBatchObserver): AgentToolBatchObserver => async (calls, execute) => {
    const started = new Date().toISOString();
    try {
      const results = await (next ? next(calls, execute) : execute());
      await checkpoint(results);
      return results;
    } catch (error) {
      await checkpoint([]);
      throw error;
    }
    async function checkpoint(results: { tool_call_id: string; content: string }[]) {
      const now = new Date().toISOString();
      const rows = calls.map(call => {
        const result = results.find(item => item.tool_call_id === call.id);
        let failed = !result;
        if (result) {
          try {
            const value = JSON.parse(result.content);
            failed = value?.success === false || value?.ok === false;
          } catch { failed = true; }
        }
        return { org_id: org, run_id: run.id, step_key: String(++step), operator_key: call.name,
          status: failed ? 'failed' : 'completed', started_at: started, completed_at: now };
      });
      await store.insert('ai_agent_steps', rows).catch(() => console.warn('AI step audit unavailable'));
    }
  };
  return {
    observe,
    finish: async (outcome: string, details: { trace_id?: string; stage?: string; message_id?: string; action_id?: string }) => {
      const now = new Date().toISOString();
      const rows = await store.patch('ai_agent_runs', {
        org_id: 'eq.' + org, initiated_by: 'eq.' + user, thread_id: 'eq.' + thread,
        id: 'eq.' + run.id, status: 'eq.running',
      }, {
        status: ['failed', 'partial'].includes(outcome) ? 'failed' : 'completed',
        result_metadata: { outcome, ...details }, completed_at: now, updated_at: now,
      });
      if (!rows.length) console.warn('AI run was not finalized');
    },
  };
}
