import type { SupabaseClient } from '@supabase/supabase-js';
import { toFaErrorMessage } from './errorMessageFa';

import { buildTaskPayloadFromContentIdea, type ContentCalendarIdeaRecord } from '../supabase/functions/_shared/content-idea-task';
export { buildTaskPayloadFromContentIdea, type ContentCalendarIdeaRecord };

export interface SendIdeasToCalendarResult {
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  createdTaskIds: string[];
  errors: string[];
}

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
