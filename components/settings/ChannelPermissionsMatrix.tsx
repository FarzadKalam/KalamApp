import React, { useEffect, useMemo, useRef, useState } from 'react';
import Badge from 'antd/es/badge';
import Button from 'antd/es/button';
import Input from 'antd/es/input';
import Radio from 'antd/es/radio';
import Select from 'antd/es/select';
import Switch from 'antd/es/switch';
import Tag from 'antd/es/tag';
import CaretDownOutlined from '@ant-design/icons/CaretDownOutlined';
import DeleteOutlined from '@ant-design/icons/DeleteOutlined';
import FilterOutlined from '@ant-design/icons/FilterOutlined';
import InstagramOutlined from '@ant-design/icons/InstagramOutlined';
import MailOutlined from '@ant-design/icons/MailOutlined';
import MessageOutlined from '@ant-design/icons/MessageOutlined';
import PhoneOutlined from '@ant-design/icons/PhoneOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import RobotOutlined from '@ant-design/icons/RobotOutlined';
import TeamOutlined from '@ant-design/icons/TeamOutlined';
import UserOutlined from '@ant-design/icons/UserOutlined';
import WhatsAppOutlined from '@ant-design/icons/WhatsAppOutlined';
import WorkflowConditionsGroup from '../workflows/WorkflowConditionsGroup';
import { getDefaultWorkflowOperator, getWorkflowOperatorOptions } from '../../utils/filterUtils';
import { loadWorkflowConditionEditorOptions } from '../../utils/workflowConditionOptions';
import {
  DEFAULT_CHANNEL_ALLOWED_ENTITIES,
  MESSAGING_CHANNEL_META,
  countChannelConditions,
  countChannelRules,
  createEmptyChannelAccessRule,
  getChannelConditionFields,
  hasEntityRestriction,
  resolveAllChannelPermissions,
  stripDisabledEntityConditions,
  type ChannelAccessPolicy,
  type ChannelAccessRule,
  type ChannelAllowedEntities,
  type ChannelCounterpartyEntityKey,
  type MessagingChannelKey,
} from '../../utils/channelPermissions';
import type { PermissionMap, RecordScope } from '../../utils/permissions';

type ChannelPermissionsMatrixProps = {
  permissions: PermissionMap;
  disabled?: boolean;
  onChangePolicy: (channel: MessagingChannelKey, next: ChannelAccessPolicy, allPolicies: Record<MessagingChannelKey, ChannelAccessPolicy>) => void;
};

type CachedConditionOptions = {
  dynamicOptions: Record<string, Array<{ label: string; value: string }>>;
  relationOptions: Record<string, Array<{ label: string; value: string }>>;
};

const SCOPE_LABELS: Record<RecordScope, string> = {
  all: 'همه',
  own: 'مخاطبان خودم',
  team: 'نقش من',
  subtree: 'زیرمجموعه',
};

const DIRECTION_OPTIONS = [
  { value: 'all', label: 'دریافتی و ارسالی' },
  { value: 'inbound', label: 'فقط دریافتی / ورودی' },
  { value: 'outbound', label: 'فقط ارسالی / خروجی' },
];

const SCOPE_OPTIONS = [
  { value: 'all', label: 'همهٔ مخاطبان' },
  { value: 'own', label: 'مخاطبان خود کاربر' },
  { value: 'team', label: 'مخاطبان هم‌نقش' },
  { value: 'subtree', label: 'زیرمجموعهٔ چارت' },
];

const ENTITY_TOGGLE_ITEMS: ReadonlyArray<{ key: ChannelCounterpartyEntityKey; label: string }> = [
  { key: 'customers', label: 'مشتریان' },
  { key: 'suppliers', label: 'تأمین‌کنندگان' },
  { key: 'employees', label: 'کارکنان' },
];

const CHANNEL_ICONS: Record<MessagingChannelKey, React.ReactNode> = {
  sms: <MessageOutlined />,
  voip: <PhoneOutlined />,
  whatsapp: <WhatsAppOutlined />,
  instagram: <InstagramOutlined />,
  bot_group: <TeamOutlined />,
  bot_direct: <RobotOutlined />,
  email: <MailOutlined />,
  internal_groups: <UserOutlined />,
};

const TRIGGER_ONLY_OPERATORS = new Set(['changed', 'changed_from', 'changed_to']);

const ChannelPermissionsMatrix: React.FC<ChannelPermissionsMatrixProps> = ({
  permissions,
  disabled = false,
  onChangePolicy,
}) => {
  const [expandedKey, setExpandedKey] = useState<MessagingChannelKey | null>('sms');
  const [optionsByChannel, setOptionsByChannel] = useState<Partial<Record<MessagingChannelKey, CachedConditionOptions>>>({});
  const loadingChannelsRef = useRef<Set<MessagingChannelKey>>(new Set());
  const allPolicies = useMemo(() => resolveAllChannelPermissions(permissions), [permissions]);

  useEffect(() => {
    if (!expandedKey || expandedKey === 'internal_groups') return;
    if (optionsByChannel[expandedKey] || loadingChannelsRef.current.has(expandedKey)) return;
    loadingChannelsRef.current.add(expandedKey);
    const fields = getChannelConditionFields(expandedKey, DEFAULT_CHANNEL_ALLOWED_ENTITIES);
    let alive = true;
    void loadWorkflowConditionEditorOptions('customers', fields)
      .then((loaded) => {
        if (!alive) return;
        setOptionsByChannel((prev) => ({
          ...prev,
          [expandedKey]: {
            dynamicOptions: loaded.dynamicOptions || {},
            relationOptions: loaded.relationOptions || {},
          },
        }));
      })
      .catch(() => {
        if (!alive) return;
        setOptionsByChannel((prev) => ({
          ...prev,
          [expandedKey]: { dynamicOptions: {}, relationOptions: {} },
        }));
      })
      .finally(() => {
        loadingChannelsRef.current.delete(expandedKey);
      });
    return () => {
      alive = false;
    };
  }, [expandedKey, optionsByChannel]);

  const updatePolicy = (channel: MessagingChannelKey, patch: Partial<ChannelAccessPolicy>) => {
    const current = allPolicies[channel];
    const next: ChannelAccessPolicy = { ...current, ...patch };
    onChangePolicy(channel, next, { ...allPolicies, [channel]: next });
  };

  const togglePolicyEntity = (channel: MessagingChannelKey, entityKey: ChannelCounterpartyEntityKey, checked: boolean) => {
    const current = allPolicies[channel];
    const nextEntities: ChannelAllowedEntities = {
      ...(current.allowed_entities || DEFAULT_CHANNEL_ALLOWED_ENTITIES),
      [entityKey]: checked,
    };
    const nextConditions = stripDisabledEntityConditions(current.view_conditions, nextEntities);
    updatePolicy(channel, {
      allowed_entities: nextEntities,
      view_conditions: nextConditions,
    });
  };

  const addRule = (channel: MessagingChannelKey) => {
    const current = allPolicies[channel];
    const rules = current.rules || [];
    const nextRule = createEmptyChannelAccessRule(rules.length + 1, {
      notify: current.notify,
      app_notify: current.app_notify,
      allowed_entities: current.allowed_entities,
    });
    updatePolicy(channel, { rules: [...rules, nextRule] });
  };

  const updateRule = (channel: MessagingChannelKey, ruleId: string, patch: Partial<ChannelAccessRule>) => {
    const current = allPolicies[channel];
    const rules = (current.rules || []).map((rule) => (rule.id === ruleId ? { ...rule, ...patch } : rule));
    updatePolicy(channel, { rules });
  };

  const toggleRuleEntity = (
    channel: MessagingChannelKey,
    ruleId: string,
    entityKey: ChannelCounterpartyEntityKey,
    checked: boolean,
  ) => {
    const current = allPolicies[channel];
    const rules = (current.rules || []).map((rule) => {
      if (rule.id !== ruleId) return rule;
      const nextEntities: ChannelAllowedEntities = {
        ...(rule.allowed_entities || DEFAULT_CHANNEL_ALLOWED_ENTITIES),
        [entityKey]: checked,
      };
      return {
        ...rule,
        allowed_entities: nextEntities,
        view_conditions: stripDisabledEntityConditions(rule.view_conditions, nextEntities),
      };
    });
    updatePolicy(channel, { rules });
  };

  const removeRule = (channel: MessagingChannelKey, ruleId: string) => {
    const current = allPolicies[channel];
    const rules = (current.rules || []).filter((rule) => rule.id !== ruleId);
    updatePolicy(channel, { rules });
  };

  const getConditionOperators = (field: any) =>
    getWorkflowOperatorOptions(field).filter((opt) => !TRIGGER_ONLY_OPERATORS.has(String(opt.value || '')));

  return (
    <div className="space-y-2.5" dir="rtl">
      {MESSAGING_CHANNEL_META.map((meta) => {
        const policy = allPolicies[meta.key];
        const rules = policy.rules || [];
        const hasMultiRules = rules.length > 0;
        const isOpen = expandedKey === meta.key;
        const condCount = countChannelConditions(policy);
        const ruleCount = countChannelRules(policy);
        const policyEntities = policy.allowed_entities || DEFAULT_CHANNEL_ALLOWED_ENTITIES;
        const condFields = getChannelConditionFields(meta.key, policyEntities);
        const cachedOptions = optionsByChannel[meta.key] || { dynamicOptions: {}, relationOptions: {} };
        const condAll = policy.view_conditions?.conditions_all || [];
        const condAny = policy.view_conditions?.conditions_any || [];
        const controlsDisabled = disabled || !policy.enabled;
        const isUnrestricted = policy.scope === 'all' && !hasMultiRules && condCount === 0 && !hasEntityRestriction(policyEntities);
        const inboundLabel = isUnrestricted ? `مشاهدهٔ همهٔ ${meta.inboundLabel}` : `${meta.inboundLabel} (مطابق محدوده / شرط‌ها)`;
        const outboundLabel = isUnrestricted ? `مشاهدهٔ همهٔ ${meta.outboundLabel}` : `${meta.outboundLabel} (مطابق محدوده / شرط‌ها)`;
        const effectiveScopeLabels: Record<RecordScope, string> = meta.scopeLabels || SCOPE_LABELS;
        const channelDirectionOptions = meta.key === 'voip'
          ? [
            { value: 'all', label: 'ورودی و خروجی' },
            { value: 'inbound', label: 'فقط تماس‌های ورودی' },
            { value: 'outbound', label: 'فقط تماس‌های خروجی' },
          ]
          : DIRECTION_OPTIONS;
        const channelScopeOptions = (Object.keys(effectiveScopeLabels) as RecordScope[]).map((key) => ({
          value: key,
          label: effectiveScopeLabels[key],
        }));
        const supportsRules = meta.supportsRules !== false;

        return (
          <div
            key={meta.key}
            className="overflow-hidden rounded-xl border border-gray-200 bg-white/70 transition-colors dark:border-gray-700 dark:bg-gray-900/40"
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <button
                type="button"
                onClick={() => setExpandedKey((cur) => (cur === meta.key ? null : meta.key))}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-right"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[rgba(var(--brand-50-rgb),0.9)] text-[rgb(var(--brand-600-rgb))] dark:bg-white/10 dark:text-[rgb(var(--brand-300-rgb))]">
                  {CHANNEL_ICONS[meta.key]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{meta.label}</span>
                    {policy.enabled ? (
                      <>
                        {meta.supportsDirection && policy.view_inbound && <Tag color="processing" className="m-0 text-[11px]">{meta.inboundLabel}</Tag>}
                        {meta.supportsDirection && policy.view_outbound && <Tag color="default" className="m-0 text-[11px]">{meta.outboundLabel}</Tag>}
                        {policy.notify && <Tag color="success" className="m-0 text-[11px]">اعلان</Tag>}
                        {policy.app_notify && <Tag color="cyan" className="m-0 text-[11px]">اپ</Tag>}
                        {ruleCount > 0 ? (
                          <Badge count={`${ruleCount} حالت`} color="rgb(var(--brand-600-rgb))" />
                        ) : (
                          policy.scope !== 'all' && <Tag color="warning" className="m-0 text-[11px]">{effectiveScopeLabels[policy.scope]}</Tag>
                        )}
                        {condCount > 0 && (
                          <Badge count={`${condCount} شرط`} color="rgb(var(--brand-500-rgb))" />
                        )}
                      </>
                    ) : (
                      <Tag className="m-0 text-[11px]">غیرفعال</Tag>
                    )}
                  </div>
                  <div className="truncate text-xs text-gray-500 dark:text-gray-400">{meta.description}</div>
                </div>
                <CaretDownOutlined className={`text-xs text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              <div onClick={(event) => event.stopPropagation()} className="shrink-0">
                <Switch
                  size="small"
                  checked={policy.enabled}
                  disabled={disabled}
                  checkedChildren="فعال"
                  unCheckedChildren="بسته"
                  onChange={(checked) => updatePolicy(meta.key, { enabled: checked })}
                />
              </div>
            </div>

            {/* Expandable Body */}
            {isOpen && (
              <div className="space-y-4 border-t border-gray-200 px-3 py-3 dark:border-gray-700">
                {/* Master Action Switches */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {meta.supportsDirection && (
                    <>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                        <span>{inboundLabel}</span>
                        <Switch
                          size="small"
                          checked={policy.view_inbound}
                          disabled={controlsDisabled}
                          onChange={(checked) => updatePolicy(meta.key, { view_inbound: checked })}
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                        <span>{outboundLabel}</span>
                        <Switch
                          size="small"
                          checked={policy.view_outbound}
                          disabled={controlsDisabled}
                          onChange={(checked) => updatePolicy(meta.key, { view_outbound: checked })}
                        />
                      </label>
                    </>
                  )}
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                    <span>{meta.sendLabel}</span>
                    <Switch
                      size="small"
                      checked={policy.send}
                      disabled={controlsDisabled}
                      onChange={(checked) => updatePolicy(meta.key, { send: checked })}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                    <span>اعلان پاپ‌آپ / زنگوله</span>
                    <Switch
                      size="small"
                      checked={policy.notify}
                      disabled={controlsDisabled}
                      onChange={(checked) => updatePolicy(meta.key, { notify: checked })}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                    <span>اعلان اپلیکیشن (گوشی)</span>
                    <Switch
                      size="small"
                      checked={policy.app_notify}
                      disabled={controlsDisabled}
                      onChange={(checked) => updatePolicy(meta.key, { app_notify: checked })}
                    />
                  </label>
                  {meta.supportsManage && (
                    <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                      <span>{meta.manageLabel || 'مدیریت (حذف / مسدودسازی / گروه)'}</span>
                      <Switch
                        size="small"
                        checked={policy.manage}
                        disabled={controlsDisabled}
                        onChange={(checked) => updatePolicy(meta.key, { manage: checked })}
                      />
                    </label>
                  )}
                  {!hasMultiRules && meta.supportsUnmatched && (
                    <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700">
                      <span>{meta.unmatchedLabel || 'نمایش موارد تطبیق‌نیافته (ناشناس)'}</span>
                      <Switch
                        size="small"
                        checked={policy.include_unmatched}
                        disabled={controlsDisabled}
                        onChange={(checked) => updatePolicy(meta.key, { include_unmatched: checked })}
                      />
                    </label>
                  )}
                </div>

                {/* Precedence Explanation */}
                <div className="rounded-lg border border-gray-200/70 bg-gray-50/80 px-2.5 py-1.5 text-[11px] leading-5 text-gray-600 dark:border-gray-700/80 dark:bg-white/5 dark:text-gray-300">
                  اولویت اعمال: سوییچ‌های بالای کانال سقف مجوز هستند (خاموش = مسدود کامل). بدون شرط یا محدوده، روشن‌بودن آن‌ها به معنی مشاهدهٔ همه است؛ با افزودن شرط یا حالت، دسترسی فقط به موارد منطبق محدود می‌شود.
                </div>

                {/* Multi-Rule Header */}
                {supportsRules && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200/70 pt-3 dark:border-gray-700">
                  <div>
                    <div className="text-xs font-bold text-gray-700 dark:text-gray-200">
                      حالت‌های دسترسی (چندحالتی)
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-gray-400">
                      {hasMultiRules
                        ? 'اگر حداقل یکی از حالت‌های زیر برقرار باشد، پیام/تماس نمایش داده می‌شود.'
                        : 'می‌توانید یک قانون ساده تنظیم کنید یا چند حالت مستقل (مثلاً داخلی خودم، نقش خودم، VIP) بسازید.'}
                    </div>
                  </div>
                  <Button
                    type="dashed"
                    size="small"
                    icon={<PlusOutlined />}
                    disabled={controlsDisabled}
                    onClick={() => addRule(meta.key)}
                  >
                    افزودن حالت جدید
                  </Button>
                </div>}

                {supportsRules && hasMultiRules ? (
                  <div className="space-y-3">
                    {rules.map((rule, index) => {
                      const ruleEntities = rule.allowed_entities || DEFAULT_CHANNEL_ALLOWED_ENTITIES;
                      const ruleCondFields = getChannelConditionFields(meta.key, ruleEntities);
                      const ruleAll = rule.view_conditions?.conditions_all || [];
                      const ruleAny = rule.view_conditions?.conditions_any || [];
                      return (
                        <div
                          key={rule.id}
                          className="space-y-3 rounded-xl border border-[rgba(var(--brand-300-rgb),0.55)] bg-[rgba(var(--brand-50-rgb),0.25)] p-3 dark:border-[rgba(var(--brand-300-rgb),0.25)] dark:bg-white/5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Tag color="processing" className="m-0 shrink-0 text-[11px]">حالت {index + 1}</Tag>
                            <Input
                              size="small"
                              value={rule.label}
                              disabled={controlsDisabled}
                              placeholder="عنوان حالت (مثلاً پیام‌های دریافتی مشتریان VIP)"
                              onChange={(event) => updateRule(meta.key, rule.id, { label: event.target.value })}
                              className="min-w-[160px] flex-1"
                            />
                            <Button
                              type="text"
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              disabled={controlsDisabled}
                              aria-label="حذف حالت"
                              onClick={() => removeRule(meta.key, rule.id)}
                            />
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                            {meta.supportsDirection && (
                              <Select
                                size="small"
                                value={rule.direction}
                                disabled={controlsDisabled}
                                options={channelDirectionOptions}
                                onChange={(val) => updateRule(meta.key, rule.id, { direction: val })}
                              />
                            )}
                            {meta.key !== 'internal_groups' && (
                              <Select
                                size="small"
                                value={rule.scope}
                                disabled={controlsDisabled}
                                options={channelScopeOptions}
                                onChange={(val) => updateRule(meta.key, rule.id, { scope: val })}
                              />
                            )}
                            <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 bg-white/70 px-2 py-1 text-[11px] dark:border-gray-700 dark:bg-gray-900/50">
                              <span>پاپ‌آپ / زنگوله</span>
                              <Switch
                                size="small"
                                checked={rule.notify}
                                disabled={controlsDisabled}
                                onChange={(checked) => updateRule(meta.key, rule.id, { notify: checked })}
                              />
                            </label>
                            <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 bg-white/70 px-2 py-1 text-[11px] dark:border-gray-700 dark:bg-gray-900/50">
                              <span>اعلان اپلیکیشن</span>
                              <Switch
                                size="small"
                                checked={rule.app_notify}
                                disabled={controlsDisabled}
                                onChange={(checked) => updateRule(meta.key, rule.id, { app_notify: checked })}
                              />
                            </label>
                            {meta.supportsUnmatched && (
                              <label className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 bg-white/70 px-2 py-1 text-[11px] dark:border-gray-700 dark:bg-gray-900/50">
                                <span>موارد ناشناس</span>
                                <Switch
                                  size="small"
                                  checked={rule.include_unmatched}
                                  disabled={controlsDisabled}
                                  onChange={(checked) => updateRule(meta.key, rule.id, { include_unmatched: checked })}
                                />
                              </label>
                            )}
                          </div>

                          {meta.key !== 'internal_groups' && (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-medium text-gray-600 dark:text-gray-300">مخاطبان مجاز در این حالت</div>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                {ENTITY_TOGGLE_ITEMS.map((item) => (
                                  <label
                                    key={item.key}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 bg-white/70 px-2.5 py-1 text-[11px] dark:border-gray-700 dark:bg-gray-900/50"
                                  >
                                    <span>{item.label}</span>
                                    <Switch
                                      size="small"
                                      checked={ruleEntities[item.key] !== false}
                                      disabled={controlsDisabled}
                                      onChange={(checked) => toggleRuleEntity(meta.key, rule.id, item.key, checked)}
                                    />
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="space-y-2.5 rounded-lg border border-dashed border-[rgba(var(--brand-300-rgb),0.45)] bg-white/60 p-2.5 dark:bg-gray-900/40">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[rgb(var(--brand-700-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
                              <FilterOutlined />
                              <span>شرط‌های این حالت</span>
                            </div>
                            <div>
                              <div className="mb-1 text-[11px] text-gray-500 dark:text-gray-400">حتماً همهٔ این شرط‌ها برقرار باشند</div>
                              <WorkflowConditionsGroup
                                value={ruleAll as any}
                                onChange={(next) => updateRule(meta.key, rule.id, { view_conditions: { ...rule.view_conditions, conditions_all: next as any } })}
                                fields={ruleCondFields}
                                dynamicOptions={cachedOptions.dynamicOptions}
                                relationOptions={cachedOptions.relationOptions}
                                getOperatorOptions={getConditionOperators}
                                getDefaultOperator={getDefaultWorkflowOperator}
                                overlayZIndexBase={2000}
                                disabled={controlsDisabled}
                              />
                            </div>
                            <div>
                              <div className="mb-1 text-[11px] text-gray-500 dark:text-gray-400">کافی است یکی از این شرط‌ها برقرار باشد</div>
                              <WorkflowConditionsGroup
                                value={ruleAny as any}
                                onChange={(next) => updateRule(meta.key, rule.id, { view_conditions: { ...rule.view_conditions, conditions_any: next as any } })}
                                fields={ruleCondFields}
                                dynamicOptions={cachedOptions.dynamicOptions}
                                relationOptions={cachedOptions.relationOptions}
                                getOperatorOptions={getConditionOperators}
                                getDefaultOperator={getDefaultWorkflowOperator}
                                overlayZIndexBase={2000}
                                disabled={controlsDisabled}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : supportsRules ? (
                  <>
                    {/* Simple Single-Rule Mode */}
                    {meta.key !== 'internal_groups' && (
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">مخاطبان مجاز</div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {ENTITY_TOGGLE_ITEMS.map((item) => (
                              <label
                                key={item.key}
                                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200/80 px-2.5 py-1.5 text-xs dark:border-gray-700"
                              >
                                <span>{item.label}</span>
                                <Switch
                                  size="small"
                                  checked={policyEntities[item.key] !== false}
                                  disabled={controlsDisabled}
                                  onChange={(checked) => togglePolicyEntity(meta.key, item.key, checked)}
                                />
                              </label>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                            {meta.scopeSectionLabel || 'محدودهٔ مخاطبان مرتبط (مشتری / سرنخ / تأمین‌کننده)'}
                          </div>
                          <Radio.Group
                            value={policy.scope}
                            disabled={controlsDisabled}
                            onChange={(event) => updatePolicy(meta.key, { scope: event.target.value })}
                            className="flex flex-wrap gap-3 text-xs"
                          >
                            <Radio value="all">{effectiveScopeLabels.all}</Radio>
                            <Radio value="own">{effectiveScopeLabels.own}</Radio>
                            <Radio value="team">{effectiveScopeLabels.team}</Radio>
                            <Radio value="subtree">{effectiveScopeLabels.subtree}</Radio>
                          </Radio.Group>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2 rounded-xl border border-dashed border-[rgba(var(--brand-300-rgb),0.6)] bg-[rgba(var(--brand-50-rgb),0.3)] p-3 dark:border-[rgba(var(--brand-300-rgb),0.2)] dark:bg-white/5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[rgb(var(--brand-700-rgb))] dark:text-[rgb(var(--brand-300-rgb))]">
                        <FilterOutlined />
                        <span>شرط‌های پیشرفته (فیلدهای مشتری، تأمین‌کننده، کارمند و ویژگی‌های کانال)</span>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <div className="mb-1.5 text-xs text-gray-500 dark:text-gray-400">حتماً همهٔ این شرط‌ها برقرار باشند</div>
                          <WorkflowConditionsGroup
                            value={condAll as any}
                            onChange={(next) => updatePolicy(meta.key, { view_conditions: { ...policy.view_conditions, conditions_all: next as any } })}
                            fields={condFields}
                            dynamicOptions={cachedOptions.dynamicOptions}
                            relationOptions={cachedOptions.relationOptions}
                            getOperatorOptions={getConditionOperators}
                            getDefaultOperator={getDefaultWorkflowOperator}
                            overlayZIndexBase={2000}
                            disabled={controlsDisabled}
                          />
                        </div>
                        <div>
                          <div className="mb-1.5 text-xs text-gray-500 dark:text-gray-400">کافی است یکی از این شرط‌ها برقرار باشد</div>
                          <WorkflowConditionsGroup
                            value={condAny as any}
                            onChange={(next) => updatePolicy(meta.key, { view_conditions: { ...policy.view_conditions, conditions_any: next as any } })}
                            fields={condFields}
                            dynamicOptions={cachedOptions.dynamicOptions}
                            relationOptions={cachedOptions.relationOptions}
                            getOperatorOptions={getConditionOperators}
                            getDefaultOperator={getDefaultWorkflowOperator}
                            overlayZIndexBase={2000}
                            disabled={controlsDisabled}
                          />
                        </div>
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default ChannelPermissionsMatrix;
