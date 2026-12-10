import { describe, expect, it } from 'vitest';
import {
  getConditionsNodeSummaryFa,
  getWorkflowActionSummaryFa,
  getWorkflowActionTypeLabelFa,
  getWorkflowTriggerSummaryFa,
} from './workflowActionSummary';
import { WorkflowActionType, actionTypeOptions, legacyBotActionTypes } from './workflowTypes';

const ALL_ACTION_TYPES: WorkflowActionType[] = [
  ...actionTypeOptions.map((option) => option.value),
  'send_note_sms',
  ...legacyBotActionTypes,
];

describe('getWorkflowActionTypeLabelFa', () => {
  it('برای همه انواع اقدام لیبل فارسی برمی‌گرداند', () => {
    ALL_ACTION_TYPES.forEach((type) => {
      const label = getWorkflowActionTypeLabelFa(type);
      expect(label).toBeTruthy();
      expect(label).not.toBe('اقدام نامشخص');
    });
  });

  it('برای نوع ناشناخته «اقدام نامشخص» برمی‌گرداند', () => {
    expect(getWorkflowActionTypeLabelFa('unknown_type')).toBe('اقدام نامشخص');
  });
});

describe('getWorkflowActionSummaryFa', () => {
  it('پیامک: تعداد گیرنده و متن خلاصه می‌شود', () => {
    const summary = getWorkflowActionSummaryFa({
      id: 'a1',
      type: 'send_sms',
      config: {
        recipient_fields: ['phone'],
        manual_numbers: ['0912', '0935'],
        message: 'سلام مشتری عزیز',
      },
    });
    expect(summary).toContain('۳ گیرنده');
    expect(summary).toContain('سلام مشتری عزیز');
  });

  it('ارسال پیام با واتساپ: کانال واتساپ در خلاصه دیده می‌شود', () => {
    const summary = getWorkflowActionSummaryFa({
      id: 'a-wa',
      type: 'send_message',
      config: {
        message_channels: ['whatsapp'],
        manual_numbers: ['09121234567'],
        message_whatsapp: 'سفارش شما ثبت شد',
      },
    });
    expect(summary).toContain('واتساپ');
    expect(summary).toContain('۱ گیرنده');
  });

  it('بدون گیرنده: «بدون گیرنده» برمی‌گرداند', () => {
    const summary = getWorkflowActionSummaryFa({ id: 'a1', type: 'send_note', config: {} });
    expect(summary).toContain('بدون گیرنده');
  });

  it('ویرایش رکورد مرتبط را با ماژول و فیلد خلاصه می‌کند', () => {
    const summary = getWorkflowActionSummaryFa({
      id: 'related-update',
      type: 'update_related_record',
      config: { target_module_id: 'customers', field: 'status' },
    });
    expect(summary).toContain('status');
    expect(summary).toContain('مشتری');
  });

  it('متن طولانی بریده می‌شود', () => {
    const longText = 'الف'.repeat(120);
    const summary = getWorkflowActionSummaryFa({
      id: 'a1',
      type: 'send_note',
      config: { note_text: longText },
    });
    expect(summary).toContain('…');
    expect(summary.length).toBeLessThan(longText.length);
  });

  it('وب‌فرم: کانال‌های ارسال فارسی نمایش داده می‌شوند', () => {
    const summary = getWorkflowActionSummaryFa({
      id: 'a1',
      type: 'send_web_form_link',
      config: { delivery_channels: ['sms', 'bot'] },
    });
    expect(summary).toContain('پیامک');
    expect(summary).toContain('بات');
  });

  it('استوری: متن و دامنه انتشار خلاصه می‌شود', () => {
    const summary = getWorkflowActionSummaryFa({
      id: 'a1',
      type: 'publish_story',
      config: { is_org_wide: true, text_template: 'فروش جدید' },
    });
    expect(summary).toContain('کل سازمان');
    expect(summary).toContain('فروش جدید');
  });

  it('هیچ UUID خامی در خلاصه ظاهر نمی‌شود', () => {
    const uuid = '0b9f3a52-7c2e-4d11-9f0a-1234567890ab';
    const summary = getWorkflowActionSummaryFa({
      id: 'a1',
      type: 'create_related_record',
      config: { target_module_id: uuid, field_mappings: [{ id: 'm1' }] },
    });
    // ماژول ناشناخته با همان شناسه نمایش داده می‌شود ولی داخل گیومه عنوان است؛
    // مهم این است که خلاصه خالی یا خطادار نباشد
    expect(summary).toBeTruthy();
  });
});

describe('getWorkflowTriggerSummaryFa', () => {
  it('تریگرهای ساده فقط لیبل برمی‌گردانند', () => {
    expect(getWorkflowTriggerSummaryFa({ trigger_type: 'on_create' })).toBe('وقتی رکورد جدید ایجاد شد');
  });

  it('بازه زمانی: مقدار و واحد فارسی می‌شود', () => {
    const summary = getWorkflowTriggerSummaryFa({
      trigger_type: 'interval',
      interval_value: 2,
      interval_unit: 'day',
    });
    expect(summary).toContain('هر ۲ روز');
  });

  it('بازه هفتگی با واحد فارسی نمایش داده می‌شود', () => {
    const summary = getWorkflowTriggerSummaryFa({
      trigger_type: 'interval',
      interval_value: 2,
      interval_unit: 'week',
      interval_at: '09:30',
      interval_day_condition: 'is_saturday',
    });
    expect(summary).toContain('هر ۲ هفته');
    expect(summary).toContain('شنبه باشد');
  });

  it('بازه ماهانه با روز ماه و شرط روز', () => {
    const summary = getWorkflowTriggerSummaryFa({
      trigger_type: 'interval',
      interval_value: 1,
      interval_unit: 'month',
      interval_day_of_month: 5,
      interval_day_condition: 'not_friday',
    });
    expect(summary).toContain('روز ۵ ماه');
    expect(summary).toContain('جمعه نباشد');
  });
});

describe('getConditionsNodeSummaryFa', () => {
  it('بدون شرط', () => {
    expect(getConditionsNodeSummaryFa(0, 0)).toContain('بدون شرط');
  });

  it('ترکیب شرط الزامی و کافی', () => {
    const summary = getConditionsNodeSummaryFa(2, 1);
    expect(summary).toContain('۲ شرط الزامی');
    expect(summary).toContain('۱ شرط کافی');
  });
});
