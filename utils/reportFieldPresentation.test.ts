import { describe, expect, it, vi } from 'vitest';
import { FieldType, type ModuleField } from '../types';
import { formatReportFieldValue } from '../supabase/functions/_shared/report-field-presentation';
import { REPORT_FIELD_CATALOG } from '../supabase/functions/_shared/report-field-catalog.generated';
import { decorateReportConditionOptions, formatReportCellValue, loadReportResultUserLabels, loadReportResultValueLabels } from './reportFieldPresentation';
import { buildReportTaskProcessFieldKey } from './reportTaskProcessFields';

describe('Persian report field display', () => {
  it('reads sales invoice and internal payment choices from the module registry', () => {
    const invoice = REPORT_FIELD_CATALOG.invoices;
    const status = invoice.status.options?.find(option => option.value === 'settled');
    expect(status?.label).toMatch(/[آ-ی]/);
    expect(formatReportFieldValue(invoice.status, 'settled')).toBe(status?.label);
    expect(formatReportFieldValue(invoice['__report_table_field__payments::status'], 'received')).toMatch(/[آ-ی]/);
    const payment = invoice['__report_table_field__payments::payment_type'];
    expect(formatReportFieldValue(payment, 'cash')).toMatch(/[آ-ی]/);
  });

  it('formats identifiers, multiselect, boolean, date, amount and free text by type', () => {
    const id = '00112233-4455-6677-8899-aabbccddeeff';
    expect(formatReportFieldValue({ type: 'relation' }, id)).toBe('رکورد مرتبط');
    expect(formatReportFieldValue({ type: 'user' }, 'role:' + id)).toBe('کاربر مرتبط');
    expect(formatReportFieldValue({ type: 'status' }, 'custom_key')).toBe('وضعیت ثبت‌شده');
    expect(formatReportFieldValue({ type: 'checklist', options: [{ value: 'a', label: 'اول' }] }, '["a","b"]', key => key === 'b' ? 'دوم' : '')).toBe('اول، دوم');
    expect(formatReportFieldValue({ type: 'checkbox' }, 'false')).toBe('خیر');
    expect(formatReportFieldValue({ type: 'date' }, '2025-03-21')).toBe('۱۴۰۴/۰۱/۰۱');
    expect(formatReportFieldValue({ type: 'percentage_or_amount' }, { value: 5, type: 'percent' })).toBe('۵٪');
    expect(formatReportFieldValue({ type: 'text' }, 'Product A')).toBe('Product A');
  });

  it('uses the stored task snapshot for its custom status and choice', () => {
    const key = buildReportTaskProcessFieldKey('template1', 'step1', 'priority_example');
    const field: ModuleField = { key, type: FieldType.SELECT, labels: { fa: 'اولویت' }, options: [{ value: 'high', label: 'عنوان تازه' }] };
    const record = {
      [key]: 'high', status: 'needs_review', source_template_id: 'template1', process_node_key: 'step1',
      recurrence_info: {
        process_task_status_options: [{ value: 'needs_review', label: 'نیازمند بازبینی' }],
        process_task_custom_fields: [{ key: 'priority_example', label: 'اولویت', type: 'select', options: [{ value: 'high', label: 'عنوان زمان ثبت' }] }],
      },
    };
    expect(formatReportCellValue(field, record, {})).toBe('عنوان زمان ثبت');
    expect(formatReportCellValue({ key: 'status', type: FieldType.STATUS, labels: { fa: 'وضعیت' }, __reportTaskRuntimeStatus: true }, record, {})).toBe('نیازمند بازبینی');
  });

  it('looks up exact report relation IDs absent from recent choices', async () => {
    const id = '00112233-4455-4677-8899-aabbccddeeff';
    const field: ModuleField = { key: 'customer_id', type: FieldType.RELATION, labels: { fa: 'مشتری' }, relationConfig: { targetModule: 'customers' } };
    const rpc = vi.fn().mockResolvedValue({ data: [{ value: id, label: 'نام مشتری' }], error: null });
    const rows = [{ customer_id: id }, { customer_id: id }];
    const labels = await loadReportResultValueLabels({ rpc } as any, [field], rows, {});
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('search_relation_options_v1', expect.objectContaining({ p_exact_ids: [id] }));
    expect(formatReportCellValue(field, { ...rows[0], __report_value_labels: labels }, {})).toBe('نام مشتری');
  });

  it('keeps raw condition values stable while showing Persian labels for saved choices', () => {
    const field: ModuleField = { key: 'status', type: FieldType.STATUS, labels: { fa: 'وضعیت' }, options: [{ value: 'approved', label: 'تأییدشده' }] };
    const options = decorateReportConditionOptions(field, ['approved', 'previous_custom_key'], []);
    expect(options).toEqual([
      { value: 'approved', label: 'تأییدشده', disabled: undefined },
      { value: 'previous_custom_key', label: 'وضعیت ثبت‌شده', disabled: true },
    ]);
  });

  it('uses the lifecycle label ahead of the regular directory for assignees and profile relations', async () => {
    const id = '00112233-4455-4677-8899-aabbccddeeff';
    const assignee: ModuleField = { key: '__workflow_assignee', type: FieldType.SELECT, labels: { fa: 'مسئول' } };
    const marketer: ModuleField = { key: 'marketer', type: FieldType.RELATION, labels: { fa: 'بازاریاب' }, relationConfig: { targetModule: 'profiles' } };
    const row = { __workflow_assignee: 'user_' + id, marketer: id };
    const rpc = vi.fn().mockResolvedValue({ data: [{ id, display_name: 'کاربر آزمایشی', lifecycle_state: 'deleted' }], error: null });
    const labels = await loadReportResultUserLabels({ rpc } as any, [assignee, marketer], [row]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('get_report_user_identities', { p_user_ids: [id] });
    for (const field of [assignee, marketer]) {
      expect(formatReportCellValue(field, { ...row, __report_user_labels: labels }, {
        [field.key]: [{ label: 'کاربر حذف شده', value: row[field.key as keyof typeof row] }],
      })).toBe('کاربر آزمایشی (حذف‌شده)');
    }
  });
});
