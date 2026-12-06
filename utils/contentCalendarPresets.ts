import { createProcessGroupId } from './processRunRuntime';
import { buildCalendarPresetStages, type CalendarPreset } from '../supabase/functions/_shared/content-calendar-presets';

export {
  applyCalendarPresetSettings, CALENDAR_PRESET_FIELD_TYPES, CONTENT_CALENDAR_PRESETS,
  type CalendarPreset, type CalendarPresetSettings,
} from '../supabase/functions/_shared/content-calendar-presets';

export const buildContentCalendarPresetDrafts = (preset: CalendarPreset, calendarId: string, day: string) =>
  buildCalendarPresetStages({
    preset, calendarId, groupId: createProcessGroupId(),
    startDate: `${day}T09:00:00`, dueDate: `${day}T17:00:00`,
  });
