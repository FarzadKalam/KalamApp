import type { SupabaseClient } from '@supabase/supabase-js';
import { toFaErrorMessage } from './errorMessageFa';

export interface ContentCalendarIdeaRecord {
  id: string;
  name?: string | null;
  content_calendar_id?: string | null;
  content_type?: string | null;
  priority?: string | null;
  target_date?: string | null;
  hook?: string | null;
  description?: string | null;
  reference_url?: string | null;
  related_task_id?: string | null;
  assignee_id?: string | null;
  assignee_role_id?: string | null;
  assignee_type?: string | null;
  status?: string | null;
}

export interface SendIdeasToCalendarResult {
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  createdTaskIds: string[];
  errors: string[];
}

export const buildTaskPayloadFromContentIdea = (
  idea: ContentCalendarIdeaRecord,
  fallbackCalendarId?: string | null,
): Record<string, any> => {
  const calendarId = String(idea.content_calendar_id || fallbackCalendarId || '').trim();
  const baseDate = String(idea.target_date || '').trim().slice(0, 10)
    || new Date().toISOString().slice(0, 10);

  const descriptionParts: string[] = [];
  if (idea.hook && String(idea.hook).trim()) {
    descriptionParts.push(`قلاب / تیتر پیشنهادی:\n${String(idea.hook).trim()}`);
  }
  if (idea.description && String(idea.description).trim()) {
    descriptionParts.push(String(idea.description).trim());
  }
  if (idea.reference_url && String(idea.reference_url).trim()) {
    descriptionParts.push(`لینک مرجع: ${String(idea.reference_url).trim()}`);
  }

  return {
    name: String(idea.name || '').trim() || 'ایده محتوایی',
    content_calendar_id: calendarId || null,
    content_type: String(idea.content_type || '').trim() || 'post',
    status: 'todo',
    priority: String(idea.priority || '').trim() || 'medium',
    start_date: `${baseDate}T10:00:00`,
    due_date: `${baseDate}T11:00:00`,
    assignee_id: idea.assignee_id || null,
    assignee_role_id: idea.assignee_role_id || null,
    assignee_type: idea.assignee_type || null,
    description: descriptionParts.length > 0 ? descriptionParts.join('\n\n') : null,
  };
};

export const sendIdeasToContentCalendar = async ({
  supabase,
  ideas,
  fallbackCalendarId,
}: {
  supabase: SupabaseClient;
  ideas: ContentCalendarIdeaRecord[];
  fallbackCalendarId?: string | null;
}): Promise<SendIdeasToCalendarResult> => {
  let createdCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const createdTaskIds: string[] = [];
  const errors: string[] = [];

  for (const idea of ideas) {
    if (!idea?.id) continue;
    if (idea.related_task_id) {
      skippedCount += 1;
      continue;
    }
    const calendarId = String(idea.content_calendar_id || fallbackCalendarId || '').trim();
    if (!calendarId) {
      failedCount += 1;
      errors.push(`ایده «${idea.name || 'بدون عنوان'}» به هیچ تقویم محتوایی متصل نیست.`);
      continue;
    }

    try {
      const taskPayload = buildTaskPayloadFromContentIdea(idea, calendarId);
      const { data: createdTask, error: insertError } = await supabase
        .from('tasks')
        .insert([taskPayload])
        .select('id')
        .single();
      if (insertError) throw insertError;

      const taskId = String((createdTask as any)?.id || '').trim();
      if (!taskId) throw new Error('شناسه فعالیت ایجادشده برگردانده نشد.');

      const { error: updateError } = await supabase
        .from('content_calendar_ideas')
        .update({
          related_task_id: taskId,
          status: 'scheduled',
        })
        .eq('id', idea.id);
      if (updateError) throw updateError;

      createdCount += 1;
      createdTaskIds.push(taskId);
    } catch (error) {
      failedCount += 1;
      errors.push(
        `«${idea.name || 'بدون عنوان'}»: ${toFaErrorMessage(error as any, 'ارسال به تقویم ناموفق بود.')}`,
      );
    }
  }

  return {
    createdCount,
    skippedCount,
    failedCount,
    createdTaskIds,
    errors,
  };
};
