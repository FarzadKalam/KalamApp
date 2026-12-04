import { AI_PROVIDERS, ALTERNATE_AI_CAPABILITIES, getAiModelRoute, getAiModelDisplayLabel, isSelectableAiCatalogModel, isModelInAiRouting, toAiCatalogModelId, type AiProviderId, type AiRoutingProvider } from '../../supabase/functions/_shared/ai-provider-catalog';
import { DEFAULT_TARS_TOPUP_FEE_PERCENT } from '../../supabase/functions/_shared/ai-tars';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AiReasoningSelect from '../../components/ai/AiReasoningSelect';
import { REASONING_LEVEL_LABELS } from '../../supabase/functions/_shared/ai-reasoning';
import {
  Alert,
  App,
  Button,
  Collapse,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Tabs,
  Tooltip,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  CloudSyncOutlined,
  DeleteOutlined,
  EditOutlined,
  GiftOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SaveOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { getAiAgentLabel } from '../../supabase/functions/_shared/ai-agents';
import { AI_AGENT_CATALOG } from '../../utils/aiAgentCatalog';
import { supabase } from '../../supabaseClient';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import AiSparkleIcon from '../../components/ai/AiSparkleIcon';
import AiUsageHistoryTable from '../../components/ai/AiUsageHistoryTable';

const { Text } = Typography;
const PROVIDER_OPTIONS = (Object.keys(AI_PROVIDERS) as AiProviderId[]).map(value => ({ value, label: AI_PROVIDERS[value].label }));
const ROUTING_OPTIONS = [{ value: 'combined' as const, label: 'مدل‌های فعال همهٔ سرویس‌دهنده‌ها' }, { value: 'legacy' as const, label: 'ترکیب ارائه‌دهندگان قبلی' }, ...PROVIDER_OPTIONS];

const ALL_CAPABILITIES = [
  { key: 'dashboard_chat', label: getAiAgentLabel('dashboard_chat') },
  { key: 'record_chat', label: getAiAgentLabel('record_chat') },
  { key: 'customer_reply_suggestion', label: getAiAgentLabel('customer_reply_suggestion') },
  { key: 'document_analysis', label: getAiAgentLabel('document_analysis') },
  { key: 'workflow_ai_prompt', label: getAiAgentLabel('workflow_ai_prompt') },
  { key: 'deep_reasoning', label: getAiAgentLabel('deep_reasoning') },
  { key: 'auto_decision', label: getAiAgentLabel('auto_decision') },
  { key: 'legal_assistant', label: getAiAgentLabel('legal_assistant') },
  { key: 'voip_auto_reply', label: getAiAgentLabel('voip_auto_reply') },
  { key: 'web_search', label: getAiAgentLabel('web_search') },
  { key: 'voice_input', label: getAiAgentLabel('voice_input') },
  { key: 'voice_output', label: getAiAgentLabel('voice_output') },
  { key: 'image_generation', label: getAiAgentLabel('image_generation') },
  { key: 'image_edit', label: getAiAgentLabel('image_edit') },
  { key: 'video_generation', label: getAiAgentLabel('video_generation') },
  { key: 'embedding', label: getAiAgentLabel('embedding') },
  { key: 'document_generation', label: getAiAgentLabel('document_generation') },
  { key: 'customer_auto_reply', label: getAiAgentLabel('customer_auto_reply') },
  { key: 'agent_fast', label: 'مدل سریع ایجنت‌ها (رله)' },
  { key: 'context_compression', label: 'فشرده‌سازی زمینه گفتگو' },
];

const MODEL_TABS = [
  { key: 'all', label: 'همه مدل‌ها' },
  { key: 'text', label: 'مدل‌های متنی' },
  { key: 'reasoning', label: 'مدل‌های استدلالی' },
  { key: 'image', label: 'تصویرساز' },
  { key: 'audio', label: 'تولید و دریافت صدا' },
  { key: 'video', label: 'ویدیوساز' },
  { key: 'embedding', label: 'بردارساز' },
];

const PRIMARY_MODEL_DEFAULT_KEY = '__primary_model';
const CENTRAL_AGENT_DEFAULT_SLOTS = [
  { key: PRIMARY_MODEL_DEFAULT_KEY, label: 'مدل اصلی پیش‌فرض سازمان‌ها', hint: 'برای گفتگوهای عمومی و تحلیل‌هایی که مدل اختصاصی ندارند' },
  { key: 'agent_fast', label: 'مدل سریع رله و پایش', hint: 'برای روتر/رله داخلی، تصمیم‌های سریع و بررسی‌های دوره‌ای کم‌هزینه' },
  { key: 'context_compression', label: 'فشرده‌سازی زمینه گفتگو', hint: 'برای خلاصه‌سازی تاریخچه گفتگوهای طولانی و کاهش مصرف توکن' },
  ...AI_AGENT_CATALOG.map((agent) => ({
    key: `agent:${agent.key}`,
    label: agent.titleFa,
    hint: agent.subtitleFa,
  })),
];
const DEFAULT_CAPABILITY_OPTIONS = [
  { key: PRIMARY_MODEL_DEFAULT_KEY, label: 'مدل اصلی سازمان' },
  ...AI_AGENT_CATALOG.map((agent) => ({
    key: `agent:${agent.key}`,
    label: `ایجنت: ${agent.titleFa}`,
  })),
  ...ALL_CAPABILITIES,
];

const formatIrt = (value: unknown) =>
  `${Math.round(Number(value || 0)).toLocaleString('fa-IR', { maximumFractionDigits: 0 })} تومان`;

const formatUsd = (value: unknown) =>
  `$${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 6 })}`;

const callAi = async (body: Record<string, any>) => {
  const { data, error } = await supabase.functions.invoke('ai-assistant', { body });
  if (error) {
    const payload = await error.context?.clone?.().json().catch(() => null);
    throw payload?.message ? new Error(String(payload.message)) : error;
  }
  if (!(data as any)?.success) throw new Error(String((data as any)?.message || 'درخواست ناموفق بود.'));
  return data as any;
};

type AiModel = {
  id: string;
  provider: string;
  display_name_fa: string;
  capability_tags: string[];
  input_usd_per_1m: number;
  output_usd_per_1m: number;
  specific_cost_usd: number | null;
  specific_cost_unit: string | null;
  margin_percent: number;
  exchange_rate_irt: number;
  is_active: boolean;
  is_coming_soon: boolean;
  metadata: Record<string, any>;
};

type ModelFormValues = AiModel;

type ProviderModel = {
  id: string;
  upstream_id?: string;
  max_output_tokens?: number | null;
  label: string;
  suggested_capability_tags?: string[];
  provider_capability_hints?: string[];
  context_window?: number | null;
  input_usd_per_1m?: number | null;
  output_usd_per_1m?: number | null;
  raw?: Record<string, any>;
  metadata?: Record<string, any>;
  reasoning_config?: Record<string, any>;
};

type ProviderKeyRecord = {
  id: string;
  provider: string;
  label?: string | null;
  key_masked: string;
  is_active: boolean;
  created_by?: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at?: string | null;
  activated_at?: string | null;
  last_tested_at?: string | null;
  last_test_status?: string | null;
  last_test_message?: string | null;
};

const modelTabKey = (model: Pick<ProviderModel, 'id' | 'suggested_capability_tags'>) => {
  const id = String(model.id || '').toLowerCase();
  const tags = model.suggested_capability_tags || [];
  if (tags.includes('image_generation') || /(image|imagen|flux|banana)/.test(id)) return 'image';
  if (tags.includes('video_generation') || /(video|sora|veo|kling|runway)/.test(id)) return 'video';
  if (tags.includes('voice_input') || tags.includes('voice_output') || /(tts|speech|eleven|transcrib|whisper)/.test(id)) return 'audio';
  if (tags.includes('embedding') || /embed/.test(id)) return 'embedding';
  if (tags.includes('deep_reasoning') || tags.includes('auto_decision') || /(reason|o1|o3|r1|thinking)/.test(id)) return 'reasoning';
  return 'text';
};

const SaasAdminAiSettings: React.FC = () => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [provider, setProvider] = useState<AiProviderId>('avalai');
  const providerLabel = AI_PROVIDERS[provider].label;
  const [routingDraft, setRoutingDraft] = useState<AiRoutingProvider>();
  const [routingSaving, setRoutingSaving] = useState(false);
  const activeRouting: AiRoutingProvider | undefined = overview?.routingProvider;
  const nextRouting = routingDraft ?? activeRouting;
  const [keyRefresh, setKeyRefresh] = useState(0);
  const [providerStatus, setProviderStatus] = useState<{ provider: AiProviderId; keys: ProviderKeyRecord[]; source: string; ready: boolean }>();
  const [keysLoading, setKeysLoading] = useState(true);
  const [testModel, setTestModel] = useState('');
  const [editProvider, setEditProvider] = useState<AiProviderId>('avalai');
  const [providerModelsOpen, setProviderModelsOpen] = useState(false);
  const [providerModels, setProviderModels] = useState<ProviderModel[]>([]);
  const [providerModelsWarning, setProviderModelsWarning] = useState('');
  const [providerModelTab, setProviderModelTab] = useState('all');
  const [providerModelSearch, setProviderModelSearch] = useState('');
  const [catalogCapabilityFilter, setCatalogCapabilityFilter] = useState<string | undefined>();
  const [catalogProviderFilter, setCatalogProviderFilter] = useState<AiProviderId>();
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [editModel, setEditModel] = useState<AiModel | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [selectedOrgIds, setSelectedOrgIds] = useState<React.Key[]>([]);
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftAmount, setGiftAmount] = useState<number | null>(250000);
  const [giftReason, setGiftReason] = useState('اعتبار هدیه هوش مصنوعی');
  const [giftSaving, setGiftSaving] = useState(false);
  const [centralDefaultsDraft, setCentralDefaultsDraft] = useState<Record<string, string | null>>({});
  const [centralReasoningDraft,setCentralReasoningDraft]=useState<Record<string,string | null>>({});
  const [centralDefaultsSaving, setCentralDefaultsSaving] = useState(false);
  const [centralDefaultsRecommending, setCentralDefaultsRecommending] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [newApiKey, setNewApiKey] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyActivate, setNewKeyActivate] = useState(false);
  const [keySaving, setKeySaving] = useState(false);
  const [keyActionId, setKeyActionId] = useState<string | null>(null);
  const [form] = Form.useForm<ModelFormValues>();
  const defaultCapabilityTags = Form.useWatch(['metadata', 'default_capability_tags'], form) || [];
  const isDefaultModel = Form.useWatch(['metadata', 'is_default_model'], form) === true;
  const overrideExchangeRate = Form.useWatch(['metadata', 'override_exchange_rate'], form) === true;

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await callAi({ action: 'saas_ai', sub: 'overview' });
      setOverview(data);
      const nextDefaults: Record<string, string | null> = {};
      if (data?.centralDefaults && typeof data.centralDefaults === 'object') {
        for (const [k, v] of Object.entries(data.centralDefaults)) {
          nextDefaults[String(k)] = v ? String(v) : null;
        }
      }
      setCentralDefaultsDraft(nextDefaults);
      setCentralReasoningDraft(data?.centralReasoningDefaults || {});
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'دریافت اطلاعات هوش مصنوعی ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => { void loadOverview(); }, [loadOverview]);

  const models = useMemo<AiModel[]>(() => (overview?.models || []) as AiModel[], [overview]);
  const activeDefaultModelOptions = useMemo(() => (
    models
      .filter((model) => activeRouting && isModelInAiRouting(model.id, activeRouting)
        && model.is_active !== false && model.is_coming_soon !== true)
      .map((model) => ({
        value: model.id,
        label: getAiModelDisplayLabel(model.id, model.display_name_fa),
      }))
  ), [activeRouting, models]);

  const handleSetRoutingProvider = async () => {
    if (!nextRouting || nextRouting === activeRouting) return;
    setRoutingSaving(true);
    try {
      const data = await callAi({ action: 'saas_ai', sub: 'set_routing_provider', routingProvider: nextRouting });
      await loadOverview();
      setRoutingDraft(undefined);
      message.success(data.message);
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'تغییر ارائه‌دهندهٔ فعال ناموفق بود.'));
    } finally {
      setRoutingSaving(false);
    }
  };

  const handleSaveCentralDefaults = async () => {
    setCentralDefaultsSaving(true);
    try {
      const data = await callAi({
        action: 'saas_ai',
        sub: 'save_central_defaults',
        routingProvider: activeRouting,
        defaults: centralDefaultsDraft,
        reasoning_defaults: centralReasoningDraft,
      });
      if (data?.centralDefaults && typeof data.centralDefaults === 'object') {
        setCentralDefaultsDraft(data.centralDefaults);
      }
      message.success(String(data?.message || 'پیش‌فرض‌های مرکزی مدل‌ها ذخیره شد.'));
      await loadOverview();
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'ذخیره پیش‌فرض‌های مرکزی ناموفق بود.'));
    } finally {
      setCentralDefaultsSaving(false);
    }
  };

  const handleApplyRecommendedDefaults = async () => {
    setCentralDefaultsRecommending(true);
    try {
      const data = await callAi({
        action: 'saas_ai',
        sub: 'apply_recommended_defaults',
        routingProvider: activeRouting,
      });
      if (data?.centralDefaults && typeof data.centralDefaults === 'object') {
        setCentralDefaultsDraft(data.centralDefaults);
      }
      message.success(String(data?.message || 'چیدمان اقتصادی و موثر برای همه ایجنت‌ها و رله اعمال شد.'));
      await loadOverview();
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'اعمال پیشنهاد پیش‌فرض ناموفق بود.'));
    } finally {
      setCentralDefaultsRecommending(false);
    }
  };
  const providerModelRows = useMemo(() => {
    const term = providerModelSearch.trim().toLowerCase();
    return providerModels.filter((model) => {
      const matchesTab = providerModelTab === 'all' || modelTabKey(model) === providerModelTab;
      const searchable = `${model.id} ${model.label} ${(model.suggested_capability_tags || []).join(' ')}`.toLowerCase();
      return matchesTab && (!term || searchable.includes(term));
    });
  }, [providerModels, providerModelSearch, providerModelTab]);
  const filteredCatalogModels = useMemo(() => models.filter((model) =>
    (!catalogCapabilityFilter || (model.capability_tags || []).includes(catalogCapabilityFilter))
    && (!catalogProviderFilter || getAiModelRoute(model.id).provider === catalogProviderFilter)
    && (catalogStatusFilter === 'all' || (catalogStatusFilter === 'active' ? isSelectableAiCatalogModel(model) : !isSelectableAiCatalogModel(model)))
  ), [catalogCapabilityFilter, catalogProviderFilter, catalogStatusFilter, models]);
  const activeCatalogModels = useMemo(() => models.filter(isSelectableAiCatalogModel), [models]);
  const catalogModelIds = useMemo(() => new Set(models.map((model) => model.id)), [models]);
  const defaultReplacementPreview = useMemo(() => (Array.isArray(defaultCapabilityTags) ? defaultCapabilityTags : [])
    .map((capability) => ({
      capability,
      label: DEFAULT_CAPABILITY_OPTIONS.find((option) => option.key === capability)?.label || capability,
      current: models.filter((model) => Array.isArray(model.metadata?.default_capability_tags) && model.metadata.default_capability_tags.includes(capability)),
    })), [defaultCapabilityTags, models]);
  const orgSummaries = useMemo(() => (overview?.orgSummaries || []) as any[], [overview]);
  const totals = overview?.totals || {};
  const liveExchangeRate = overview?.liveExchangeRate || {};
  const liveExchangeRateIrt = Number(liveExchangeRate?.rate || 0) > 0 ? Number(liveExchangeRate.rate) : null;
  const liveExchangeRateSource = String(liveExchangeRate?.source || '').trim();
  const providerCredit = overview?.providerCredit || {};
  useEffect(() => {
    let current = true;
    setKeysLoading(true);
    void callAi({ action: 'saas_ai', sub: 'provider_keys', provider })
      .then(data => {
        if (current) setProviderStatus({ provider, keys: data.providerKeys || [], source: data.source, ready: data.connectionReady });
      })
      .catch(error => {
        if (!current) return;
        setProviderStatus(undefined);
        message.error(toFaErrorMessage(error, 'دریافت کلیدهای ارائه‌دهنده ناموفق بود.'));
      })
      .finally(() => { if (current) setKeysLoading(false); });
    return () => { current = false; };
  }, [provider, keyRefresh, message]);

  const currentProviderStatus = providerStatus?.provider === provider ? providerStatus : undefined;
  const providerKeys = currentProviderStatus?.keys || [];
  const activeKeySource = currentProviderStatus?.source;
  const refreshProviderKeys = () => setKeyRefresh(count => count + 1);

  const handleAddProviderKey = async () => {
    const cleanKey = String(newApiKey || '').trim();
    if (cleanKey.length < 10 || /\s/.test(cleanKey)) {
      message.error('کلید API معتبر وارد کنید (حداقل ۱۰ کاراکتر و بدون فاصله).');
      return;
    }
    setKeySaving(true);
    try {
      const data = await callAi({
        action: 'saas_ai',
        sub: 'add_provider_key',
        provider,
        apiKey: cleanKey,
        label: String(newKeyLabel || '').trim() || null,
        activate: newKeyActivate,
      });
      if (data?.activationFailed) message.warning(data.message);
      else message.success(String(data?.message || 'کلید جدید با موفقیت ثبت شد.'));
      setKeyModalOpen(false);
      setNewApiKey('');
      setNewKeyLabel('');
      setNewKeyActivate(false);
      refreshProviderKeys();
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'ثبت کلید ارائه‌دهنده ناموفق بود.'));
    } finally {
      setKeySaving(false);
    }
  };

  const handleProviderKeyAction = async (
    sub: 'activate_provider_key' | 'deactivate_provider_key' | 'test_provider_key' | 'delete_provider_key',
    keyId: string,
  ) => {
    setKeyActionId(`${sub}:${keyId}`);
    try {
      const data = await callAi({ action: 'saas_ai', sub, keyId, provider, testModel: sub === 'test_provider_key' ? testModel.trim() : undefined });
      if (data?.message) {
        if (sub === 'test_provider_key' && data?.testOk === false) {
          message.warning(String(data.message));
        } else {
          message.success(String(data.message));
        }
      }
      refreshProviderKeys();
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'انجام عملیات روی کلید ناموفق بود.'));
    } finally {
      setKeyActionId(null);
    }
  };
  const providerBalance = providerCredit?.credit?.toman
    ?? providerCredit?.credit?.irt
    ?? (providerCredit?.credit?.rial !== null && providerCredit?.credit?.rial !== undefined
      ? Number(providerCredit.credit.rial) / 10
      : null)
    ?? providerCredit?.credit?.remaining_irt
    ?? providerCredit?.credit?.remaining
    ?? null;
  const providerTokenBalance = providerCredit?.credit?.remainingUnit
    ?? providerCredit?.credit?.remaining_unit
    ?? providerCredit?.credit?.token
    ?? providerCredit?.credit?.tokens
    ?? providerCredit?.credit?.unit
    ?? providerCredit?.credit?.credit
    ?? null;
  const providerTotalUnit = providerCredit?.credit?.totalUnit ?? providerCredit?.credit?.total_unit ?? null;

  const handleSyncModels = async () => {
    setSyncing(true);
    try {
      const data = await callAi({ action: 'saas_ai', sub: 'sync_models', provider });
      if (data?.success === false) throw new Error(data.message || 'دریافت مدل‌های سرویس‌دهنده ناموفق بود.');
      const list: any[] = data?.models || [];
      message.success(`${list.length} مدل از ${providerLabel} دریافت شد.`);
      setProviderModels(list as ProviderModel[]);
      setProviderModelsWarning(String(data?.warning || ''));
      setProviderModelTab('all');
      setProviderModelSearch('');
      setProviderModelsOpen(true);
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'همگام‌سازی مدل‌ها ناموفق بود.'));
    } finally {
      setSyncing(false);
    }
  };

  const openAddProviderModel = (model: ProviderModel) => {
    const existingModel = models.find((catalogModel) => catalogModel.id === model.id);
    if (existingModel) {
      openEdit(existingModel);
      setProviderModelsOpen(false);
      return;
    }
    setEditModel(null);
    setEditProvider(provider);
    form.resetFields();
    form.setFieldsValue({
      id: model.upstream_id || model.id,
      provider,
      display_name_fa: model.label || model.id,
      capability_tags: model.suggested_capability_tags || [],
      input_usd_per_1m: model.input_usd_per_1m ?? (provider === 'avalai' ? 0 : undefined),
      output_usd_per_1m: model.output_usd_per_1m ?? (provider === 'avalai' ? 0 : undefined),
      margin_percent: 30,
      exchange_rate_irt: 0,
      is_active: provider === 'avalai',
      is_coming_soon: false,
      metadata: {
        context_window: model.context_window ?? null,
        max_output_tokens: model.max_output_tokens ?? null,
        provider_catalog_id: model.upstream_id || model.id,
        provider_capability_hints: Array.isArray(model.provider_capability_hints) ? model.provider_capability_hints : [],
        ...(provider === 'tars' ? {
          provider_topup_fee_percent: DEFAULT_TARS_TOPUP_FEE_PERCENT,
          pricing_updated_at: model.metadata?.pricing_updated_at,
          reasoning_config: model.reasoning_config,
        } : {}),
        override_exchange_rate: provider !== 'avalai',
      },
    });
    setProviderModelsOpen(false);
    setEditOpen(true);
  };

  const openEdit = (model: AiModel | null) => {
    setEditModel(model);
    setEditProvider(model ? getAiModelRoute(model.id).provider : provider);
    form.resetFields();
    if (model) {
      const hasManualRate = model.metadata?.override_exchange_rate === true && Number(model.exchange_rate_irt || 0) > 0;
      form.setFieldsValue({
        ...model,
        exchange_rate_irt: hasManualRate ? Number(model.exchange_rate_irt) : 0,
        capability_tags: model.capability_tags || [],
        metadata: {
          ...(model.metadata || {}),
          override_exchange_rate: hasManualRate,
          is_default_model: Array.isArray(model.metadata?.default_capability_tags) && model.metadata.default_capability_tags.length > 0,
        },
      });
    } else {
      form.setFieldsValue({
        provider,
        margin_percent: 30,
        exchange_rate_irt: 0,
        is_active: provider === 'avalai',
        is_coming_soon: false,
        capability_tags: [],
        metadata: { default_capability_tags: [], override_exchange_rate: provider !== 'avalai',
          ...(provider === 'tars' ? { provider_topup_fee_percent: DEFAULT_TARS_TOPUP_FEE_PERCENT } : {}),
        },
      });
    }
    setEditOpen(true);
  };

  const saveModel = async () => {
    try {
      const values = await form.validateFields();
      const allValues = form.getFieldsValue(true);
      const merged = { ...(editModel || {}), ...allValues, ...values };
      const manualOverride = (editProvider !== 'avalai' || merged?.metadata?.override_exchange_rate === true) && Number(merged?.exchange_rate_irt || 0) > 0;
      if (editProvider !== 'avalai' && (Number(merged.input_usd_per_1m) > 0 || Number(merged.output_usd_per_1m) > 0) && !manualOverride) {
        form.setFields([{ name: 'exchange_rate_irt', errors: ['نرخ تبدیل دلار را وارد کنید.'] }]);
        return;
      }
      setEditSaving(true);
      await callAi({
        action: 'saas_ai',
        sub: 'upsert_model',
        model: {
          ...merged,
          id: editModel?.id || toAiCatalogModelId(editProvider, values.id.trim()),
          exchange_rate_irt: manualOverride ? Number(merged.exchange_rate_irt) : 0,
          metadata: { ...merged.metadata, override_exchange_rate: manualOverride },
        },
      });
      message.success(editModel ? 'مدل ویرایش شد.' : 'مدل جدید اضافه شد.');
      setEditOpen(false);
      await loadOverview();
    } catch (err: any) {
      if (Array.isArray(err?.errorFields)) return;
      message.error(toFaErrorMessage(err, 'ذخیره مدل ناموفق بود.'));
    } finally {
      setEditSaving(false);
    }
  };

  const toggleModel = async (modelId: string, currentActive: boolean) => {
    try {
      await callAi({ action: 'saas_ai', sub: 'toggle_model', modelId, is_active: !currentActive });
      message.success(!currentActive ? 'مدل فعال شد.' : 'مدل غیرفعال شد.');
      setOverview((prev) => prev
        ? {
            ...prev,
            models: (prev.models || []).map((m: AiModel) =>
              m.id === modelId ? { ...m, is_active: !currentActive } : m
            ),
          }
        : prev);
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'تغییر وضعیت مدل ناموفق بود.'));
    }
  };

  const grantGiftCredit = async () => {
    const amount = Math.round(Number(giftAmount || 0));
    if (selectedOrgIds.length === 0) {
      message.error('حداقل یک سازمان را انتخاب کنید.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      message.error('مبلغ اعتبار هدیه معتبر نیست.');
      return;
    }
    setGiftSaving(true);
    try {
      const data = await callAi({
        action: 'saas_ai',
        sub: 'gift_credit',
        orgIds: selectedOrgIds.map(String),
        amount_irt: amount,
        reason: giftReason || 'اعتبار هدیه هوش مصنوعی',
      });
      message.success(`برای ${Number(data?.count || selectedOrgIds.length).toLocaleString('fa-IR')} سازمان اعتبار هدیه ثبت شد.`);
      setGiftOpen(false);
      setSelectedOrgIds([]);
      await loadOverview();
    } catch (err: any) {
      message.error(toFaErrorMessage(err, 'ثبت اعتبار هدیه ناموفق بود.'));
    } finally {
      setGiftSaving(false);
    }
  };

  const modelColumns = [
    {
      title: 'سرویس‌دهنده',
      key: 'service_provider',
      width: 120,
      render: (_: unknown, row: AiModel) => <Tag>{AI_PROVIDERS[getAiModelRoute(row.id).provider].label}</Tag>,
    },
    {
      title: 'مدل',
      dataIndex: 'id',
      width: 220,
      render: (_: unknown, row: AiModel) => (
        <div>
          <div className="font-semibold text-xs">{row.display_name_fa || row.id}</div>
          <div className="font-mono text-[10px] text-gray-400">{row.id}</div>
          <Tag color={row.provider === 'openai' ? 'blue' : row.provider === 'elevenlabs' ? 'purple' : 'default'} className="mt-1 text-[10px]">
            {row.provider}
          </Tag>
        </div>
      ),
    },
    {
      title: 'ویژگی‌ها',
      dataIndex: 'capability_tags',
      render: (tags: string[] = []) => (
        <Space size={[2, 2]} wrap>
          {tags.map((t) => (
            <Tag key={t} className="text-[9px] m-0">
              {ALL_CAPABILITIES.find((c) => c.key === t)?.label || t}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: 'ورودی / خروجی',
      width: 130,
      render: (_: unknown, row: AiModel) => (
        <div className="text-xs">
          {row.specific_cost_usd
            ? <span>{formatUsd(row.specific_cost_usd)} / {row.specific_cost_unit || 'unit'}</span>
            : <span>{formatUsd(row.input_usd_per_1m)} / {formatUsd(row.output_usd_per_1m)} per 1M</span>
          }
        </div>
      ),
    },
    {
      title: 'حاشیه',
      dataIndex: 'margin_percent',
      width: 70,
      render: (v: number) => `${Number(v || 0)}٪`,
    },
    {
      title: 'نرخ ارز / برآورد پایه',
      width: 170,
      render: (_: unknown, row: AiModel) => {
        const hasManual = row.metadata?.override_exchange_rate === true && Number(row.exchange_rate_irt || 0) > 0;
        const topupFee = Number(row.metadata?.provider_topup_fee_percent || 0);
        const effectiveRate = (hasManual ? Number(row.exchange_rate_irt) : Number(liveExchangeRateIrt || 0)) * (1 + topupFee / 100);
        return (
          <div className="space-y-0.5 text-[11px]">
            {topupFee > 0 && <Tag className="m-0 text-[10px]">کارمزد شارژ: {topupFee.toLocaleString('fa-IR')}٪</Tag>}
            {hasManual ? (
              <Tag color="orange" className="m-0 text-[10px]">دستی: {formatIrt(row.exchange_rate_irt)}</Tag>
            ) : (
              <Tag color={liveExchangeRateIrt ? 'green' : 'default'} className="m-0 text-[10px]">
                {liveExchangeRateIrt ? `نرخ AvalAI: ${formatIrt(liveExchangeRateIrt)}` : 'خودکار از AvalAI'}
              </Tag>
            )}
            {effectiveRate ? (
              <div className="text-[10px] text-gray-500">
                {row.specific_cost_usd
                  ? `پایه: ${formatIrt(Number(row.specific_cost_usd || 0) * effectiveRate)}`
                  : `۱M ورودی: ${formatIrt(Number(row.input_usd_per_1m || 0) * effectiveRate)}`}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: 'وضعیت',
      width: 90,
      render: (_: unknown, row: AiModel) => (
        <Space direction="vertical" size={2}>
          <Switch
            size="small"
            checked={row.is_active}
            checkedChildren="فعال"
            unCheckedChildren="غیرفعال"
            onChange={() => void toggleModel(row.id, row.is_active)}
          />
          {row.is_coming_soon ? <Tag color="gold" className="text-[10px]">فاز بعد</Tag> : null}
        </Space>
      ),
    },
    {
      title: '',
      width: 40,
      render: (_: unknown, row: AiModel) => (
        <Tooltip title="ویرایش">
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />
        </Tooltip>
      ),
    },
  ];

  const providerKeyColumns = [
    {
      title: 'عنوان کلید',
      dataIndex: 'label',
      width: 180,
      render: (value: string | null) => (
        <span className="text-xs font-semibold">{value || 'کلید API'}</span>
      ),
    },
    {
      title: 'کلید API (ماسک‌شده)',
      dataIndex: 'key_masked',
      width: 180,
      render: (value: string) => (
        <Text code className="text-xs" style={{ direction: 'ltr', unicodeBidi: 'plaintext' }}>
          {value}
        </Text>
      ),
    },
    {
      title: 'وضعیت',
      width: 170,
      render: (_: unknown, row: ProviderKeyRecord) => (
        <Space direction="vertical" size={2}>
          <Space size={4} wrap>
            <Tag color={row.is_active ? 'green' : 'default'} className="m-0">
              {row.is_active ? 'فعال (جاری)' : 'غیرفعال'}
            </Tag>
            {row.last_test_status === 'ok' ? (
              <Tag color="cyan" className="m-0 text-[10px]">تست موفق</Tag>
            ) : row.last_test_status === 'error' ? (
              <Tooltip title={row.last_test_message || 'خطا در تست اتصال'}>
                <Tag color="red" className="m-0 text-[10px]">خطای تست</Tag>
              </Tooltip>
            ) : null}
          </Space>
          {row.activated_at && row.is_active ? (
            <span className="text-[10px] text-gray-500">
              فعال‌سازی: {new Date(row.activated_at).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' })}
            </span>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'زمان ثبت',
      dataIndex: 'created_at',
      width: 165,
      render: (value: string) =>
        value
          ? new Date(value).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' })
          : '-',
    },
    {
      title: 'ثبت‌کننده',
      dataIndex: 'created_by_name',
      width: 140,
      render: (value: string | null) => <span className="text-xs text-gray-600 dark:text-gray-300">{value || '-'}</span>,
    },
    {
      title: 'عملیات',
      width: 220,
      render: (_: unknown, row: ProviderKeyRecord) => (
        <Space size={4} wrap>
          {!row.is_active ? (
            <Button
              size="small"
              type="primary"
              icon={<CheckCircleOutlined />}
              loading={keyActionId === `activate_provider_key:${row.id}`}
              onClick={() => void handleProviderKeyAction('activate_provider_key', row.id)}
            >
              فعال‌سازی
            </Button>
          ) : (
            <Button
              size="small"
              icon={<StopOutlined />}
              loading={keyActionId === `deactivate_provider_key:${row.id}`}
              onClick={() => void handleProviderKeyAction('deactivate_provider_key', row.id)}
            >
              غیرفعال
            </Button>
          )}
          <Button
            size="small"
            icon={<SafetyCertificateOutlined />}
            loading={keyActionId === `test_provider_key:${row.id}`}
            onClick={() => void handleProviderKeyAction('test_provider_key', row.id)}
          >
            تست
          </Button>
          {!row.is_active ? (
            <Popconfirm
              title="حذف کلید API"
              description="این کلید از تاریخچه حذف شود؟"
              okText="حذف"
              cancelText="انصراف"
              onConfirm={() => void handleProviderKeyAction('delete_provider_key', row.id)}
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={keyActionId === `delete_provider_key:${row.id}`}
              />
            </Popconfirm>
          ) : null}
        </Space>
      ),
    },
  ];

  const usageColumns = [
    { title: 'تاریخ', dataIndex: 'created_at', width: 140, render: (v: string) => v ? new Date(v).toLocaleDateString('fa-IR', { dateStyle: 'short' }) : '-' },
    {
      title: 'سازمان',
      dataIndex: 'org_name',
      width: 170,
      render: (v: string, row: any) => (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs font-semibold">{v || 'سازمان بدون نام'}</span>
          {row.currency_label ? <Tag className="m-0 text-[9px]">{row.currency_label}</Tag> : null}
        </div>
      ),
    },
    { title: 'قابلیت', dataIndex: 'capability' },
    { title: 'مدل', dataIndex: 'model', render: (v: string) => <Text className="font-mono text-xs">{v}</Text> },
    { title: 'وضعیت', dataIndex: 'status', render: (v: string) => <Tag>{v}</Tag> },
    { title: 'نرخ دلار', dataIndex: 'exchange_rate_irt', render: (v: number) => Number(v || 0) > 0 ? formatIrt(v) : '-' },
    { title: 'هزینه مشتری (تومان)', dataIndex: 'billed_amount_irt', render: (v: number) => formatIrt(v) },
    { title: 'هزینه خام (تومان)', dataIndex: 'raw_cost_irt', render: (v: number) => formatIrt(v) },
  ];

  const orgColumns = [
    {
      title: 'سازمان',
      dataIndex: 'org_name',
      render: (v: string, row: any) => (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs font-semibold">{v || 'سازمان بدون نام'}</span>
          <Tag color={row.currency_code === 'IRR' ? 'gold' : 'blue'} className="m-0 text-[9px]">
            {row.currency_label || (row.currency_code === 'IRR' ? 'ریال' : 'تومان')}
          </Tag>
        </div>
      ),
    },
    { title: 'اعتبار باقی‌مانده (تومان)', dataIndex: 'wallet_remaining_irt', render: (v: number) => formatIrt(v) },
    { title: 'تعداد درخواست', dataIndex: 'requests' },
    { title: 'هزینه مشتری (تومان)', dataIndex: 'billed_irt', render: (v: number) => formatIrt(v) },
    { title: 'هزینه خام (تومان)', dataIndex: 'raw_irt', render: (v: number) => formatIrt(v) },
    { title: 'آخرین هدیه', dataIndex: 'last_gift_irt', render: (v: number) => v ? formatIrt(v) : '-' },
    { title: 'مدل‌های استفاده‌شده', dataIndex: 'models', render: (v: string[]) => <Space wrap size={2}>{(v || []).slice(0, 4).map((m) => <Tag key={m} className="text-[10px] m-0">{m}</Tag>)}</Space> },
    {
      title: '',
      width: 80,
      render: (_: unknown, row: any) => (
        <Button
          size="small"
          icon={<GiftOutlined />}
          onClick={() => {
            setSelectedOrgIds([row.org_id]);
            setGiftOpen(true);
          }}
        >
          هدیه
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="m-0 text-base font-bold text-gray-800 dark:text-gray-100">تنظیمات مرکزی هوش مصنوعی</h3>
          <p className="m-0 mt-1 text-xs text-gray-500">
            مدیریت مدل‌ها، قیمت‌گذاری، دسترسی‌ها و مصرف همه سازمان‌ها
          </p>
        </div>
        <Space wrap>
          <Select aria-label="ارائه‌دهنده برای مدیریت کلید و مدل" value={provider} options={PROVIDER_OPTIONS}
            disabled={syncing || keyActionId !== null} popupMatchSelectWidth={false}
            onChange={value => { setProvider(value); setTestModel(''); }} />
          <Button
            icon={<KeyOutlined />}
            onClick={() => setKeyModalOpen(true)}
          >
            ثبت کلید API
          </Button>
          <Button
            icon={<CloudSyncOutlined />}
            loading={syncing}
            onClick={handleSyncModels}
          >
            دریافت مدل‌های ارائه‌دهنده
          </Button>
          <Button icon={<PlusOutlined />} onClick={() => openEdit(null)}>
            مدل جدید
          </Button>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { void loadOverview(); refreshProviderKeys(); }}>
            به‌روزرسانی
          </Button>
        </Space>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="ai-routing-provider" className="font-medium">فهرست مدل‌های قابل انتخاب سازمان‌ها</label>
        <Select id="ai-routing-provider" value={nextRouting} options={ROUTING_OPTIONS} popupMatchSelectWidth={false}
          disabled={loading || routingSaving || centralDefaultsSaving || centralDefaultsRecommending || !activeRouting}
          onChange={setRoutingDraft} />
        {activeRouting && nextRouting !== activeRouting && (
          <Text type="secondary">فعال فعلی {ROUTING_OPTIONS.find(option => option.value === activeRouting)?.label}</Text>
        )}
        <Popconfirm
          title="ارائه‌دهنده برای همهٔ سازمان‌ها تغییر کند؟"
          description={nextRouting === 'combined'
            ? 'مدل‌های فعال همهٔ سرویس‌دهنده‌ها قابل انتخاب می‌شوند. انتخاب‌های سازمان‌ها و نام فارسی هر مدل حفظ می‌شوند.'
            : 'فقط مدل‌های ارائه‌دهندهٔ انتخاب‌شده در دسترس خواهند بود. پیش‌فرض‌های قبلی برای بازگشت حفظ می‌شوند.'}
          disabled={!nextRouting || nextRouting === activeRouting || loading || routingSaving}
          okText="تغییر ارائه‌دهنده"
          cancelText="انصراف"
          onConfirm={handleSetRoutingProvider}
        >
          <Button loading={routingSaving} disabled={!nextRouting || nextRouting === activeRouting || loading || centralDefaultsSaving || centralDefaultsRecommending}>
            اعمال برای همهٔ سازمان‌ها
          </Button>
        </Popconfirm>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-white/10 dark:bg-white/5">
          <Statistic title="اعتبار AvalAI" value={providerBalance || 0} formatter={formatIrt} />
          {providerTokenBalance !== null && providerTokenBalance !== undefined ? (
            <div className="mt-1 text-xs text-gray-500">
              واحد مصرفی: {Number(providerTokenBalance || 0).toLocaleString('en-US', { maximumFractionDigits: 4 })}
              {providerTotalUnit !== null && providerTotalUnit !== undefined
                ? ` / ${Number(providerTotalUnit || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
                : ''}
            </div>
          ) : null}
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-white/10 dark:bg-white/5">
          <Statistic
            title="نرخ زنده دلار AvalAI"
            value={liveExchangeRateIrt ?? 0}
            formatter={(val) => (Number(val || 0) > 0 ? formatIrt(val) : 'نامشخص')}
          />
          <div className="mt-1">
            <Tag
              color={
                liveExchangeRateSource === 'avalai_credit'
                  ? 'green'
                  : liveExchangeRateSource === 'ledger_history'
                    ? 'blue'
                    : 'gold'
              }
              className="m-0 text-[10px]"
            >
              {liveExchangeRateSource === 'avalai_credit'
                ? 'زنده از AvalAI'
                : liveExchangeRateSource === 'ledger_history'
                  ? 'آخرین نرخ AvalAI'
                  : 'در انتظار همگام‌سازی'}
            </Tag>
          </div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-white/10 dark:bg-white/5">
          <Statistic title="کل درآمد ثبت‌شده" value={totals.billed_irt || 0} formatter={formatIrt} />
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-white/10 dark:bg-white/5">
          <Statistic title="کل هزینه خام پرداختی" value={totals.raw_irt || 0} formatter={formatIrt} />
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-white/10 dark:bg-white/5">
          <Statistic title="کل درخواست‌های نهایی" value={totals.requests || 0} />
        </div>
      </div>

      {!providerCredit?.available ? (
        <Alert
          type="warning"
          showIcon
          message="اعتبار AvalAI قابل دریافت نیست"
          description={providerCredit?.message || 'secret مرکزی AI_API_KEY را در Edge Function secrets بررسی کنید.'}
        />
      ) : null}

      <Collapse
        defaultActiveKey={['provider_keys', 'central_defaults', 'models', 'usage_all']}
        items={[
          {
            key: 'provider_keys',
            label: (
              <span className="inline-flex items-center gap-2">
                <KeyOutlined /> کلیدهای API {providerLabel} ({providerKeys.length.toLocaleString('fa-IR')})
              </span>
            ),
            children: (
              <div className="space-y-3">
                {currentProviderStatus && (
                  <Alert
                    type={activeKeySource === 'db' && currentProviderStatus.ready ? 'success' : 'info'}
                    showIcon
                    message={!currentProviderStatus.ready
                      ? 'برای اتصال Cloudflare، شناسهٔ حساب باید در سرور تنظیم شود.'
                      : activeKeySource === 'db' ? 'کلید فعال از فهرست کلیدها استفاده می‌شود.'
                      : activeKeySource === 'env' ? 'کلید تنظیم‌شده در سرور فعال است.'
                      : 'هنوز کلید فعالی برای این ارائه‌دهنده تنظیم نشده است.'}
                  />
                )}
                <label className="block max-w-md">
                  <span className="mb-1 block text-sm">شناسهٔ مدل برای تست اتصال (اختیاری)</span>
                  <Input dir="ltr" value={testModel} onChange={event => setTestModel(event.target.value)}
                    placeholder={AI_PROVIDERS[provider].testModel} />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => setKeyModalOpen(true)}
                  >
                    ثبت کلید جدید
                  </Button>
                  <Text type="secondary" className="text-xs">
                    کلیدها به‌صورت رمزنگاری‌شده در سرور نگهداری می‌شوند و در این جدول فقط نسخهٔ ماسک‌شده و زمان ثبت آن‌ها نمایش داده می‌شود.
                  </Text>
                </div>
                <Table
                  rowKey="id"
                  size="small"
                  loading={keysLoading}
                  dataSource={providerKeys}
                  columns={providerKeyColumns}
                  pagination={{ pageSize: 10, showSizeChanger: false }}
                  locale={{ emptyText: <Empty description="هنوز کلیدی برای این ارائه‌دهنده ثبت نشده است." /> }}
                  scroll={{ x: 880 }}
                />
              </div>
            ),
          },
          {
            key: 'central_defaults',
            label: (
              <span className="inline-flex items-center gap-2">
                <RobotOutlined /> پیش‌فرض‌های مرکزی مدل هر ایجنت و رله (قابل تغییر توسط سازمان‌ها)
              </span>
            ),
            children: (
              <div className="space-y-3">
                <Alert
                  type="info"
                  showIcon
                  className="text-xs"
                  message="موتور پیش‌فرض هر ایجنت و رله در اینجا تعیین می‌شود و همه سازمان‌ها بدون نیاز به تنظیم دستی، از همین انتخاب استفاده می‌کنند. هر سازمان در تنظیمات اختصاصی خود امکان تغییر یا شخصی‌سازی مدل هر ایجنت را دارد."
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Space wrap>
                    <Button
                      icon={<ThunderboltOutlined />}
                      loading={centralDefaultsRecommending}
                      disabled={!activeRouting || routingSaving || loading || centralDefaultsSaving}
                      onClick={() => void handleApplyRecommendedDefaults()}
                    >
                      پیشنهاد خودکار اقتصادی و موثر
                    </Button>
                    <Button
                      type="primary"
                      icon={<SaveOutlined />}
                      loading={centralDefaultsSaving}
                      disabled={!activeRouting || routingSaving || loading || centralDefaultsRecommending}
                      onClick={() => void handleSaveCentralDefaults()}
                    >
                      ذخیره پیش‌فرض‌های مرکزی
                    </Button>
                  </Space>
                  <Text type="secondary" className="text-xs">
                    تغییر این فهرست، انتخاب‌های صریح سازمان‌ها را بازنویسی نمی‌کند و فقط پیش‌فرض پایه را به‌روز می‌کند.
                  </Text>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {CENTRAL_AGENT_DEFAULT_SLOTS.map((slot) => (
                    <div
                      key={slot.key}
                      className="rounded-xl border border-gray-200/80 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]"
                    >
                      <div className="text-xs font-bold text-gray-800 dark:text-gray-100">
                        {slot.label}
                      </div>
                      <div className="mt-0.5 mb-2 line-clamp-1 text-[11px] text-gray-500">
                        {slot.hint}
                      </div>
                      <Select
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        size="small"
                        disabled={routingSaving || loading}
                        value={centralDefaultsDraft[slot.key] || undefined}
                        options={activeDefaultModelOptions}
                        placeholder="انتخاب از مدل‌های فعال"
                        onChange={(val) => {
                          setCentralReasoningDraft(previous => ({ ...previous,[slot.key]: null }));
                          setCentralDefaultsDraft((prev) => ({
                            ...prev,
                            [slot.key]: val ? String(val) : null,
                          }));
                        }}
                      />
                      <div className="mt-2">
                        <AiReasoningSelect model={models.find(model => model.id===(centralDefaultsDraft[slot.key] || centralDefaultsDraft[PRIMARY_MODEL_DEFAULT_KEY]))}
                          value={centralReasoningDraft[slot.key]} inheritLabel="تفکر: پیش‌فرض مدل"
                          onChange={effort => setCentralReasoningDraft(previous => ({ ...previous,[slot.key]: effort }))} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ),
          },
          {
            key: 'active_models',
            label: 'مدل‌های فعال همهٔ سرویس‌دهنده‌ها',
            children: (
              <div className="space-y-3">
                <Alert type="info" showIcon message="هر ردیف، یک مدل از یک سرویس‌دهنده است. نام فارسی را می‌توانید مثلاً با «تخفیف‌دار» مشخص کنید."
                  description={activeRouting === 'combined'
                    ? 'این فهرست منبع انتخاب موتورهای هوش مصنوعی سازمان‌هاست؛ مجوزها، پلن و قابلیت هر مدل نیز بررسی می‌شوند.'
                    : 'برای استفادهٔ هم‌زمان سازمان‌ها از این فهرست، گزینهٔ «مدل‌های فعال همهٔ سرویس‌دهنده‌ها» را در بالای صفحه اعمال کنید.'} />
                <Table rowKey="id" size="small" loading={loading} dataSource={activeCatalogModels}
                  columns={modelColumns} pagination={{ pageSize: 15, showSizeChanger: false }} scroll={{ x: 1020 }}
                  locale={{ emptyText: <Empty description="مدل فعالی وجود ندارد." /> }} />
              </div>
            ),
          },
          {
            key: 'models',
            label: (
              <span className="inline-flex items-center gap-2">
                <AiSparkleIcon className="h-4 w-4" /> مدیریت مدل‌ها و قیمت‌گذاری
              </span>
            ),
            children: (
              <div className="space-y-2">
                <Alert
                  type="info"
                  showIcon
                  className="text-xs"
                  message="برای هر ویژگی (capability)، فقط مدل‌هایی که capability_tags آن‌ها شامل آن ویژگی باشد در انتخاب سازمان‌ها نشان داده می‌شود."
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Select aria-label="وضعیت مدل‌ها" value={catalogStatusFilter} onChange={setCatalogStatusFilter}
                    options={[{ value: 'all', label: 'همهٔ وضعیت‌ها' }, { value: 'active', label: 'فقط مدل‌های فعال' }, { value: 'inactive', label: 'غیرفعال یا در راه' }]} />
                  <Select aria-label="سرویس‌دهندهٔ مدل‌ها" allowClear value={catalogProviderFilter} onChange={setCatalogProviderFilter}
                    placeholder="همهٔ سرویس‌دهنده‌ها" options={PROVIDER_OPTIONS} />
                  <Text type="secondary" className="text-xs">فیلتر بر اساس ایجنت:</Text>
                  <Select
                    allowClear
                    className="min-w-56"
                    value={catalogCapabilityFilter}
                    onChange={setCatalogCapabilityFilter}
                    placeholder="همه ایجنت‌ها"
                    options={ALL_CAPABILITIES.map((capability) => ({ value: capability.key, label: capability.label }))}
                  />
                </div>
                <Table
                  rowKey="id"
                  size="small"
                  loading={loading}
                  dataSource={filteredCatalogModels}
                  columns={modelColumns}
                  pagination={{ pageSize: 15, showSizeChanger: false }}
                  locale={{ emptyText: <Empty description="مدلی در کاتالوگ وجود ندارد." /> }}
                  scroll={{ x: 900 }}
                />
              </div>
            ),
          },
          {
            key: 'usage_orgs',
            label: 'خلاصه مصرف هر سازمان',
            children: (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Space wrap>
                    <Button
                      icon={<GiftOutlined />}
                      type="primary"
                      disabled={selectedOrgIds.length === 0}
                      onClick={() => setGiftOpen(true)}
                    >
                      افزودن اعتبار هدیه
                    </Button>
                    <Button onClick={() => setSelectedOrgIds(orgSummaries.map((row) => row.org_id))}>
                      انتخاب همه
                    </Button>
                    <Button onClick={() => setSelectedOrgIds([])}>
                      لغو انتخاب
                    </Button>
                  </Space>
                  <Text type="secondary" className="text-xs">
                    {selectedOrgIds.length.toLocaleString('fa-IR')} سازمان انتخاب شده
                  </Text>
                </div>
                <Table
                  rowKey="org_id"
                  size="small"
                  loading={loading}
                  dataSource={orgSummaries}
                  columns={orgColumns}
                  rowSelection={{
                    selectedRowKeys: selectedOrgIds,
                    onChange: setSelectedOrgIds,
                  }}
                  pagination={{ pageSize: 10 }}
                  locale={{ emptyText: <Empty description="سازمانی پیدا نشد." /> }}
                  scroll={{ x: 980 }}
                />
              </div>
            ),
          },
          {
            key: 'usage_all',
            label: 'ریز تراکنش‌های مصرف (همه سازمان‌ها)',
            children: (
              <AiUsageHistoryTable
                central
                refreshKey={overview}
                columns={usageColumns}
              />
            ),
          },
        ]}
      />

      <Modal
        open={providerModelsOpen}
        title={`مدل‌های ${providerLabel}`}
        onCancel={() => setProviderModelsOpen(false)}
        footer={<Button onClick={() => setProviderModelsOpen(false)}>بستن</Button>}
        width={1100}
        destroyOnHidden
      >
        <div className="space-y-3" dir="rtl">
          <Alert
            type="info"
            showIcon
            message={`${providerModels.length.toLocaleString('fa-IR')} مدل از ${providerLabel} دریافت شد.`}
            description="برچسب‌ها از اطلاعات مدل و نام آن پیشنهاد می‌شوند. پیش از ذخیره می‌توانید آن‌ها و قیمت را در فرم افزودن مدل اصلاح کنید."
          />
          {providerModelsWarning ? <Alert type="warning" showIcon message={providerModelsWarning} /> : null}
          <Tabs
            activeKey={providerModelTab}
            onChange={setProviderModelTab}
            items={MODEL_TABS.map((tab) => ({
              key: tab.key,
              label: `${tab.label} (${(tab.key === 'all' ? providerModels : providerModels.filter((model) => modelTabKey(model) === tab.key)).length.toLocaleString('fa-IR')})`,
            }))}
          />
          <Input.Search
            allowClear
            value={providerModelSearch}
            onChange={(event) => setProviderModelSearch(event.target.value)}
            placeholder="جستجو در نام یا شناسه مدل"
          />
          <Table
            rowKey="id"
            size="small"
            dataSource={providerModelRows}
            pagination={{ pageSize: 20, showSizeChanger: true, pageSizeOptions: [20, 50, 100], showTotal: (total) => `${total.toLocaleString('fa-IR')} مدل` }}
            scroll={{ x: 980, y: 460 }}
            locale={{ emptyText: <Empty description="مدلی در این دسته پیدا نشد." /> }}
            columns={[
              {
                title: 'مدل', width: 250,
                render: (_: unknown, row: ProviderModel) => <div><div className="font-semibold text-xs">{row.label || row.id}</div><div className="font-mono text-[10px] text-gray-400">{row.id}</div></div>,
              },
              {
                title: 'دسته و ویژگی‌ها', width: 260,
                render: (_: unknown, row: ProviderModel) => <Space size={[2, 2]} wrap><Tag color="blue" className="m-0 text-[10px]">{MODEL_TABS.find((tab) => tab.key === modelTabKey(row))?.label || 'متنی'}</Tag>{(row.suggested_capability_tags || []).map((tag) => <Tag key={tag} className="m-0 text-[10px]">{ALL_CAPABILITIES.find((item) => item.key === tag)?.label || tag}</Tag>)}</Space>,
              },
              {
                title: 'ورودی / خروجی', width: 150,
                render: (_: unknown, row: ProviderModel) => row.input_usd_per_1m !== null && row.input_usd_per_1m !== undefined || row.output_usd_per_1m !== null && row.output_usd_per_1m !== undefined
                  ? <span className="text-xs">{formatUsd(row.input_usd_per_1m || 0)} / {formatUsd(row.output_usd_per_1m || 0)} <span className="text-gray-400">برای ۱M</span></span>
                  : <span className="text-xs text-gray-400">اعلام نشده</span>,
              },
              {
                title: 'پنجره توکن', width: 120,
                render: (_: unknown, row: ProviderModel) => row.context_window ? <span className="text-xs">{Number(row.context_window).toLocaleString('fa-IR')}</span> : <span className="text-xs text-gray-400">اعلام نشده</span>,
              },
              {
                title: 'وضعیت', width: 110,
                render: (_: unknown, row: ProviderModel) => catalogModelIds.has(row.id) ? <Tag color="green">انتخاب‌شده در پروژه</Tag> : <Tag>جدید</Tag>,
              },
              {
                title: '', width: 110,
                render: (_: unknown, row: ProviderModel) => <Button size="small" type={catalogModelIds.has(row.id) ? 'default' : 'primary'} icon={<PlusOutlined />} onClick={() => openAddProviderModel(row)}>{catalogModelIds.has(row.id) ? 'ویرایش مدل' : 'افزودن مدل'}</Button>,
              },
            ]}
          />
        </div>
      </Modal>

      <Modal
        open={giftOpen}
        title="افزودن اعتبار هدیه"
        onCancel={() => setGiftOpen(false)}
        onOk={() => void grantGiftCredit()}
        confirmLoading={giftSaving}
        okText="ثبت اعتبار"
        cancelText="انصراف"
      >
        <div className="space-y-3">
          <Alert
            type="info"
            showIcon
            message={`${selectedOrgIds.length.toLocaleString('fa-IR')} سازمان انتخاب شده است.`}
            description="این اعتبار داخلی برای سازمان ثبت می‌شود و پرداخت واقعی از AvalAI انجام نمی‌دهد."
          />
          <div>
            <div className="mb-1 text-xs text-gray-500">مبلغ هدیه برای هر سازمان (تومان)</div>
            <InputNumber
              min={1}
              step={100000}
              className="w-full"
              value={giftAmount}
              formatter={(value) => `${value || ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
              parser={(value) => Number(String(value || '').replace(/,/g, ''))}
              onChange={(value) => setGiftAmount(Number(value || 0))}
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-gray-500">توضیح</div>
            <Input value={giftReason} onChange={(event) => setGiftReason(event.target.value)} />
          </div>
        </div>
      </Modal>

      {/* Edit/Add model modal */}
      <Modal
        open={editOpen}
        title={editModel ? `ویرایش مدل: ${editModel.id}` : 'افزودن مدل جدید'}
        onCancel={() => setEditOpen(false)}
        onOk={saveModel}
        confirmLoading={editSaving}
        okText="ذخیره"
        cancelText="انصراف"
        width={600}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" size="small">
          <div className="grid grid-cols-2 gap-x-3">
            <Form.Item name="id" label="شناسه مدل (ID)" rules={[{ required: true }]}>
              <Input placeholder="شناسه دریافتی از provider" disabled={!!editModel} />
            </Form.Item>
            {editProvider === 'avalai' ? (
              <Form.Item name="provider" label="خانوادهٔ مدل"><Input placeholder="نام خانوادهٔ مدل" /></Form.Item>
            ) : <div className="text-sm">{AI_PROVIDERS[editProvider].label}</div>}
            <Form.Item name="display_name_fa" label="نام فارسی" className="col-span-2">
              <Input placeholder="نام نمایشی مدل" />
            </Form.Item>
            <Form.Item name="capability_tags" label="ویژگی‌ها (Capabilities)" className="col-span-2">
              <Select
                mode="multiple"
                options={ALL_CAPABILITIES.filter(c => editProvider === 'avalai' || (ALTERNATE_AI_CAPABILITIES as readonly string[]).includes(c.key)).map(c => ({ value: c.key, label: c.label }))}
                placeholder="انتخاب ویژگی‌های مجاز"
              />
            </Form.Item>
            <Form.Item name="input_usd_per_1m" label="ورودی (USD/1M توکن)" rules={[{ required: editProvider !== 'avalai', message: 'تعرفهٔ مدل را وارد کنید.' }]}>
              <InputNumber min={0} step={0.01} className="w-full" />
            </Form.Item>
            <Form.Item name={['metadata','reasoning_config','levels']} label="سطح‌های تفکر تأییدشده" className="col-span-2"
              tooltip="برای تغییر قرارداد مدل فقط سطح‌های تأییدشده در مستندات ارائه‌دهنده را انتخاب کنید. مقدار خالی از قرارداد شناخته‌شده مدل استفاده می‌کند.">
              <Select mode="multiple" allowClear options={Object.entries(REASONING_LEVEL_LABELS).filter(([value]) => value!=='auto').map(([value,label]) => ({ value,label }))} />
            </Form.Item>
            <Form.Item name={['metadata','reasoning_config','parameter']} label="پارامتر تفکر مدل">
              <Select allowClear options={[
                { value: 'reasoning_effort',label: 'سطح تفکر استاندارد' },{ value: 'enable_thinking',label: 'تفکر قابل فعال‌سازی با سطح' },
                { value: 'thinking',label: 'تفکر روشن / خاموش' },{ value: 'output_config',label: 'سطح تفکر بومی Claude' },
              ]} />
            </Form.Item>
            <Form.Item name={['metadata','reasoning_config','route']} label="مسیر اجرای تفکر">
              <Select allowClear options={[{ value: 'responses',label: 'Responses' },{ value: 'messages',label: 'Messages' }]} placeholder="مسیر شناخته‌شده مدل" />
            </Form.Item>
            <Form.Item name="output_usd_per_1m" label="خروجی (USD/1M توکن)" rules={[{ required: editProvider !== 'avalai', message: 'تعرفهٔ مدل را وارد کنید.' }]}>
              <InputNumber min={0} step={0.01} className="w-full" />
            </Form.Item>
            <Form.Item name="specific_cost_usd" label="هزینه مستقیم (USD)">
              <InputNumber min={0} step={0.0001} className="w-full" placeholder="اگر per-token نیست" />
            </Form.Item>
            <Form.Item name="specific_cost_unit" label="واحد هزینه مستقیم">
              <Input placeholder="per_query / per_minute / per_image" />
            </Form.Item>
            <Form.Item name="margin_percent" label="حاشیه سود (٪)">
              <InputNumber min={0} max={500} className="w-full" />
            </Form.Item>
            {editProvider === 'tars' && <Form.Item name={['metadata', 'provider_topup_fee_percent']}
              label="کارمزد شارژ سرویس‌دهنده (٪)" initialValue={DEFAULT_TARS_TOPUP_FEE_PERCENT}
              tooltip="این هزینه پیش از حاشیه سود محاسبه می‌شود. نرخ تبدیل دلار را بدون کارمزد وارد کنید تا دوبار حساب نشود.">
              <InputNumber min={0} max={100} className="w-full" />
            </Form.Item>}
            <Form.Item
              name={['metadata', 'override_exchange_rate']}
              label="تعیین نرخ تبدیل دستی"
              valuePropName="checked"
              tooltip={editProvider === 'avalai' ? 'در حالت خودکار، نرخ از AvalAI خوانده می‌شود.' : 'برای مدل تعرفه‌دار نرخ تبدیل دلار را وارد کنید.'}
            >
              <Switch
                disabled={editProvider !== 'avalai'}
                checkedChildren="دستی"
                unCheckedChildren="خودکار AvalAI"
                onChange={(checked) => {
                  if (!checked) {
                    form.setFieldValue('exchange_rate_irt', 0);
                  } else if (!Number(form.getFieldValue('exchange_rate_irt') || 0) && liveExchangeRateIrt) {
                    form.setFieldValue('exchange_rate_irt', Math.round(liveExchangeRateIrt));
                  }
                }}
              />
            </Form.Item>
            <Form.Item
              name="exchange_rate_irt"
              label="نرخ تبدیل (تومان/دلار)"
              className="col-span-2"
              dependencies={[['metadata', 'override_exchange_rate']]}
            >
              <InputNumber
                min={0}
                disabled={editProvider === 'avalai' && !overrideExchangeRate}
                className="w-full"
                placeholder={
                  editProvider !== 'avalai' ? 'تومان به‌ازای یک دلار' : liveExchangeRateIrt
                    ? `خودکار از نرخ زنده AvalAI (${Math.round(liveExchangeRateIrt).toLocaleString('fa-IR')} تومان)`
                    : 'خودکار از نرخ زنده AvalAI'
                }
              />
            </Form.Item>
            <Form.Item name="is_active" label="فعال" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item name="is_coming_soon" label="فاز بعد" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item
              name={['metadata', 'is_default_model']}
              label="مدل پیش‌فرض"
              valuePropName="checked"
              className="col-span-2"
            >
              <Switch
                checkedChildren="پیش‌فرض"
                unCheckedChildren="عادی"
                onChange={(checked) => {
                  const metadata = form.getFieldValue('metadata') || {};
                  form.setFieldValue('metadata', {
                    ...metadata,
                    is_default_model: checked,
                    default_capability_tags: checked ? (metadata.default_capability_tags || []) : [],
                  });
                }}
              />
            </Form.Item>
            <Form.Item
              name={['metadata', 'default_capability_tags']}
              label="پیش‌فرض برای ایجنت‌ها"
              className="col-span-2"
              dependencies={[['metadata', 'is_default_model']]}
            >
              <Select
                mode="multiple"
                disabled={!isDefaultModel}
                options={DEFAULT_CAPABILITY_OPTIONS.map((capability) => ({ value: capability.key, label: capability.label }))}
                placeholder="ایجنت‌هایی که این مدل باید پیش‌فرض آن‌ها باشد"
              />
            </Form.Item>
            {defaultReplacementPreview.length > 0 ? (
              <div className="col-span-2">
                <Alert
                  type="warning"
                  showIcon
                  message="تغییر پیش‌فرض‌های مرکزی"
                  description={(
                    <div className="space-y-1 text-xs">
                      {defaultReplacementPreview.map((item) => (
                        <div key={item.capability}>
                          <b>{item.label}:</b>{' '}
                          {item.current.length > 0
                            ? `${item.current.map((model) => model.display_name_fa || model.id).join('، ')} از پیش‌فرض خارج می‌شود.`
                            : 'اکنون مدل پیش‌فرضی ندارد.'}
                        </div>
                      ))}
                      <div>پس از ذخیره، این مدل پیش‌فرض مرکزی این ایجنت‌ها می‌شود؛ انتخاب ذخیره‌شده هر سازمان تغییر نمی‌کند.</div>
                    </div>
                  )}
                />
              </div>
            ) : null}
          </div>
        </Form>
      </Modal>

      <Modal
        open={keyModalOpen}
        title={`ثبت کلید ${providerLabel}`}
        onCancel={() => {
          if (keySaving) return;
          setKeyModalOpen(false);
        }}
        onOk={() => void handleAddProviderKey()}
        confirmLoading={keySaving}
        okText="ثبت کلید"
        cancelText="انصراف"
        destroyOnHidden
      >
        <div className="space-y-3" dir="rtl">
          <Alert
            type="info"
            showIcon
            className="text-xs"
            message="کلید API به‌صورت رمزنگاری‌شده در سرور ذخیره می‌شود و پس از ثبت فقط به‌شکل ماسک‌شده همراه با زمان ثبت در فهرست کلیدها نمایش داده خواهد شد."
          />
          <div>
            <div className="mb-1 text-xs text-gray-500">عنوان یا توضیح کلید (اختیاری)</div>
            <Input
              value={newKeyLabel}
              onChange={(event) => setNewKeyLabel(event.target.value)}
              placeholder="مثلاً کلید اصلی"
              maxLength={120}
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-gray-500">کلید API</div>
            <Input.Password
              value={newApiKey}
              onChange={(event) => setNewApiKey(event.target.value)}
              placeholder="کلید ارائه‌دهنده"
              style={{ direction: 'ltr' }}
              autoComplete="new-password"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 dark:border-white/10">
            <span className="text-xs font-medium">فعال‌سازی بلافاصله پس از ثبت</span>
            <Switch
              checked={newKeyActivate}
              onChange={setNewKeyActivate}
              checkedChildren="بله"
              unCheckedChildren="خیر"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default SaasAdminAiSettings;
