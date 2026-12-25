// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { beginChatRun, continuationTeam } from './ai-turn-runtime';

it('keeps follow-ups attached only to the same author and question', () => {
  const prior = { id: 'm', role: 'user', metadata: { agent_key: 'hr_manager', author: { user_id: 'a' } } };
  const reply = { role: 'assistant', metadata: { reply_to_user_message_id: 'm', clarification_questions: [{ title: 'کدام الگو؟' }] } };
  expect(continuationTeam('ادامه بده.', [prior], 'a')).toEqual(['hr_manager']);
  expect(continuationTeam('بله', [prior], 'a')).toEqual(['hr_manager']);
  expect(continuationTeam('اوکی', [prior], 'a')).toEqual(['hr_manager']);
  expect(continuationTeam('انجام بده', [prior], 'a')).toEqual(['hr_manager']);
  expect(continuationTeam('کدام الگو؟ الگوی سازمان', [reply, prior], 'a')).toEqual(['hr_manager']);
  expect(continuationTeam('فروش امروز', [reply, prior], 'a')).toEqual([]);
  expect(continuationTeam('ادامه بده', [prior], 'b')).toEqual([]);
});

it('separates concurrent tenant runs, stores no tool payloads and scopes finalization', async () => {
  const insert = vi.fn(async (_table: string, rows: any[]) => [{ id: rows[0].org_id + '-run' }]);
  const patch = vi.fn(async (_table: string, _filter: any, _values: any) => [{}]);
  await Promise.all(['one', 'two'].map(async org => {
    const run = await beginChatRun({ insert, patch }, { org, user: 'user', thread: 'thread', message: 'm',
      agents: ['hr_manager'], channel: 'web' });
    await run!.observe()([{ id: 'id', name: 'read_organization_data', args: { private: 'hidden' } }],
      async () => [{ role: 'tool', tool_call_id: 'id', content: '{"success":false}' }]);
    await run!.finish('failed', { stage: 'deadline' });
    expect(insert).toHaveBeenCalledWith('ai_agent_steps', [expect.objectContaining({
      org_id: org, run_id: org + '-run', status: 'failed',
    })]);
    expect(patch).toHaveBeenCalledWith('ai_agent_runs', {
      org_id: 'eq.' + org, id: 'eq.' + org + '-run', thread_id: 'eq.thread', initiated_by: 'eq.user', status: 'eq.running',
    }, expect.objectContaining({ status: 'failed' }));
  }));
  expect(JSON.stringify(insert.mock.calls)).not.toContain('hidden');
});
