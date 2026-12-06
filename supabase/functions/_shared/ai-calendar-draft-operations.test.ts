import { describe, expect, it } from 'vitest';
import {
  buildAiCalendarDraftUpdate, buildAiCalendarPresetDrafts, calendarDraftFingerprint, calendarDraftValues,
} from './ai-calendar-draft-operations';
import { applyCalendarPresetSettings, CONTENT_CALENDAR_PRESETS } from './content-calendar-presets';
import { assertProcessOperationPermissions } from './ai-process-operations';

const video = CONTENT_CALENDAR_PRESETS.find(preset => preset.key === 'video_production')!;
const schedule = {
  draft_id: 'draft', name: 'ویدئوی معرفی', content_type: 'video',
  start_date: '2026-12-07T09:00', due_date: '2026-12-07T17:00',
};

describe('AI calendar presets and draft changes', () => {
  it('uses the org field definitions, preserves each stage identity and uses Tehran times', () => {
    const preset = applyCalendarPresetSettings(video, {
      title: video.title,
      stages: [{ ...video.stages[0], fields: [{ key: 'check', label: 'تأیید سناریو', type: 'checkbox' }] }],
    });
    const stages = buildAiCalendarPresetDrafts({ ...schedule, stage_values: { script: { calendar_check: false } } }, 'calendar', preset);
    expect(stages.map(stage => stage.name)).toEqual(['سناریو', 'فیلم‌برداری', 'تدوین']);
    expect(stages.map(stage => stage.id)).toEqual(['draft__script', 'draft__shoot', 'draft__edit']);
    expect(stages.every(stage => stage.content_calendar_id === 'calendar' && stage.process_group_id === 'draft')).toBe(true);
    expect(stages[0].start_date).toBe('2026-12-07T09:00+03:30');
    expect(calendarDraftValues(stages[0])).toEqual({ calendar_check: false });
    expect(() => buildAiCalendarPresetDrafts({ ...schedule, stage_values: { script: { calendar_location: 'تهران' } } }, 'calendar', preset)).toThrow();
  });

  it('merges the requested field and leaves neighboring values and identity intact', async () => {
    const [draft] = buildAiCalendarPresetDrafts({
      ...schedule, stage_values: { script: { calendar_script: 'متن قبلی', calendar_opening: 'شروع' } },
    }, 'calendar', video);
    const updated = buildAiCalendarDraftUpdate(draft, { custom_values: { calendar_script: 'متن تازه' } });
    expect(updated.id).toBe(draft.id);
    expect(updated.process_node_key).toBe(draft.process_node_key);
    expect(calendarDraftValues(updated)).toEqual({ calendar_script: 'متن تازه', calendar_opening: 'شروع' });
    expect(await calendarDraftFingerprint(updated)).not.toBe(await calendarDraftFingerprint(draft));
  });

  it('requires calendar draft access and explicit task delete access', () => {
    const page = { moduleId: 'content_calendars', recordId: 'calendar' };
    expect(() => assertProcessOperationPermissions({ type: 'update_calendar_draft' }, page, {
      can: (_module, action, field) => !(action === 'edit' && field === 'execution_process_draft'),
    })).toThrow();
    expect(() => assertProcessOperationPermissions({ type: 'delete_calendar_task' }, page, {
      can: (_module, action) => action !== 'delete',
    })).toThrow();
  });
});
