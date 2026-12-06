const CalendarPresetFieldType = {
  TEXT: 'text', LONG_TEXT: 'long_text', NUMBER: 'number', LINK: 'link', DATE: 'date', CHECKBOX: 'checkbox',
} as const;
type CalendarPresetFieldType = typeof CalendarPresetFieldType[keyof typeof CalendarPresetFieldType];
const PROCESS_TASK_CUSTOM_FIELDS_KEY = 'process_task_custom_fields';

type PresetField = { key: string; label: string; type: CalendarPresetFieldType; showInCalendar?: boolean };
type PresetStage = { key: string; title: string; fields: PresetField[] };
export type CalendarPresetSettings = { title: string; stages: PresetStage[] };
export type CalendarPreset = CalendarPresetSettings & { key: string; contentType: string };

const field = (key: string, label: string, type: CalendarPresetFieldType = CalendarPresetFieldType.LONG_TEXT): PresetField => ({ key, label, type });
const single = (key: string, title: string, contentType: string, fields: PresetField[]): CalendarPreset => ({
  key, title, contentType, stages: [{ key, title, fields }],
});
const script: PresetStage = {
  key: 'script', title: 'سناریو',
  fields: [field('opening', 'شروع ویدئو'), field('script', 'متن سناریو'), field('call_to_action', 'دعوت به اقدام', CalendarPresetFieldType.TEXT)],
};

export const CONTENT_CALENDAR_PRESETS: CalendarPreset[] = [
  single('story', 'استوری', 'story', [field('frames', 'متن و ترتیب فریم‌ها'), field('sticker', 'استیکر یا تعامل', CalendarPresetFieldType.TEXT), field('destination', 'پیوند مقصد', CalendarPresetFieldType.LINK)]),
  single('reel', 'ریل', 'reel', [field('opening', 'شروع ویدئو'), field('script', 'سناریو'), field('caption', 'کپشن'), field('duration_seconds', 'مدت به ثانیه', CalendarPresetFieldType.NUMBER)]),
  single('post', 'پست', 'post', [field('visual_brief', 'شرح تصویر'), field('caption', 'کپشن'), field('call_to_action', 'دعوت به اقدام', CalendarPresetFieldType.TEXT)]),
  single('carousel', 'کاروسل', 'carousel', [field('cover', 'تیتر اسلاید اول', CalendarPresetFieldType.TEXT), field('slides', 'متن و ترتیب اسلایدها'), field('caption', 'کپشن')]),
  single('channel_post', 'پست کانال', 'channel_post', [field('channel', 'کانال انتشار', CalendarPresetFieldType.TEXT), field('message_body', 'متن پیام'), field('destination', 'پیوند مقصد', CalendarPresetFieldType.LINK)]),
  single('article', 'مقاله سایت', 'article', [field('keyword', 'کلیدواژهٔ اصلی', CalendarPresetFieldType.TEXT), field('outline', 'تیترها و ساختار مقاله'), field('sources', 'منابع')]),
  single('newsletter', 'خبرنامه', 'newsletter', [field('subject', 'موضوع ایمیل', CalendarPresetFieldType.TEXT), field('audience', 'گروه مخاطبان', CalendarPresetFieldType.TEXT), field('email_body', 'متن خبرنامه'), field('destination', 'پیوند مقصد', CalendarPresetFieldType.LINK)]),
  {
    key: 'video_production', title: 'تولید ویدئو', contentType: 'video',
    stages: [
      script,
      { key: 'shoot', title: 'فیلم‌برداری', fields: [field('location', 'محل ضبط', CalendarPresetFieldType.TEXT), field('shot_list', 'فهرست نماها')] },
      { key: 'edit', title: 'تدوین', fields: [field('edit_notes', 'دستور تدوین'), field('delivery_format', 'ابعاد و فرمت خروجی', CalendarPresetFieldType.TEXT), field('final_delivery', 'پیوند خروجی نهایی', CalendarPresetFieldType.LINK)] },
    ],
  },
  {
    key: 'ai_production', title: 'تولید با هوش مصنوعی', contentType: 'video',
    stages: [
      script,
      { key: 'generate', title: 'تولید با هوش مصنوعی', fields: [field('generation_prompt', 'دستور تولید'), field('tool', 'ابزار یا مدل', CalendarPresetFieldType.TEXT), field('visual_reference', 'مرجع بصری', CalendarPresetFieldType.LINK), field('final_delivery', 'پیوند خروجی نهایی', CalendarPresetFieldType.LINK)] },
    ],
  },
];

export const CALENDAR_PRESET_FIELD_TYPES = [
  { value: CalendarPresetFieldType.TEXT, label: 'متن کوتاه' },
  { value: CalendarPresetFieldType.LONG_TEXT, label: 'متن بلند' },
  { value: CalendarPresetFieldType.NUMBER, label: 'عدد' },
  { value: CalendarPresetFieldType.LINK, label: 'پیوند' },
  { value: CalendarPresetFieldType.DATE, label: 'تاریخ' },
  { value: CalendarPresetFieldType.CHECKBOX, label: 'بله یا خیر' },
];

export const applyCalendarPresetSettings = (preset: CalendarPreset, saved?: CalendarPresetSettings): CalendarPreset => {
  if (!saved || !Array.isArray(saved.stages)) return preset;
  const title = typeof saved.title === 'string' && saved.title.trim() || preset.title;
  return {
    ...preset,
    title,
    stages: preset.stages.map((stage) => {
      const customized = saved.stages.find((item) => item?.key === stage.key);
      if (!customized || !Array.isArray(customized.fields)) return stage;
      return {
        ...stage,
        title: preset.stages.length === 1 ? title : (typeof customized.title === 'string' && customized.title.trim() || stage.title),
        fields: customized.fields.filter((item) => (
          item && typeof item.key === 'string' && /^[a-z0-9_]+$/.test(item.key)
          && typeof item.label === 'string' && item.label.trim()
          && CALENDAR_PRESET_FIELD_TYPES.some(({ value }) => value === item.type)
        )),
      };
    }),
  };
};

export const buildCalendarPresetStages = ({
  preset, calendarId, groupId, startDate, dueDate, name,
}: { preset: CalendarPreset; calendarId: string; groupId: string; startDate: string; dueDate: string; name?: string }) => {
  return preset.stages.map((stage, index) => {
    const fields = stage.fields.map((entry, fieldIndex) => ({
      key: `calendar_${entry.key}`,
      type: entry.type,
      labels: { fa: entry.label.trim() },
      show_in_content_calendar: entry.showInCalendar === true,
      order: (fieldIndex + 1) * 10,
    }));
    const title = name && preset.stages.length === 1 ? name : stage.title;
    const taskType = 'فعالیت سازمانی';
    const schedule = { start_date: startDate, due_date: dueDate };
    return {
      id: `${groupId}__${stage.key}`,
      name: title,
      stage_name: title,
      status: 'draft',
      is_draft: true,
      task_type: taskType,
      sort_order: (index + 1) * 10,
      process_group_id: groupId,
      process_group_name: name || preset.title,
      process_target_module_ids: ['content_calendars'],
      process_link_map: { content_calendars: calendarId },
      process_lane_key: `${groupId}__content_calendar_lane`,
      process_lane_name: preset.title,
      process_node_key: `${groupId}__${stage.key}`,
      content_calendar_id: calendarId,
      content_type: preset.contentType,
      calendar_date: `${startDate.slice(0, 10)}T12:00:00`,
      ...schedule,
      [PROCESS_TASK_CUSTOM_FIELDS_KEY]: fields,
      metadata: {
        task_type: taskType,
        content_calendar_id: calendarId,
        content_type: preset.contentType,
        ...schedule,
        [PROCESS_TASK_CUSTOM_FIELDS_KEY]: fields,
      },
    };
  });
};
