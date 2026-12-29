import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Checkbox, Col, Empty, Form, Modal, Radio, Row, Select, Spin, Switch, Typography } from 'antd';
import {
  ApartmentOutlined,
  AuditOutlined,
  BookOutlined,
  CalendarOutlined,
  DollarOutlined,
  FileDoneOutlined,
  SaveOutlined,
  SettingOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { ACCOUNTING_PERMISSION_KEY, SETTINGS_PERMISSION_KEY, fetchCurrentUserRolePermissions } from '../utils/permissions';
import { ModuleSettingsStore, SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE } from './Settings/moduleSettingsTypes';
import { fetchSessionBootstrap } from '../utils/sessionCache';
import {
  DEFAULT_ACCOUNTING_POSTING_POLICY,
  invalidateOrgAccountingPostingPolicyCache,
  normalizeAccountingPostingPolicy,
  type AccountingPostingMode,
  type OrgAccountingPostingPolicy,
} from '../utils/invoiceAccountingPolicy';
import { toFaErrorMessage } from '../utils/errorMessageFa';

const { Title, Text } = Typography;

interface AccountOption {
  value: string;
  label: string;
  code?: string | null;
  name?: string | null;
  account_type?: string | null;
}

const DEFAULT_ACCOUNT_CODE_PRIORITY: Record<string, string[]> = {
  default_accounts_receivable_id: ['1111', '111'],
  default_accounts_payable_id: ['2101', '210'],
  default_sales_revenue_id: ['4101', '410'],
  default_payment_cash_id: ['1101'],
  default_payment_bank_id: ['1102'],
  default_sales_discount_id: ['4102'],
  default_cogs_id: ['5101'],
  default_inventory_asset_id: ['1301'],
  default_sales_tax_id: ['2111'],
  default_purchase_tax_id: ['5301'],
  default_expense_account_id: ['5202', '5204'],
  default_expense_payable_id: ['2101'],
  default_employee_advance_id: ['1122'],
  default_payroll_expense_id: ['5201'],
  default_payroll_payable_id: ['2121'],
  default_payroll_tax_id: ['2122'],
  default_employee_insurance_payable_id: ['2123'],
  default_employer_insurance_expense_id: ['5203'],
  default_employer_insurance_payable_id: ['2123'],
  default_cheques_payable_id: ['2102'],
  default_cheques_receivable_id: ['1112'],
  default_barter_clearing_id: ['2124'],
  default_retained_earnings_id: ['3201'],
  default_profit_loss_summary_id: ['3202'],
  default_closing_balance_id: ['9901'],
  default_opening_balance_id: ['9902'],
};

const AUTO_POSTING_MODULE_OPTIONS = [
  { key: 'invoices', label: 'فاکتور فروش' },
  { key: 'purchase_invoices', label: 'فاکتور خرید' },
  { key: 'sales_return_invoices', label: 'برگشت از فروش' },
  { key: 'purchase_return_invoices', label: 'برگشت از خرید' },
  { key: 'expense_documents', label: 'اسناد هزینه' },
  { key: 'employee_advances', label: 'مساعده‌های کارکنان' },
  { key: 'payroll_slips', label: 'فیش‌های حقوقی' },
  { key: 'cheques', label: 'چک‌ها' },
  { key: 'barters', label: 'تهاترها' },
  { key: 'cash_bank_operations', label: 'عملیات نقد و بانک' },
] as const;

const resolveDefaultAccountsByCode = (accounts: AccountOption[]) => {
  const byCode = new Map<string, string>();
  accounts.forEach((acc) => {
    const code = String(acc.code || '').trim();
    if (!code) return;
    if (!byCode.has(code)) byCode.set(code, acc.value);
  });

  const defaults: Record<string, string | undefined> = {};
  Object.entries(DEFAULT_ACCOUNT_CODE_PRIORITY).forEach(([key, codes]) => {
    const matched = codes.map((c) => byCode.get(c)).find(Boolean);
    if (matched) defaults[key] = matched;
  });

  const findByTypeAndKeyword = (accountType: string, keywords: string[]): string | undefined => {
    const row = accounts.find((acc) => {
      const type = String(acc.account_type || '').trim().toLowerCase();
      if (type !== accountType) return false;
      const haystack = `${String(acc.name || '')} ${String(acc.code || '')}`.toLowerCase();
      return keywords.some((kw) => haystack.includes(kw.toLowerCase()));
    });
    return row?.value;
  };

  defaults.default_accounts_receivable_id =
    defaults.default_accounts_receivable_id ||
    findByTypeAndKeyword('asset', ['دریافتنی', 'receivable']);
  defaults.default_accounts_payable_id =
    defaults.default_accounts_payable_id ||
    findByTypeAndKeyword('liability', ['پرداختنی', 'payable']);
  defaults.default_sales_revenue_id =
    defaults.default_sales_revenue_id ||
    findByTypeAndKeyword('income', ['فروش', 'درآمد', 'revenue']);
  defaults.default_payment_cash_id =
    defaults.default_payment_cash_id ||
    findByTypeAndKeyword('asset', ['صندوق', 'cash']);
  defaults.default_payment_bank_id =
    defaults.default_payment_bank_id ||
    findByTypeAndKeyword('asset', ['بانک', 'bank']);
  defaults.default_inventory_asset_id =
    defaults.default_inventory_asset_id ||
    findByTypeAndKeyword('asset', ['موجودی', 'inventory']);
  defaults.default_cogs_id =
    defaults.default_cogs_id ||
    findByTypeAndKeyword('expense', ['بهای تمام', 'cost', 'cogs']);

  return Object.fromEntries(
    Object.entries(defaults).filter(([, value]) => Boolean(value))
  ) as Record<string, string>;
};

const getResolvedCurrentOrgId = async () => {
  const session = await fetchSessionBootstrap(supabase);
  return String(session?.orgId || '').trim() || null;
};

const get = (obj: object, path: string, defaultValue: any = undefined) => {
  const travel = (regexp: RegExp) =>
    String.prototype.split
      .call(path, regexp)
      .filter(Boolean)
      .reduce((res, key) => (res !== null && res !== undefined ? res[key as keyof typeof res] : res), obj);
  const result = travel(/[,[\]]+?/) || travel(/[,[\].]+?/);
  return result === undefined || result === obj ? defaultValue : result;
};

const DefaultAccountsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSave: () => void;
}> = ({ open, onClose, onSave }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('chart_of_accounts')
        .select('id, name, code, account_type')
        .order('code');
      if (error) throw error;
      setAccounts(
        (data || []).map((acc: any) => ({
          value: acc.id,
          label: `${acc.code} - ${acc.name}`,
          code: acc.code || null,
          name: acc.name || null,
          account_type: acc.account_type || null,
        }))
      );
    } catch (err) {
      message.error(toFaErrorMessage(err, 'خطا در خواندن لیست حساب‌ها'));
    } finally {
      setLoading(false);
    }
  }, [message]);

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    try {
      const currentOrgId = await getResolvedCurrentOrgId();
      let query = supabase
        .from('integration_settings')
        .select('id, settings')
        .eq('connection_type', SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE)
        .limit(1);

      query = currentOrgId
        ? query.eq('org_id', currentOrgId)
        : query.is('org_id', null);

      const { data, error } = await query.maybeSingle();
      if (error && String(error.code) !== 'PGRST116') throw error;

      const accountingSettings = get(data?.settings || {}, 'modules.accounting.defaults');
      if (accountingSettings) {
        form.setFieldsValue(accountingSettings);
      }
    } catch (err) {
      message.error(toFaErrorMessage(err, 'خطا در خواندن تنظیمات پیش‌فرض حسابداری'));
    } finally {
      setLoading(false);
    }
  }, [form, message]);

  useEffect(() => {
    if (open) {
      void fetchAccounts();
      void fetchSettings();
    }
  }, [open, fetchAccounts, fetchSettings]);

  useEffect(() => {
    if (!open || !accounts.length) return;
    const keys = Object.keys(DEFAULT_ACCOUNT_CODE_PRIORITY);
    const currentValues = form.getFieldsValue(keys);
    const suggested = resolveDefaultAccountsByCode(accounts);
    const patch: Record<string, string> = {};
    keys.forEach((key) => {
      if (!currentValues?.[key] && suggested[key]) patch[key] = suggested[key];
    });
    if (Object.keys(patch).length > 0) {
      form.setFieldsValue(patch);
    }
  }, [accounts, form, open]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      const currentOrgId = await getResolvedCurrentOrgId();

      let fetchQuery = supabase
        .from('integration_settings')
        .select('id, settings')
        .eq('connection_type', SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE)
        .limit(1);

      fetchQuery = currentOrgId
        ? fetchQuery.eq('org_id', currentOrgId)
        : fetchQuery.is('org_id', null);

      const { data: currentSettingsData, error: fetchError } = await fetchQuery.maybeSingle();
      if (fetchError && String(fetchError.code) !== 'PGRST116') throw fetchError;

      const currentSettings = (currentSettingsData?.settings || { modules: {} }) as ModuleSettingsStore;
      const newSettingsPayload = {
        ...currentSettings,
        modules: {
          ...(currentSettings.modules || {}),
          accounting: {
            ...get(currentSettings, 'modules.accounting', {}),
            defaults: values,
          },
        },
      };

      const { error: upsertError } = await supabase
        .from('integration_settings')
        .upsert({
          id: currentSettingsData?.id || undefined,
          org_id: currentOrgId,
          connection_type: SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE,
          provider: 'core',
          is_active: true,
          settings: newSettingsPayload,
        }, { onConflict: 'connection_type, org_id' });

      if (upsertError) throw upsertError;

      message.success('تنظیمات حساب‌های پیش‌فرض ذخیره شد.');
      onSave();
      onClose();
    } catch (err) {
      message.error(toFaErrorMessage(err, 'خطا در ذخیره تنظیمات.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="تنظیم حساب‌های پیش‌فرض"
      open={open}
      onCancel={onClose}
      width={680}
      destroyOnHidden
      footer={[
        <Button key="back" onClick={onClose}>
          انصراف
        </Button>,
        <Button
          key="submit"
          type="primary"
          loading={saving}
          onClick={handleSave}
          icon={<SaveOutlined />}
          className="bg-leather-600 hover:!bg-leather-500"
        >
          ذخیره
        </Button>,
      ]}
    >
      <Spin spinning={loading}>
        <Form form={form} layout="vertical">
          <Row gutter={[12, 0]}>
            <Col xs={24} md={12}>
              <Form.Item name="default_accounts_receivable_id" label="حساب دریافتنی پیش‌فرض (فروش)">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_accounts_payable_id" label="حساب پرداختنی پیش‌فرض (خرید)">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_sales_revenue_id" label="حساب درآمد فروش پیش‌فرض">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_sales_discount_id" label="حساب تخفیف فروش پیش‌فرض">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_payment_cash_id" label="صندوق پیش‌فرض">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_payment_bank_id" label="بانک پیش‌فرض">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_cogs_id" label="بهای تمام شده کالای فروش رفته">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_inventory_asset_id" label="حساب موجودی کالا پیش‌فرض">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_sales_tax_id" label="مالیات ارزش افزوده فروش">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_purchase_tax_id" label="اعتبار مالیاتی خرید">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_expense_account_id" label="حساب هزینه پیش‌فرض">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_expense_payable_id" label="حساب پرداختنی هزینه">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_employee_advance_id" label="حساب مساعده کارکنان">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_payroll_expense_id" label="حساب هزینه حقوق">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_payroll_payable_id" label="حساب حقوق پرداختنی">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_payroll_tax_id" label="حساب مالیات حقوق">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_employee_insurance_payable_id" label="حساب بیمه پرداختنی (سهم کارمند)">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_employer_insurance_expense_id" label="حساب هزینه بیمه سهم کارفرما">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_employer_insurance_payable_id" label="حساب بیمه پرداختنی سهم کارفرما">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_cheques_payable_id" label="حساب اسناد پرداختنی">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_cheques_receivable_id" label="حساب اسناد دریافتنی">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_barter_clearing_id" label="حساب واسط تهاتر">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_retained_earnings_id" label="حساب سود و زیان انباشته">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_profit_loss_summary_id" label="حساب خلاصه سود و زیان">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_closing_balance_id" label="حساب تراز اختتامیه">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="default_opening_balance_id" label="حساب تراز افتتاحیه">
                <Select showSearch optionFilterProp="label" allowClear options={accounts} placeholder="انتخاب کنید..." />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Spin>
    </Modal>
  );
};

const AutoPostingPolicyModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<OrgAccountingPostingPolicy>(DEFAULT_ACCOUNTING_POSTING_POLICY);

  const loadPolicy = useCallback(async () => {
    setLoading(true);
    try {
      const currentOrgId = await getResolvedCurrentOrgId();
      let query = supabase
        .from('integration_settings')
        .select('id, settings')
        .eq('connection_type', SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE)
        .limit(1);
      query = currentOrgId ? query.eq('org_id', currentOrgId) : query.is('org_id', null);
      const { data, error } = await query.maybeSingle();
      if (error && String(error.code) !== 'PGRST116') throw error;
      setPolicy(normalizeAccountingPostingPolicy(get(data?.settings || {}, 'modules.accounting.posting_policy')));
    } catch (err) {
      message.error(toFaErrorMessage(err, 'خطا در خواندن سیاست صدور خودکار سند'));
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    if (open) void loadPolicy();
  }, [loadPolicy, open]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const currentOrgId = await getResolvedCurrentOrgId();
      let fetchQuery = supabase
        .from('integration_settings')
        .select('id, settings')
        .eq('connection_type', SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE)
        .limit(1);
      fetchQuery = currentOrgId ? fetchQuery.eq('org_id', currentOrgId) : fetchQuery.is('org_id', null);
      const { data: currentSettingsData, error: fetchError } = await fetchQuery.maybeSingle();
      if (fetchError && String(fetchError.code) !== 'PGRST116') throw fetchError;

      const currentSettings = (currentSettingsData?.settings || { modules: {} }) as ModuleSettingsStore;
      const newSettingsPayload = {
        ...currentSettings,
        modules: {
          ...(currentSettings.modules || {}),
          accounting: {
            ...get(currentSettings, 'modules.accounting', {}),
            posting_policy: policy,
          },
        },
      };

      const { error: upsertError } = await supabase
        .from('integration_settings')
        .upsert({
          id: currentSettingsData?.id || undefined,
          org_id: currentOrgId,
          connection_type: SYSTEM_MODULE_SETTINGS_CONNECTION_TYPE,
          provider: 'core',
          is_active: true,
          settings: newSettingsPayload,
        }, { onConflict: 'connection_type, org_id' });
      if (upsertError) throw upsertError;

      invalidateOrgAccountingPostingPolicyCache(currentOrgId);
      message.success('سیاست صدور خودکار سند برای سازمان ذخیره شد.');
      onClose();
    } catch (err) {
      message.error(toFaErrorMessage(err, 'ذخیره تنظیمات صدور خودکار ناموفق بود.'));
    } finally {
      setSaving(false);
    }
  };

  const selectedModuleKeys = Object.entries(policy.enabled_modules)
    .filter(([, enabled]) => enabled)
    .map(([key]) => key);

  return (
    <Modal
      title="تنظیمات صدور خودکار سند حسابداری"
      open={open}
      onCancel={onClose}
      width={640}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>انصراف</Button>,
        <Button
          key="save"
          type="primary"
          loading={saving}
          onClick={handleSave}
          icon={<SaveOutlined />}
          className="bg-leather-600 hover:!bg-leather-500"
        >
          ذخیره تنظیمات
        </Button>,
      ]}
    >
      <Spin spinning={loading}>
        <div className="space-y-5">
          <div>
            <Text strong className="block mb-2">حالت صدور سند هنگام نهایی‌سازی اسناد عملیاتی</Text>
            <Radio.Group
              value={policy.mode}
              onChange={(e) => setPolicy((prev) => ({ ...prev, mode: e.target.value as AccountingPostingMode }))}
              className="flex flex-col gap-2"
            >
              <Radio value="manual">دستی (پیش‌فرض) — فقط با کلیک کاربر یا صدور گروهی سند ساخته شود</Radio>
              <Radio value="auto_draft">خودکار به‌صورت پیش‌نویس — سند موقت ساخته شود تا حسابدار بررسی و قطعی کند</Radio>
              <Radio value="auto_posted">خودکار و قطعی‌سازی — اسناد تراز و بی‌خطا خودکار قطعی شوند</Radio>
            </Radio.Group>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-3">
            <div>
              <div className="font-semibold text-gray-800 dark:text-gray-100">صدور هم‌زمان سند پرداخت‌ها و تسویه‌ها</div>
              <div className="text-xs text-gray-500">هنگام صدور خودکار سند فاکتور یا فیش، سند دریافت/پرداخت ثبت‌شده نیز ایجاد می‌شود.</div>
            </div>
            <Switch
              checked={policy.include_payments}
              disabled={policy.mode === 'manual'}
              onChange={(checked) => setPolicy((prev) => ({ ...prev, include_payments: checked }))}
            />
          </div>

          <div>
            <Text strong className="block mb-2">ماژول‌های مشمول صدور خودکار</Text>
            <Checkbox.Group
              className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              disabled={policy.mode === 'manual'}
              value={selectedModuleKeys}
              onChange={(values) => {
                const selectedSet = new Set(values.map(String));
                const nextModules: Record<string, boolean> = {};
                AUTO_POSTING_MODULE_OPTIONS.forEach((opt) => {
                  nextModules[opt.key] = selectedSet.has(opt.key);
                });
                setPolicy((prev) => ({ ...prev, enabled_modules: nextModules }));
              }}
              options={AUTO_POSTING_MODULE_OPTIONS.map((opt) => ({ label: opt.label, value: opt.key }))}
            />
          </div>
        </div>
      </Spin>
    </Modal>
  );
};

const AccountingSettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [canViewPage, setCanViewPage] = useState(true);
  const [moduleViewPerms, setModuleViewPerms] = useState<Record<string, boolean>>({});
  const [canViewCompanySettings, setCanViewCompanySettings] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAutoPostingOpen, setIsAutoPostingOpen] = useState(false);

  useEffect(() => {
    let active = true;

    const fetchPermissions = async () => {
      setLoading(true);
      try {
        const permissions = await fetchCurrentUserRolePermissions(supabase);
        const accountingPerms = permissions?.[ACCOUNTING_PERMISSION_KEY] || {};
        const settingsPerms = permissions?.[SETTINGS_PERMISSION_KEY] || {};
        const settingsFields = settingsPerms.fields || {};

        const canViewAccountingSettings =
          accountingPerms.view !== false && accountingPerms.fields?.settings_links !== false;
        const canViewDefaultAccounts = accountingPerms.fields?.default_accounts !== false;
        const canManageJournalEntries = permissions?.journal_entries?.edit !== false;

        const moduleIds = ['fiscal_years', 'accounting_event_rules', 'cost_centers'];
        const modulePermMap = moduleIds.reduce<Record<string, boolean>>((acc, id) => {
          acc[id] = permissions?.[id]?.view !== false;
          return acc;
        }, {});

        modulePermMap.default_accounts = canViewDefaultAccounts;
        modulePermMap.auto_posting = canManageJournalEntries;
        modulePermMap.batch_posting = canManageJournalEntries && accountingPerms.fields?.batch_posting !== false;
        modulePermMap.fiscal_closing = canManageJournalEntries && accountingPerms.fields?.fiscal_closing !== false;

        if (active) {
          setCanViewPage(canViewAccountingSettings);
          setModuleViewPerms(modulePermMap);
          setCanViewCompanySettings(settingsPerms.view !== false && settingsFields.company !== false);
        }
      } catch {
        if (active) {
          setCanViewPage(false);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchPermissions();
    return () => {
      active = false;
    };
  }, []);

  const settingsLinks = useMemo(
    () => [
      {
        key: 'default_accounts',
        title: 'حساب‌های پیش‌فرض',
        icon: <BookOutlined />,
        action: () => setIsModalOpen(true),
        visible: moduleViewPerms.default_accounts !== false,
      },
      {
        key: 'auto_posting',
        title: 'تنظیمات صدور خودکار سند',
        icon: <ThunderboltOutlined />,
        action: () => setIsAutoPostingOpen(true),
        visible: moduleViewPerms.auto_posting !== false,
      },
      {
        key: 'batch_posting',
        title: 'صدور سند گروهی',
        icon: <FileDoneOutlined />,
        action: () => navigate('/accounting/batch-posting'),
        visible: moduleViewPerms.batch_posting !== false,
      },
      {
        key: 'fiscal_closing',
        title: 'بستن سال مالی (اختتامیه و افتتاحیه)',
        icon: <AuditOutlined />,
        action: () => navigate('/accounting/fiscal-closing'),
        visible: moduleViewPerms.fiscal_closing !== false,
      },
      {
        key: 'fiscal_years',
        title: 'سال های مالی',
        icon: <CalendarOutlined />,
        action: () => navigate('/fiscal_years'),
        visible: moduleViewPerms.fiscal_years !== false,
      },
      {
        key: 'accounting_event_rules',
        title: 'قواعد صدور سند',
        icon: <SettingOutlined />,
        action: () => navigate('/accounting_event_rules'),
        visible: moduleViewPerms.accounting_event_rules !== false,
      },
      {
        key: 'cost_centers',
        title: 'مراکز هزینه',
        icon: <ApartmentOutlined />,
        action: () => navigate('/cost_centers'),
        visible: moduleViewPerms.cost_centers !== false,
      },
      {
        key: 'company_settings',
        title: 'واحد پولی و تنظیمات شرکت',
        icon: <DollarOutlined />,
        action: () => navigate('/settings?tab=company'),
        visible: canViewCompanySettings,
      },
    ],
    [moduleViewPerms, canViewCompanySettings, navigate]
  );

  const visibleSettingsLinks = settingsLinks.filter((item) => item.visible);

  if (loading) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  if (!canViewPage) {
    return (
      <div className="h-[70vh] flex items-center justify-center">
        <Empty description="دسترسی به تنظیمات حسابداری ندارید" />
      </div>
    );
  }

  return (
    <>
      <div className="p-4 md:p-8 max-w-[1600px] mx-auto animate-fadeIn">
        <div className="bg-white dark:bg-[#1a1a1a] rounded-[2rem] shadow-sm border border-gray-200 dark:border-gray-800 p-6 min-h-[70vh] transition-colors">
          <div className="mb-6">
            <Title level={3} className="!mb-1">تنظیمات حسابداری</Title>
            <Text className="text-gray-500">مدیریت حساب‌های پیش‌فرض، صدور خودکار سند، سال مالی، اختتامیه و افتتاحیه، قواعد سند و مراکز هزینه</Text>
          </div>

          {visibleSettingsLinks.length === 0 ? (
            <div className="h-[50vh] flex items-center justify-center">
              <Empty description="موردی برای نمایش در تنظیمات حسابداری ندارید" />
            </div>
          ) : (
            <Card>
              <Row gutter={[16, 16]}>
                {visibleSettingsLinks.map((item) => (
                  <Col xs={24} sm={12} lg={8} key={item.key}>
                    <Button block icon={item.icon} onClick={item.action} style={{ height: '42px' }}>
                      {item.title}
                    </Button>
                  </Col>
                ))}
              </Row>
            </Card>
          )}
        </div>
      </div>
      <DefaultAccountsModal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={() => {}}
      />
      <AutoPostingPolicyModal
        open={isAutoPostingOpen}
        onClose={() => setIsAutoPostingOpen(false)}
      />
    </>
  );
};

export default AccountingSettingsPage;
