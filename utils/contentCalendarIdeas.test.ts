import { describe, expect, it, vi } from 'vitest';
import { buildTaskPayloadFromContentIdea, sendIdeasToContentCalendar } from './contentCalendarIdeas';

describe('contentCalendarIdeas', () => {
  it('builds a calendar task payload preserving hook, description, reference_url, and target_date', () => {
    const payload = buildTaskPayloadFromContentIdea({
      id: 'idea-1',
      name: 'ریل معرفی محصول جدید',
      content_calendar_id: 'cal-1',
      content_type: 'reel',
      priority: 'high',
      target_date: '2026-12-30',
      hook: '۳ اشتباه رایج در انتخاب چرم طبیعی',
      description: 'سناریوی ۳۰ ثانیه‌ای با نمای نزدیک دوخت.',
      reference_url: 'https://example.com/reel-ref',
    });

    expect(payload).toMatchObject({
      name: 'ریل معرفی محصول جدید',
      content_calendar_id: 'cal-1',
      content_type: 'reel',
      status: 'todo',
      priority: 'high',
      start_date: '2026-12-30T10:00:00',
      due_date: '2026-12-30T11:00:00',
    });
    expect(String(payload.description)).toContain('۳ اشتباه رایج در انتخاب چرم طبیعی');
    expect(String(payload.description)).toContain('https://example.com/reel-ref');
  });

  it('creates tasks, links related_task_id, marks ideas scheduled, and skips already scheduled ideas', async () => {
    const insertedTasks: any[] = [];
    const updatedIdeas: any[] = [];

    const mockSupabase: any = {
      from: (table: string) => {
        if (table === 'tasks') {
          return {
            insert: (rows: any[]) => ({
              select: () => ({
                single: vi.fn(async () => {
                  const id = `task-${insertedTasks.length + 1}`;
                  insertedTasks.push({ id, ...rows[0] });
                  return { data: { id }, error: null };
                }),
              }),
            }),
          };
        }
        if (table === 'content_calendar_ideas') {
          return {
            update: (patch: any) => ({
              eq: vi.fn(async (_col: string, id: string) => {
                updatedIdeas.push({ id, ...patch });
                return { error: null };
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const result = await sendIdeasToContentCalendar({
      supabase: mockSupabase,
      ideas: [
        { id: 'idea-1', name: 'ایده ۱', content_calendar_id: 'cal-1', content_type: 'post' },
        { id: 'idea-2', name: 'ایده ۲', content_calendar_id: 'cal-1', related_task_id: 'task-old' },
        { id: 'idea-3', name: 'ایده بدون تقویم', content_calendar_id: null },
      ],
    });

    expect(result.createdCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.createdTaskIds).toEqual(['task-1']);
    expect(insertedTasks).toHaveLength(1);
    expect(updatedIdeas).toEqual([{ id: 'idea-1', related_task_id: 'task-1', status: 'scheduled' }]);
  });
});
