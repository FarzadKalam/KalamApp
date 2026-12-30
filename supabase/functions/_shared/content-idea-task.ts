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
