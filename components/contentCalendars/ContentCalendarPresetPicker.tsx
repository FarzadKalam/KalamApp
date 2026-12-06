import { useEffect, useRef, useState } from 'react';
import { App, Button, Form, Input, Modal, Select, Skeleton, Tooltip } from 'antd';
import {
  AppstoreOutlined, BookOutlined, BulbOutlined, CameraOutlined, DeleteOutlined,
  MailOutlined, PictureOutlined, PlayCircleOutlined, PlusOutlined, SendOutlined,
  SettingOutlined, VideoCameraOutlined,
} from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { FieldType } from '../../types';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import {
  applyCalendarPresetSettings, CALENDAR_PRESET_FIELD_TYPES, CONTENT_CALENDAR_PRESETS,
  type CalendarPreset, type CalendarPresetSettings,
} from '../../utils/contentCalendarPresets';

const icons: Record<string, typeof PictureOutlined> = {
  story: CameraOutlined, reel: PlayCircleOutlined, post: PictureOutlined, carousel: AppstoreOutlined,
  channel_post: SendOutlined, article: BookOutlined, newsletter: MailOutlined,
  video_production: VideoCameraOutlined, ai_production: BulbOutlined,
};

type Props = {
  orgId: string;
  canCustomize: boolean;
  creating: boolean;
  onChoose: (preset: CalendarPreset) => void;
};

export default function ContentCalendarPresetPicker({ orgId, canCustomize, creating, onChoose }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm<CalendarPresetSettings>();
  const [settings, setSettings] = useState<Record<string, CalendarPresetSettings>>({});
  const [loading, setLoading] = useState(Boolean(orgId));
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<CalendarPreset | null>(null);
  const [saving, setSaving] = useState(false);
  const changesInFlight = useRef(false);
  const settingsTable = () => supabase.from('content_calendar_presets');

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    const load = async () => {
      try {
        const { data, error } = await settingsTable().select('preset_key,customization').eq('org_id', orgId);
        if (error) throw error;
        if (active) setSettings(Object.fromEntries((data || []).map((row) => [row.preset_key, row.customization])));
      } catch {
        if (active) setLoadFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [orgId, attempt]);

  const save = async (customization: CalendarPresetSettings) => {
    if (!editing || !orgId || !canCustomize || changesInFlight.current) return;
    changesInFlight.current = true;
    setSaving(true);
    try {
      const next = {
        title: customization.title.trim(),
        stages: editing.stages.map((stage, index) => ({
          key: stage.key,
          title: customization.stages[index]?.title?.trim() || stage.title,
          fields: (customization.stages[index]?.fields || []).map((field) => ({ ...field, label: field.label.trim() })),
        })),
      };
      const { data, error } = await settingsTable()
        .upsert({ org_id: orgId, preset_key: editing.key, customization: next })
        .select('preset_key').single();
      if (error) throw error;
      if (!data?.preset_key) throw new Error('ذخیرهٔ شخصی‌سازی تأیید نشد.');
      setSettings((current) => ({ ...current, [editing.key]: next }));
      message.success('الگوی تقویم برای این سازمان به‌روز شد.');
      setEditing(null);
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ شخصی‌سازی ناموفق بود.'));
    } finally {
      changesInFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-label="الگوهای آمادهٔ محتوا" className="space-y-3">
      <h3 className="m-0 text-sm font-bold text-gray-800 dark:text-gray-100">الگوهای آمادهٔ محتوا</h3>
      {loading ? <Skeleton active title={false} paragraph={{ rows: 3 }} /> : (
        <>
          {loadFailed ? (
            <div role="status" className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              تنظیمات سازمان بارگیری نشد. الگوهای پیش‌فرض در دسترس‌اند.
              <Button size="small" onClick={() => setAttempt((current) => current + 1)}>تلاش دوباره</Button>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CONTENT_CALENDAR_PRESETS.map((base) => {
              const preset = applyCalendarPresetSettings(base, settings[base.key]);
              const Icon = icons[base.key];
              const editLabel = `شخصی‌سازی ${preset.title}`;
              const editable = canCustomize && Boolean(orgId) && !loadFailed;
              return (
                <div key={preset.key} className="relative min-w-0 rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-white/5">
                  <button
                    type="button"
                    aria-label={preset.title}
                    onClick={() => onChoose(preset)}
                    disabled={creating}
                    className={`flex h-full min-h-24 w-full min-w-0 flex-col items-start justify-center gap-1 rounded-xl p-3 text-start transition hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 disabled:opacity-60 dark:hover:bg-white/5 ${editable ? 'pe-11' : ''}`}
                  >
                    <Icon aria-hidden="true" className="text-xl text-leather-600 dark:text-leather-300" />
                    <span className="break-words text-sm font-bold text-gray-800 dark:text-gray-100">{preset.title}</span>
                    {preset.stages.length > 1 ? (
                      <span className="text-xs leading-5 text-gray-600 dark:text-gray-300">
                        {preset.stages.map((stage) => stage.title).join('، ')}
                      </span>
                    ) : null}
                  </button>
                  {editable ? (
                    <Tooltip title={editLabel}>
                      <button
                        type="button"
                        aria-label={editLabel}
                        disabled={creating}
                        className="absolute end-0 top-0 flex h-11 w-11 items-center justify-center rounded-xl text-gray-600 hover:text-leather-600 focus-visible:outline focus-visible:outline-2 dark:text-gray-300"
                        onClick={() => {
                          form.resetFields();
                          setEditing(preset);
                        }}
                      >
                        <SettingOutlined aria-hidden="true" />
                      </button>
                    </Tooltip>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}
      <Modal
        open={Boolean(editing)}
        title={editing ? `شخصی‌سازی ${editing.title}` : undefined}
        okText="ذخیره برای سازمان"
        cancelText="انصراف"
        onOk={form.submit}
        onCancel={() => { if (!saving) setEditing(null); }}
        confirmLoading={saving}
        destroyOnHidden
      >
        {editing ? (
          <Form form={form} layout="vertical" initialValues={editing} onFinish={save} preserve={false}>
            <Form.Item name="title" label="عنوان کارت" rules={[{ required: true, whitespace: true, message: 'عنوان کارت را وارد کنید.' }]}>
              <Input maxLength={80} />
            </Form.Item>
            {editing.stages.map((stage, stageIndex) => (
              <section key={stage.key} className="mb-3 rounded-xl border border-gray-200 p-3 dark:border-gray-700">
                {editing.stages.length > 1 ? (
                  <Form.Item name={['stages', stageIndex, 'title']} label={`عنوان مرحلهٔ ${(stageIndex + 1).toLocaleString('fa-IR')}`}
                    rules={[{ required: true, whitespace: true, message: 'عنوان مرحله را وارد کنید.' }]}>
                    <Input maxLength={80} />
                  </Form.Item>
                ) : <h4 className="mb-2 text-sm font-bold">فیلدهای اختصاصی</h4>}
                <Form.List name={['stages', stageIndex, 'fields']}>
                  {(fields, { add, remove }) => (
                    <>
                      {fields.map((entry) => (
                        <div key={entry.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                          <Form.Item hidden name={[entry.name, 'key']}><Input /></Form.Item>
                          <Form.Item name={[entry.name, 'label']} label="عنوان فیلد"
                            rules={[{ required: true, whitespace: true, message: 'عنوان فیلد را وارد کنید.' }]}>
                            <Input maxLength={80} />
                          </Form.Item>
                          <Form.Item name={[entry.name, 'type']} label="نوع فیلد"
                            rules={[{ required: true, message: 'نوع فیلد را انتخاب کنید.' }]}>
                            <Select options={CALENDAR_PRESET_FIELD_TYPES} />
                          </Form.Item>
                          <Button className="mb-6" type="text" danger icon={<DeleteOutlined />}
                            aria-label={`حذف فیلد ${(entry.name + 1).toLocaleString('fa-IR')}`} onClick={() => remove(entry.name)} />
                        </div>
                      ))}
                      <Button icon={<PlusOutlined />} type="dashed" disabled={fields.length >= 16}
                        onClick={() => add({ key: `field_${crypto.randomUUID().replaceAll('-', '')}`, type: FieldType.TEXT })}>
                        افزودن فیلد
                      </Button>
                    </>
                  )}
                </Form.List>
              </section>
            ))}
          </Form>
        ) : null}
      </Modal>
    </section>
  );
}
