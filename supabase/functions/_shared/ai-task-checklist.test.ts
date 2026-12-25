// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  createTaskChecklistRuntime,
  formatResumableChecklistPrompt,
  hasIncompleteChecklistItems,
  normalizeAiChecklist,
} from './ai-task-checklist';

describe('ai-task-checklist', () => {
  it('normalizes items, strips UUIDs, validates status, and caps at 8', () => {
    const raw = Array.from({ length: 10 }, (_, idx) => ({
      title: `گام ${idx + 1} 11111111-1111-4111-8111-111111111111`,
      status: idx === 0 ? 'done' : idx === 1 ? 'invalid_status' : 'pending',
    }));
    const result = normalizeAiChecklist(raw);
    expect(result).toHaveLength(8);
    expect(result[0].title).not.toContain('11111111');
    expect(result[0].status).toBe('done');
    expect(result[1].status).toBe('pending');
  });

  it('emits updates and tracks completion state', async () => {
    const onUpdate = vi.fn();
    const runtime = createTaskChecklistRuntime({ onUpdate });
    const res = await runtime.execute({
      items: [
        { title: 'بررسی ساختار الگو', status: 'done' },
        { title: 'طراحی مراحل و فیلدها', status: 'in_progress' },
        { title: 'تنظیم اتوماسیون‌ها', status: 'pending' },
      ],
    });
    expect(res).toMatchObject({ ok: true, count: 3, doneCount: 1, remaining: 2 });
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(hasIncompleteChecklistItems(runtime.getItems())).toBe(true);
  });

  it('formats resumable prompt only when items remain incomplete', () => {
    expect(formatResumableChecklistPrompt([{ title: 'گام ۱', status: 'done' }])).toBe('');
    const prompt = formatResumableChecklistPrompt([
      { title: 'تعریف مراحل', status: 'done' },
      { title: 'تعریف فعال‌ساز خودکار', status: 'pending' },
    ]);
    expect(prompt).toContain('انجام‌شده');
    expect(prompt).toContain('در انتظار');
    expect(prompt).toContain('تکرار نکن');
  });
});
