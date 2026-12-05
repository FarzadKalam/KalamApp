import { describe, expect, it } from 'vitest';
import {
  buildMaterializedProcessIdentityIndex,
  collectProcessInstanceIdentityKeys,
  isDraftProcessInstanceMaterialized,
  isProcessInstanceMutationScopeCompatible,
  matchesProcessDraftStage,
} from './processInstanceIdentity';
import { normalizeProcessStageDefaultAssignee } from './processAssigneeReference';
import { getDraftStageProcessGroupMeta } from './processRunRuntime';

describe('process instance identity', () => {
  it('does not use template id as process instance identity', () => {
    expect(collectProcessInstanceIdentityKeys({
      process_group_id: 'group-a',
      process_run_id: 'run-a',
      source_template_id: 'template-1',
    })).toEqual(['group-a', 'run-a']);
  });

  it('keeps a repeated template draft visible when it has a new group id', () => {
    const runtimeIndex = buildMaterializedProcessIdentityIndex([{
      id: 'run-a',
      process_group_id: 'group-a',
      template_id: 'template-1',
    }]);

    expect(isDraftProcessInstanceMaterialized({
      process_group_id: 'group-a',
      source_template_id: 'template-1',
    }, runtimeIndex)).toBe(true);
    expect(isDraftProcessInstanceMaterialized({
      process_group_id: 'group-b',
      source_template_id: 'template-1',
    }, runtimeIndex)).toBe(false);
    expect(isDraftProcessInstanceMaterialized({
      process_group_id: 'group-c',
      source_template_id: 'template-1',
    }, runtimeIndex)).toBe(false);
  });

  it('reads group identity from task recurrence metadata', () => {
    const runtimeIndex = buildMaterializedProcessIdentityIndex([{
      source_template_id: 'template-1',
      recurrence_info: JSON.stringify({
        process_group: { id: 'group-a', template_id: 'template-1' },
      }),
    }]);

    expect(isDraftProcessInstanceMaterialized({
      process_group_id: 'group-a',
      source_template_id: 'template-1',
    }, runtimeIndex)).toBe(true);
  });

  it('uses template matching only for legacy drafts without a group id', () => {
    const runtimeIndex = buildMaterializedProcessIdentityIndex([{
      process_group_id: 'group-a',
      template_id: 'template-1',
    }]);

    expect(isDraftProcessInstanceMaterialized({
      source_template_id: 'template-1',
    }, runtimeIndex)).toBe(true);
    expect(isDraftProcessInstanceMaterialized({
      source_template_id: 'template-2',
    }, runtimeIndex)).toBe(false);
  });

  it('never allows a mutation to cross groups that use the same template stage', () => {
    const target = {
      id: 'draft-b-1',
      process_group_id: 'group-b',
      source_template_id: 'template-1',
      template_stage_id: 'template-stage-1',
    };

    expect(isProcessInstanceMutationScopeCompatible({
      id: 'draft-a-1',
      process_group_id: 'group-a',
      source_template_id: 'template-1',
      template_stage_id: 'template-stage-1',
    }, target)).toBe(false);
    expect(isProcessInstanceMutationScopeCompatible({
      id: 'draft-b-1',
      process_group_id: 'group-b',
      source_template_id: 'template-1',
      template_stage_id: 'template-stage-1',
    }, target)).toBe(true);
  });

  it('fails closed when only one mutation side has a modern group identity', () => {
    expect(isProcessInstanceMutationScopeCompatible({
      id: 'legacy-stage',
      source_template_id: 'template-1',
    }, {
      id: 'modern-stage',
      process_group_id: 'group-b',
      source_template_id: 'template-1',
    })).toBe(false);
  });

  it('uses the persisted draft group even when it lives in metadata', () => {
    const draft = { metadata: { process_group_id: 'group-a', source_template_id: 'shared-template' } };
    expect(getDraftStageProcessGroupMeta(draft)).toMatchObject({ groupId: 'group-a', templateId: 'shared-template' });
    expect(getDraftStageProcessGroupMeta({
      recurrence_info: { process_group: { id: 'group-b', template_id: 'shared-template' } },
    })).toMatchObject({ groupId: 'group-b', templateId: 'shared-template' });
  });

  it('removes only confirmed draft stages from the same instance', () => {
    const first = { id: 'draft-a', process_group_id: 'group-a', process_node_key: 'stage-a', template_stage_id: 'shared-stage' };
    const otherStage = { ...first, id: 'draft-b', process_node_key: 'stage-b' };
    const otherProcess = { ...first, process_group_id: 'group-b' };
    const runtimeStage = {
      id: 'runtime-stage',
      metadata: { process_group_id: 'group-a', draft_stage_key: 'draft-a', process_node_key: 'stage-a' },
    };
    const drafts = [first, otherStage, otherProcess];
    expect(drafts.filter((draft) => !matchesProcessDraftStage(draft, runtimeStage))).toEqual([otherStage, otherProcess]);
    expect(drafts.filter((draft) => !matchesProcessDraftStage(draft, { ...runtimeStage, metadata: { ...runtimeStage.metadata, process_node_key: 'stage-b' } }))).toEqual([first, otherProcess]);
  });

  it('keeps an explicit role when a legacy field-based assignee is also present', () => {
    expect(normalizeProcessStageDefaultAssignee({
      default_assignee_id: 'field:__linked__job_applicants__assignee_id',
      default_assignee_role_id: 'role:44444444-4444-4444-8444-444444444444',
      metadata: { default_assignee_field: 'field:__linked__job_applicants__assignee_id' },
    })).toEqual({
      defaultAssigneeId: null,
      defaultAssigneeRoleId: '44444444-4444-4444-8444-444444444444',
      defaultAssigneeField: '',
    });
  });
});
