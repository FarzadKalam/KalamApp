import { describe, expect, it } from 'vitest';
import { resolveAiConversationRouting } from './ai-conversation-routing';

const route = (prompt: string, decision: Record<string, any> = {}) =>
  resolveAiConversationRouting({ prompt, decision, currentModule: 'job_descriptions', recordCreationAllowed: true });

describe('assistant conversation routing', () => {
  it('keeps job-description revisions in chat when a list of duties contains action verbs', () => {
    const prompt = 'در وظایف روزانه نظارت بر فعالیت‌های جاری را اضافه کن. آموزش‌پذیری را اضافه کن و متن شرح شغل را بازنویسی کن.';
    expect(route(prompt)).toEqual({});
    expect(route(prompt, { capabilities: ['record_creation'], target_module_id: 'tasks', mutation_mode: 'create' }))
      .toMatchObject({ capabilities: [], target_module_id: null, mutation_mode: null });
  });

  it('keeps explicit activity creation and explicit requests to save a record', () => {
    expect(route('یک فعالیت برای پیگیری قرارداد بساز.')).toMatchObject({ target_module_id: 'tasks', mutation_mode: 'create' });
    const decision = { capabilities: ['record_creation'], target_module_id: 'job_descriptions' };
    expect(route('متن شرح شغل را بازنویسی کن و در سامانه ثبت کن.', decision)).toBe(decision);
  });

  it('keeps analytical report queries in chat (stripping accidental document_generation/record_creation) while preserving explicit Excel/PDF exports', () => {
    const reportWrong = {
      capabilities: ['document_generation', 'record_creation'],
      target_module_id: 'invoices',
      mutation_mode: 'create',
      steps: [{ id: '1', operator: 'document_generation' }, { id: '2', operator: 'record_creation' }],
    };
    expect(route('یک گزارش جدید از فاکتورهای مانده‌دار بساز', reportWrong)).toMatchObject({
      capabilities: [],
      target_module_id: null,
      mutation_mode: null,
    });
    expect(route('چقدر از مشتری‌ها طلبکاریم؟', { capabilities: ['document_generation'] })).toMatchObject({
      capabilities: [],
    });

    const explicitExport = { capabilities: ['document_generation'], steps: [{ id: '1', operator: 'document_generation' }] };
    expect(route('خروجی اکسل گزارش فاکتورها را بده', explicitExport)).toBe(explicitExport);
  });

  it('routes organizational workflows to chat native tools while preserving personal scheduled agent tasks', () => {
    const wfWrong = {
      capabilities: ['record_creation', 'process_operation'],
      target_module_id: 'workflows',
      steps: [{ id: '1', operator: 'record_creation' }, { id: '2', operator: 'process_operation' }],
    };
    expect(route('وقتی فاکتور تایید شد خودکار پیامک بفرست', wfWrong)).toMatchObject({
      capabilities: [],
      target_module_id: null,
    });

    const personalTask = { capabilities: ['agent_task'], target_module_id: null };
    expect(route('هر روز ساعت ۹ به من گزارش بده', personalTask)).toBe(personalTask);
  });

  it('keeps process_templates creation and edits in chat native tools instead of record_creation', () => {
    const tplWrong = {
      capabilities: ['record_creation', 'process_operation'],
      target_module_id: 'process_templates',
      mutation_mode: 'update',
      steps: [{ id: '1', operator: 'record_creation' }, { id: '2', operator: 'process_operation' }],
    };
    expect(route('اصلاح سوالات مصاحبه در الگوی فرآیند استخدام ادمین', tplWrong)).toMatchObject({
      capabilities: [],
      target_module_id: null,
      mutation_mode: null,
    });
  });
});
