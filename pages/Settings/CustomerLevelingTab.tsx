import { useEffect, useState } from 'react';
import { App, Button, Card, Empty, Input, InputNumber, Select, Space, Spin, Switch, Typography } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, GiftOutlined, PlusOutlined, SaveOutlined, SyncOutlined } from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import { getFieldLabelFa } from '../../utils/fieldLabel';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { syncAllCustomerLevels } from '../../utils/customerLeveling';
import { MODULE_SETTINGS_UPDATED_EVENT } from '../../utils/moduleSettingsRuntime';
import { type CustomerClubLevel, type CustomerClubLevelSettings, loadCustomerClubLevelSettings } from '../../utils/customerClubLevels';
import { useCurrencyConfig } from '../../utils/currency';
import PriceAmountInput from '../../components/PriceAmountInput';
import { invoicesConfig } from '../../modules/invoicesConfig';
import type { ModuleField } from '../../types';
import CustomerClubLevelMessages from '../../components/customerClub/CustomerClubLevelMessages';

type Props = {
  canEdit: boolean;
  onAddReward?: (level: CustomerClubLevel) => void;
  onEditReward?: (id: string) => void;
  rewardPlans?: Array<{ id: string; name: string; levelKey?: string }>;
  onSaved?: () => void;
  notificationVariableFields?: ModuleField[];
};

const statusField = invoicesConfig.fields.find((field) => field.key === 'status');
const levelColors = [
  { label: 'آبی', value: 'blue' },
  { label: 'خاکستری', value: 'gray' },
  { label: 'طلایی', value: 'gold' },
  { label: 'بنفش', value: 'purple' },
  { label: 'سبز', value: 'green' },
  { label: 'قرمز', value: 'red' },
];

export default function CustomerLevelingTab({ canEdit, onAddReward, onEditReward, rewardPlans = [], onSaved, notificationVariableFields }: Props) {
  const { message } = App.useApp();
  const { label: currency } = useCurrencyConfig();
  const [settings, setSettings] = useState<CustomerClubLevelSettings | null>();
  const [savedLevelKeys, setSavedLevelKeys] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let active = true;
    void loadCustomerClubLevelSettings(supabase).then((data) => {
      if (active) {
        setSettings(data);
        setSavedLevelKeys(data?.levels.map(({ key }) => key) || []);
      }
    }).catch((error) => {
      if (!active) return;
      setSettings(null);
      message.error(toFaErrorMessage(error, 'بارگیری سطح‌بندی ناموفق بود.'));
    });
    return () => { active = false; };
  }, [message]);

  function change(patch: Partial<CustomerClubLevelSettings>) {
    setSettings((current) => current && { ...current, ...patch });
    setDirty(true);
  }

  function editLevel(index: number, patch: Partial<CustomerClubLevel>) {
    if (!settings) return;
    change({ levels: settings.levels.map((level, position) => position === index ? { ...level, ...patch } : level) });
  }

  function moveLevel(index: number, offset: number) {
    if (!settings) return;
    const levels = [...settings.levels];
    const [level] = levels.splice(index, 1);
    levels.splice(index + offset, 0, level);
    change({ levels });
  }

  async function save() {
    if (!settings || !canEdit) return;
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('save_customer_club_level_settings', {
        p_settings: { ...settings, levels: settings.levels.map((level) => ({ ...level, label: level.label.trim() })) },
      });
      if (error) throw error;
      const saved = data as CustomerClubLevelSettings;
      setSettings(saved);
      setSavedLevelKeys(saved.levels.map(({ key }) => key));
      setDirty(false);
      window.dispatchEvent(new CustomEvent(MODULE_SETTINGS_UPDATED_EVENT));
      message.success('سطح‌بندی مشتریان ذخیره شد.');
      onSaved?.();
    } catch (error) {
      message.error(toFaErrorMessage(error, 'ذخیرهٔ سطح‌بندی ناموفق بود.'));
    } finally {
      setSaving(false);
    }
  }

  async function recalculate() {
    setSyncing(true);
    try {
      await syncAllCustomerLevels({ supabase });
      message.success('سطح مشتریان بازبینی شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error, 'بازبینی سطح مشتریان ناموفق بود.'));
    } finally {
      setSyncing(false);
    }
  }

  if (settings === undefined) return <div className="p-6 text-center"><Spin /></div>;
  if (settings === null) return <Empty description="تنظیمات سطح‌بندی در دسترس نیست." />;

  const disabled = !canEdit || saving;
  return (
    <div className="mx-auto max-w-6xl space-y-4 py-3">
      <Card size="small">
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Space><Switch checked={settings.enabled} disabled={disabled} onChange={(enabled) => change({ enabled })} aria-label="سطح‌بندی خودکار" /> سطح‌بندی خودکار</Space>
          <label className="grid gap-1">
            وضعیت‌های مؤثر در خرید ({statusField ? getFieldLabelFa(statusField, { moduleId: 'invoices' }) : 'فاکتور'})
            <Select mode="multiple" value={settings.eligible_statuses} options={statusField?.options} disabled={disabled} onChange={(eligible_statuses) => change({ eligible_statuses })} />
          </label>
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {settings.levels.map((level, index) => (
          <Card key={level.key} size="small" title={level.label || 'سطح جدید'} extra={index > 0 && canEdit && (
            <Space>
              <Button icon={<ArrowUpOutlined />} aria-label="انتقال سطح به بالا" disabled={disabled || index < 2} onClick={() => moveLevel(index, -1)} />
              <Button icon={<ArrowDownOutlined />} aria-label="انتقال سطح به پایین" disabled={disabled || index === settings.levels.length - 1} onClick={() => moveLevel(index, 1)} />
            </Space>
          )}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">نام سطح<Input maxLength={100} value={level.label} disabled={disabled} onChange={(event) => editLevel(index, { label: event.target.value })} /></label>
              <label className="grid gap-1">رنگ<Select value={level.color} options={levelColors} disabled={disabled} onChange={(color) => editLevel(index, { color })} /></label>
              {index > 0 && (
                <>
                  {level.manual && <Button className="sm:col-span-2" disabled={disabled} onClick={() => editLevel(index, { manual: false })}>تعریف معیار ارتقای خودکار</Button>}
                  {!level.manual && (
                    <>
                      <label className="grid gap-1">حداقل تعداد خرید<InputNumber className="w-full" min={0} precision={0} value={level.min_purchase_count} disabled={disabled} onChange={(value) => editLevel(index, { min_purchase_count: value ?? 0 })} /></label>
                      <label className="grid gap-1">حداقل مبلغ خرید<PriceAmountInput currencyLabel={currency} min={0} value={level.min_total_spend} disabled={disabled} onChange={(value) => editLevel(index, { min_total_spend: Number(value ?? 0) })} /></label>
                      <label className="grid gap-1">حداقل مدت آشنایی (روز)<InputNumber className="w-full" min={0} precision={0} value={level.min_acquaintance_days} disabled={disabled} onChange={(value) => editLevel(index, { min_acquaintance_days: value ?? 0 })} /></label>
                      <label className="grid gap-1">افت پس از چند روز بدون خرید؟<InputNumber className="w-full" min={1} max={36500} precision={0} value={level.inactivity_days} disabled={disabled} placeholder="اختیاری" onChange={(inactivity_days) => editLevel(index, { inactivity_days })} /></label>
                    </>
                  )}
                </>
              )}
            </div>
            {index > 0 && onAddReward && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {rewardPlans.filter((plan) => plan.levelKey === level.key).map((plan) => (
                  <Button key={plan.id} type="link" icon={<GiftOutlined />} onClick={() => onEditReward?.(plan.id)}>{plan.name}</Button>
                ))}
                {canEdit && <Button icon={<GiftOutlined />} disabled={disabled || dirty} onClick={() => onAddReward(level)}>افزودن طرح پاداش ارتقا</Button>}
              </div>
            )}
            {canEdit && notificationVariableFields && savedLevelKeys.includes(level.key) && (
              <CustomerClubLevelMessages level={level} variableFields={notificationVariableFields} />
            )}
          </Card>
        ))}
      </div>
      {onEditReward && rewardPlans.some(plan => !settings.levels.some(level => level.key === plan.levelKey && level.key !== 'normal')) && (
        <Card size="small" title="طرح‌های نیازمند انتخاب سطح">
          <div className="flex flex-wrap gap-2">
            {rewardPlans.filter(plan => !settings.levels.some(level => level.key === plan.levelKey && level.key !== 'normal'))
              .map(plan => <Button key={plan.id} onClick={() => onEditReward(plan.id)}>{plan.name}</Button>)}
          </div>
        </Card>
      )}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button icon={<PlusOutlined />} disabled={disabled} onClick={() => change({ levels: [...settings.levels, {
            key: `level_${crypto.randomUUID().replaceAll('-', '')}`, label: '', color: 'blue',
            min_purchase_count: 0, min_total_spend: 0, min_acquaintance_days: 0, inactivity_days: null,
          }] })}>افزودن سطح</Button>
          <Button icon={<SyncOutlined />} onClick={recalculate} loading={syncing} disabled={dirty || disabled}>بازبینی سطح مشتریان</Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save} disabled={!dirty || !settings.eligible_statuses.length || settings.levels.some(({ label }) => !label.trim())}>ذخیرهٔ سطح‌بندی</Button>
        </div>
      )}
      <Typography.Text type="secondary">هر سه معیار ارتقا باید برقرار باشند. در صورت تعریف مهلت حفظ سطح، افت یک پله‌ای است.</Typography.Text>
    </div>
  );
}
