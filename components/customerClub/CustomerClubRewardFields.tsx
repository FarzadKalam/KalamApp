import React from 'react';
import { Button, Card, Form, Input, InputNumber, Select } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { FormInstance } from 'antd';
import type { CustomerClubLevel } from '../../utils/customerClubLevels';

export type ClubRewardTiming = { mode: 'fixed' | 'global' | 'personal'; days?: number };
export type ClubRewardItem = {
  key: string;
  title: string;
  kind: 'credit' | 'discount' | 'gift';
  instructions?: string;
  value?: number;
  discount_type?: 'amount' | 'percent';
};

export function createClubRewardItem(title = '', value?: number): ClubRewardItem {
  return { key: crypto.randomUUID(), kind: 'credit', title, value, discount_type: 'amount' };
}

export function CustomerClubScheduleFields({ form, fixedDates, locked }: { form: FormInstance; fixedDates: React.ReactNode; locked: boolean }) {
  const mode = Form.useWatch('timing_mode', form) || 'fixed';
  return (
    <>
      <Form.Item label="زمان‌بندی طرح" name="timing_mode" rules={[{ required: true }]}>
        <Select disabled={locked} options={[
          { label: 'بازهٔ ثابت', value: 'fixed' },
          { label: 'مدت پس از فعال‌سازی طرح', value: 'global' },
          { label: 'مدت پس از اولین احراز شرایط هر مشتری', value: 'personal' },
        ]} />
      </Form.Item>
      <Form.Item label="روش صدور و مصرف" name="usage_mode" rules={[{ required: true }]}>
        <Select options={[{ label: 'یک‌بارمصرف', value: 'once' }, { label: 'مستمر', value: 'continuous' }]} />
      </Form.Item>
      {mode === 'fixed' ? fixedDates : (
        <Form.Item label="انقضا چند روز پس از فعال‌سازی؟" name="timing_days" rules={[{ required: true, type: 'number', min: 1, max: 36500 }]}>
          <InputNumber min={1} max={36500} precision={0} className="w-full" disabled={locked} />
        </Form.Item>
      )}
    </>
  );
}

function RewardItemFields({ index, form }: { index: number; form: FormInstance }) {
  const kind = Form.useWatch(['rewards', index, 'kind'], form) || 'credit';
  const discountType = Form.useWatch(['rewards', index, 'discount_type'], form) || 'amount';
  return (
    <div className="grid gap-x-3 sm:grid-cols-2">
      <Form.Item name={[index, 'key']} hidden><Input /></Form.Item>
      <Form.Item name={[index, 'title']} label="عنوان پاداش برای مشتری" rules={[{ required: true, whitespace: true }]}><Input maxLength={120} /></Form.Item>
      <Form.Item name={[index, 'kind']} label="نوع پاداش">
        <Select options={[{ value: 'credit', label: 'اعتبار' }, { value: 'discount', label: 'کد تخفیف شخصی' }, { value: 'gift', label: 'هدیه با تحویل توسط کارشناس' }]} />
      </Form.Item>
      {kind === 'discount' && <Form.Item name={[index, 'discount_type']} label="نوع تخفیف">
        <Select options={[{ value: 'amount', label: 'مبلغ ثابت' }, { value: 'percent', label: 'درصد' }]} />
      </Form.Item>}
      {kind !== 'gift' && <Form.Item name={[index, 'value']} label={kind === 'discount' && discountType === 'percent' ? 'درصد تخفیف' : 'مبلغ'}
        rules={[{ required: true, type: 'number', min: 0.01, max: kind === 'discount' && discountType === 'percent' ? 100 : undefined }]}>
        <InputNumber className="w-full" min={0.01} max={kind === 'discount' && discountType === 'percent' ? 100 : undefined} />
      </Form.Item>}
      <Form.Item name={[index, 'instructions']} label="راهنمای استفاده" className="sm:col-span-2"
        rules={kind === 'gift' ? [{ required: true, whitespace: true }] : undefined}>
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} maxLength={1000} />
      </Form.Item>
    </div>
  );
}

export function CustomerClubPromotionFields({ form, levels }: { form: FormInstance; levels: CustomerClubLevel[] }) {
  return (
    <div className="space-y-3">
      <Form.Item label="سطح مقصد" name="target_level" rules={[{ required: true, message: 'سطح مقصد را انتخاب کنید.' }]}>
        <Select options={levels.filter(({ key }) => key !== 'normal').map(({ key, label }) => ({ value: key, label }))} />
      </Form.Item>
      <Form.List name="rewards" rules={[{ validator: async (_, values) => {
        if (!values?.length) throw new Error('دست‌کم یک پاداش اضافه کنید.');
      } }]}>
        {(fields, { add, remove }, { errors }) => (
          <div className="space-y-3">
            {fields.map((field) => <Card key={field.key} size="small" title="پاداش ارتقا" extra={
              <Button type="text" danger icon={<DeleteOutlined />} aria-label="حذف پاداش" onClick={() => remove(field.name)} />
            }><RewardItemFields form={form} index={field.name} /></Card>)}
            <Form.ErrorList errors={errors} />
            <Button icon={<PlusOutlined />} disabled={fields.length >= 30} onClick={() => add(createClubRewardItem())}>افزودن پاداش</Button>
          </div>
        )}
      </Form.List>
    </div>
  );
}
