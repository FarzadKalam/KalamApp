import { expect, it, vi } from 'vitest';
import { autoAssignProcessV2DraftStages } from './processV2AutoAssign';

const ids = vi.hoisted(() => ({
  user: '11111111-1111-4111-8111-111111111111',
  org: '22222222-2222-4222-8222-222222222222',
  project: '33333333-3333-4333-8333-333333333333',
  run: '44444444-4444-4444-8444-444444444444',
  stage: [
    '55555555-5555-4555-8555-555555555551',
    '55555555-5555-4555-8555-555555555552',
    '55555555-5555-4555-8555-555555555553',
  ],
}));

vi.mock('./referenceData', () => ({
  fetchAssigneeDirectory: vi.fn(async () => ({ users: [{ id: ids.user }], roles: [] })),
}));

it('settles a single draft, then the remaining eligible drafts, without creating duplicates on retry', async () => {
  const rows: Record<string, any>[] = [];
  const draftStages = ids.stage.map((_, index) => ({
    id: `draft-${index}`,
    name: `مرحله ${index + 1}`,
    sort_order: (index + 1) * 10,
    process_node_key: `node-${index}`,
    default_assignee_id: index < 2 ? `user:${ids.user}` : null,
    metadata: { process_group_id: 'project-group' },
  }));
  const insert = vi.fn((payload: Record<string, any>[]) => ({
    select: async () => {
      const inserted = payload.map((task) => ({ ...task, id: task.process_run_stage_id }));
      rows.push(...inserted);
      return { data: inserted, error: null };
    },
  }));
  const rpc = vi.fn(async (name: string, args: Record<string, any>) => {
    if (name === 'ensure_process_run_for_draft_group_v2') {
      expect(args.p_process_group_id).toBe('project-group');
      expect(args.p_stages).toHaveLength(3);
      return {
        data: {
          process_run_id: ids.run,
          stages: args.p_stages.map((stage: any, i: number) => ({ ...stage, id: ids.stage[i] })),
        },
        error: null,
      };
    }
    return { data: null, error: null };
  });
  const supabaseClient = {
    auth: { getUser: async () => ({ data: { user: { id: ids.user } } }) },
    rpc,
    from: (table: string) => {
      if (table === 'tasks') return {
        insert,
        select: () => ({ eq: () => ({ eq: async () => ({ data: rows, error: null }) }) }),
      };
      if (table === 'process_run_links') return { upsert: async () => ({ error: null }) };
      const query = {
        eq: () => query,
        maybeSingle: async () => ({ data: { org_id: ids.org, process_group_id: 'project-group' }, error: null }),
      };
      return { select: () => query };
    },
  };
  const input = {
    supabaseClient,
    moduleId: 'projects',
    recordId: ids.project,
    recordData: { id: ids.project, name: 'پروژه آزمایشی' },
    targetGroupId: 'project-group',
    draftStages,
  };

  const single = await autoAssignProcessV2DraftStages({ ...input, targetStageId: 'node-1' });
  expect(single.createdCount).toBe(1);
  expect(single.settledDraftStages?.map((stage) => stage.id)).toEqual(['draft-1']);
  expect(rows[0]).toMatchObject({ process_run_id: ids.run, process_run_stage_id: ids.stage[1] });

  const whole = await autoAssignProcessV2DraftStages({ ...input, existingProcessRunId: ids.run });
  expect(whole.createdCount).toBe(1);
  expect(whole.missingAssigneeCount).toBe(1);
  expect(whole.settledDraftStages?.map((stage) => stage.id)).toEqual(['draft-1', 'draft-0']);

  const retry = await autoAssignProcessV2DraftStages({ ...input, targetStageId: 'node-1' });
  expect(retry.createdCount).toBe(0);
  expect(retry.settledDraftStages?.map((stage) => stage.id)).toEqual(['draft-1']);
  expect(insert).toHaveBeenCalledTimes(2);
});
