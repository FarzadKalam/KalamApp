import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Collapse,
  Empty,
  Input,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from 'antd';
import {
  BookOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  ExportOutlined,
  FileTextOutlined,
  LockOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { supabase } from '../../supabaseClient';
import {
  AGENT_TONE_STYLES,
  AI_AGENT_CATALOG,
  getAgentDefinition,
  getAgentTitleFa,
  type AgentKey,
  type AgentToneStyle,
} from '../../utils/aiAgentCatalog';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import {
  listAgentSkills,
  sanitizeAgentSkillSettings,
  type AiSkill,
} from '../../supabase/functions/_shared/ai-skill-catalog';
import {
  CUSTOMER_CHANNEL_INSTRUCTION_LIMIT,
  CUSTOMER_REPLY_CHANNEL_FIELDS,
} from '../../supabase/functions/_shared/customer-response-policy';
import { normalizeAgentKeyList } from '../../supabase/functions/_shared/ai-knowledge-scope';
import AiAgentHeroCard from './AiAgentHeroCard';
import type { DashboardAgentModalItem } from '../dashboard/DashboardAgentDetailModal';

const { Text } = Typography;

type ScopedInstructionRow = {
  id: string;
  name: string;
  status?: string | null;
  ai_index_status?: string | null;
  goal?: string | null;
  use_for_ai?: boolean;
  ai_agent_keys?: string[] | null;
};

type ScopedKnowledgeDocRow = {
  id: string;
  title: string;
  document_type?: string | null;
  status?: string | null;
  use_for_ai?: boolean;
  ai_agent_keys?: string[] | null;
};

export type AiAgentInstructionsPanelProps = {
  agentKey: AgentKey;
  canEdit: boolean;
  planFeatures?: Record<string, any> | null;
  showHeroCard?: boolean;
  agentMeta?: Partial<DashboardAgentModalItem> | null;
  onSaved?: () => void | Promise<void>;
  onOpenChatPage?: (agentKey: AgentKey, toneStyle?: AgentToneStyle, initialPrompt?: string) => void;
  onSaveStateChange?: (state: { saving: boolean; dirty: boolean; save: () => Promise<void> }) => void;
  hideBottomSaveButton?: boolean;
};

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  ai_instructions: 'دستور سیستم',
  ai_customer_response_guide: 'راهنمای پاسخگویی مشتری',
  business_model_canvas: 'بوم مدل کسب‌وکار',
  business_plan: 'بیزنس پلن',
  business_overview: 'توضیحات کسب‌وکار',
  sop: 'SOP / فرآیندها',
  policy: 'سیاست‌ها',
  general: 'عمومی',
};

const INSTRUCTION_STATUS_META: Record<string, { label: string; color: string }> = {
  draft: { label: 'پیش‌نویس', color: 'default' },
  approved: { label: 'تأیید شده', color: 'blue' },
  published: { label: 'ابلاغ شده', color: 'green' },
  expired: { label: 'منقضی شده', color: 'red' },
};

const isMissingAgentKeysColumnError = (err: any): boolean => {
  const text = `${err?.code || ''} ${err?.message || ''} ${err?.details || ''}`.toLowerCase();
  return text.includes('ai_agent_keys') || text.includes('42703');
};

const AiAgentInstructionsPanel: React.FC<AiAgentInstructionsPanelProps> = ({
  agentKey,
  canEdit: canEditProp,
  planFeatures,
  showHeroCard = false,
  agentMeta,
  onSaved,
  onOpenChatPage,
  onSaveStateChange,
  hideBottomSaveButton = false,
}) => {
  const { message } = App.useApp();
  const agentDef = useMemo(() => getAgentDefinition(agentKey), [agentKey]);
  const builtInSkills = useMemo(() => listAgentSkills(agentKey, []), [agentKey]);
  const builtInSkillMap = useMemo(() => new Map(builtInSkills.map((item) => [item.id, item])), [builtInSkills]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [serverCanEdit, setServerCanEdit] = useState<boolean>(canEditProp);

  const [toneStyle, setToneStyle] = useState<AgentToneStyle>(agentDef?.defaultToneStyle || 'friendly_warm');
  const [customToneNotes, setCustomToneNotes] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [skillOverrides, setSkillOverrides] = useState<AiSkill[]>([]);
  const [expandedTopicKeys, setExpandedTopicKeys] = useState<string[]>([]);
  const [productSeoGuidelines, setProductSeoGuidelines] = useState('');
  const [channelInstructions, setChannelInstructions] = useState<{
    bot_private_instructions: string;
    bot_group_instructions: string;
    instagram_direct_instructions: string;
    website_chat_instructions: string;
    voice_instructions: string;
  }>({
    bot_private_instructions: '',
    bot_group_instructions: '',
    instagram_direct_instructions: '',
    website_chat_instructions: '',
    voice_instructions: '',
  });

  const [instructionsList, setInstructionsList] = useState<ScopedInstructionRow[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<ScopedKnowledgeDocRow[]>([]);
  const [resourcesLoading, setResourcesLoading] = useState(false);
  const [updatingResourceId, setUpdatingResourceId] = useState<string | null>(null);
  const [agentKeysColumnMissing, setAgentKeysColumnMissing] = useState(false);

  const effectiveCanEdit = canEditProp && serverCanEdit;

  const agentSelectOptions = useMemo(
    () => AI_AGENT_CATALOG.map((item) => ({ value: item.key, label: item.shortTitleFa || item.titleFa })),
    [],
  );

  const mergedTopics = useMemo(() => {
    const byId = new Map(skillOverrides.map((item) => [item.id, item]));
    return [
      ...builtInSkills.map((item) => byId.get(item.id) || item),
      ...skillOverrides.filter((item) => item.id.startsWith('custom_')),
    ];
  }, [builtInSkills, skillOverrides]);

  const overrideMap = useMemo(
    () => new Map(skillOverrides.map((item) => [item.id, item])),
    [skillOverrides],
  );

  const loadResources = useCallback(async () => {
    setResourcesLoading(true);
    let missingCol = false;
    try {
      const fetchInstructions = async () => {
        const withCol = await supabase
          .from('instructions')
          .select('id, name, status, ai_index_status, goal, use_for_ai, ai_agent_keys')
          .eq('use_for_ai', true)
          .neq('status', 'expired')
          .order('updated_at', { ascending: false })
          .limit(200);
        if (!withCol.error) return withCol.data || [];
        if (isMissingAgentKeysColumnError(withCol.error)) {
          missingCol = true;
          const fallback = await supabase
            .from('instructions')
            .select('id, name, status, ai_index_status, goal, use_for_ai')
            .eq('use_for_ai', true)
            .neq('status', 'expired')
            .order('updated_at', { ascending: false })
            .limit(200);
          return (fallback.data || []).map((row: any) => ({ ...row, ai_agent_keys: [] }));
        }
        return [];
      };

      const fetchDocs = async () => {
        const withCol = await supabase
          .from('org_documents')
          .select('id, title, document_type, status, use_for_ai, ai_agent_keys')
          .eq('status', 'active')
          .eq('use_for_ai', true)
          .order('updated_at', { ascending: false })
          .limit(200);
        if (!withCol.error) return withCol.data || [];
        if (isMissingAgentKeysColumnError(withCol.error)) {
          missingCol = true;
          const fallback = await supabase
            .from('org_documents')
            .select('id, title, document_type, status, use_for_ai')
            .eq('status', 'active')
            .eq('use_for_ai', true)
            .order('updated_at', { ascending: false })
            .limit(200);
          return (fallback.data || []).map((row: any) => ({ ...row, ai_agent_keys: [] }));
        }
        return [];
      };

      const [instRows, docRows] = await Promise.all([fetchInstructions(), fetchDocs()]);
      setAgentKeysColumnMissing(missingCol);
      setInstructionsList(instRows as ScopedInstructionRow[]);
      setKnowledgeDocs(docRows as ScopedKnowledgeDocRow[]);
    } catch {
      // keep existing state cleanly without breaking the form
    } finally {
      setResourcesLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [configRes] = await Promise.all([
        supabase.functions.invoke('ai-assistant', {
          body: { action: 'start_agent_onboarding_qa', agentKey },
        }),
        loadResources(),
      ]);

      if (configRes.error) throw configRes.error;
      const data = configRes.data;
      if (!data?.success) {
        throw new Error(String(data?.message || 'دریافت دستورات ایجنت ناموفق بود.'));
      }

      const policy = (data.existingPolicy && typeof data.existingPolicy === 'object')
        ? (data.existingPolicy as Record<string, any>)
        : {};

      setServerCanEdit(typeof data.canEdit === 'boolean' ? data.canEdit : canEditProp);
      setToneStyle((data.toneStyle || agentDef?.defaultToneStyle || 'friendly_warm') as AgentToneStyle);
      setCustomToneNotes(String(policy.custom_tone_notes || ''));
      setCustomInstructions(String(policy.custom_instructions || policy.org_custom_notes || ''));
      setSkillOverrides(sanitizeAgentSkillSettings(agentKey, policy.skill_settings));
      setProductSeoGuidelines(String(policy.product_seo_guidelines || ''));
      setChannelInstructions({
        bot_private_instructions: String(policy[CUSTOMER_REPLY_CHANNEL_FIELDS.bot_private] || ''),
        bot_group_instructions: String(policy[CUSTOMER_REPLY_CHANNEL_FIELDS.bot_group] || ''),
        instagram_direct_instructions: String(policy[CUSTOMER_REPLY_CHANNEL_FIELDS.instagram_direct] || ''),
        website_chat_instructions: String(policy[CUSTOMER_REPLY_CHANNEL_FIELDS.website] || ''),
        voice_instructions: String(policy.voice_instructions || ''),
      });
      setExpandedTopicKeys([]);
      setDirty(false);
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'بارگذاری دستورات ایجنت ناموفق بود.'));
    } finally {
      setLoading(false);
    }
  }, [agentDef?.defaultToneStyle, agentKey, canEditProp, loadResources, message]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const upsertTopicOverride = (topic: AiSkill) => {
    setDirty(true);
    setSkillOverrides((prev) => [...prev.filter((item) => item.id !== topic.id), topic]);
  };

  const handleAddCustomTopic = () => {
    const id = `custom_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`;
    const nextTopic: AiSkill = {
      id,
      title: '',
      instructions: '',
      triggers: [],
      enabled: true,
    };
    setDirty(true);
    setSkillOverrides((prev) => [...prev, nextTopic]);
    setExpandedTopicKeys((prev) => [...new Set([...prev, id])]);
  };

  const handleRemoveOrResetTopic = (topicId: string) => {
    setDirty(true);
    setSkillOverrides((prev) => prev.filter((item) => item.id !== topicId));
    if (topicId.startsWith('custom_')) {
      setExpandedTopicKeys((prev) => prev.filter((k) => k !== topicId));
    }
  };

  const handleSave = useCallback(async () => {
    if (!effectiveCanEdit || saving) return;
    const emptyCustom = skillOverrides.find(
      (item) => item.id.startsWith('custom_') && (!item.title.trim() || !item.instructions.trim()),
    );
    if (emptyCustom) {
      message.warning('برای هر دستور موضوعی جدید، عنوان و متن دستور را کامل کنید یا آن را حذف نمایید.');
      setExpandedTopicKeys((prev) => [...new Set([...prev, emptyCustom.id])]);
      return;
    }

    setSaving(true);
    try {
      const answersPayload: Record<string, any> = {
        custom_instructions: customInstructions.trim(),
        custom_tone_notes: customToneNotes.trim(),
        skill_settings: sanitizeAgentSkillSettings(agentKey, skillOverrides),
      };

      if (agentKey === 'instagrammer') {
        answersPayload.product_seo_guidelines = productSeoGuidelines.trim();
      }
      if (agentKey === 'customer_response') {
        answersPayload[CUSTOMER_REPLY_CHANNEL_FIELDS.bot_private] = channelInstructions.bot_private_instructions.trim();
        answersPayload[CUSTOMER_REPLY_CHANNEL_FIELDS.bot_group] = channelInstructions.bot_group_instructions.trim();
        answersPayload[CUSTOMER_REPLY_CHANNEL_FIELDS.instagram_direct] = channelInstructions.instagram_direct_instructions.trim();
        answersPayload[CUSTOMER_REPLY_CHANNEL_FIELDS.website] = channelInstructions.website_chat_instructions.trim();
        answersPayload.voice_instructions = channelInstructions.voice_instructions.trim();
      }

      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: {
          action: 'submit_agent_onboarding_qa',
          agentKey,
          toneStyle,
          answers: answersPayload,
        },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(String(data?.message || 'ذخیره دستورات ایجنت ناموفق بود.'));
      setDirty(false);
      message.success(String(data.message || `دستورات ${getAgentTitleFa(agentKey)} ذخیره شد.`));
      await onSaved?.();
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'ذخیره دستورات ایجنت ناموفق بود.'));
    } finally {
      setSaving(false);
    }
  }, [
    agentKey,
    channelInstructions,
    customInstructions,
    customToneNotes,
    effectiveCanEdit,
    message,
    onSaved,
    productSeoGuidelines,
    saving,
    skillOverrides,
    toneStyle,
  ]);

  useEffect(() => {
    onSaveStateChange?.({ saving, dirty, save: handleSave });
  }, [dirty, handleSave, onSaveStateChange, saving]);

  const handleUpdateResourceAgentKeys = async (
    table: 'instructions' | 'org_documents',
    recordId: string,
    nextKeys: string[],
  ) => {
    if (!effectiveCanEdit || agentKeysColumnMissing) return;
    const normalized = normalizeAgentKeyList(nextKeys);
    setUpdatingResourceId(recordId);
    try {
      const { error } = await supabase
        .from(table)
        .update({ ai_agent_keys: normalized })
        .eq('id', recordId);
      if (error) throw error;

      if (table === 'instructions') {
        setInstructionsList((prev) => prev.map((row) => (
          row.id === recordId ? { ...row, ai_agent_keys: normalized } : row
        )));
      } else {
        setKnowledgeDocs((prev) => prev.map((row) => (
          row.id === recordId ? { ...row, ai_agent_keys: normalized } : row
        )));
      }
      message.success('دسترسی ایجنت‌ها به‌روزرسانی شد.');
    } catch (error: any) {
      if (isMissingAgentKeysColumnError(error)) {
        setAgentKeysColumnMissing(true);
        message.warning('ستون تخصیص ایجنت هنوز در دیتابیس مستقر نشده است.');
      } else {
        message.error(toFaErrorMessage(error, 'به‌روزرسانی دسترسی ایجنت‌ها ناموفق بود.'));
      }
    } finally {
      setUpdatingResourceId(null);
    }
  };

  const handleAttachToCurrentAgent = async (
    table: 'instructions' | 'org_documents',
    recordId: string,
  ) => {
    const list = table === 'instructions' ? instructionsList : knowledgeDocs;
    const target = list.find((item) => item.id === recordId);
    if (!target) return;
    const current = normalizeAgentKeyList(target.ai_agent_keys);
    const next = Array.from(new Set([...current, agentKey]));
    await handleUpdateResourceAgentKeys(table, recordId, next);
  };

  const scopedInstructions = useMemo(
    () => instructionsList.filter((row) => normalizeAgentKeyList(row.ai_agent_keys).includes(agentKey)),
    [agentKey, instructionsList],
  );
  const sharedInstructions = useMemo(
    () => instructionsList.filter((row) => normalizeAgentKeyList(row.ai_agent_keys).length === 0),
    [instructionsList],
  );
  const attachableInstructions = useMemo(
    () => instructionsList.filter((row) => !normalizeAgentKeyList(row.ai_agent_keys).includes(agentKey)),
    [agentKey, instructionsList],
  );

  const scopedDocs = useMemo(
    () => knowledgeDocs.filter((row) => normalizeAgentKeyList(row.ai_agent_keys).includes(agentKey)),
    [agentKey, knowledgeDocs],
  );
  const sharedDocs = useMemo(
    () => knowledgeDocs.filter((row) => normalizeAgentKeyList(row.ai_agent_keys).length === 0),
    [knowledgeDocs],
  );
  const attachableDocs = useMemo(
    () => knowledgeDocs.filter((row) => !normalizeAgentKeyList(row.ai_agent_keys).includes(agentKey)),
    [agentKey, knowledgeDocs],
  );

  const customerChannelFields = useMemo(() => ([
    ['bot_private_instructions', 'پی‌وی بات همکار/مشتری', planFeatures?.customer_bot_channels !== false],
    ['bot_group_instructions', 'گروه بات', planFeatures?.customer_bot_channels !== false],
    ['instagram_direct_instructions', 'دایرکت اینستاگرام', planFeatures?.instagram_inbox !== false],
    ['website_chat_instructions', 'گفتگوی وب‌سایت و فروشگاه آنلاین', true],
    ['voice_instructions', 'تلفن VoIP و مکالمه صوتی', planFeatures?.ai_voip_auto_reply !== false],
  ] as const).filter(([, , enabled]) => enabled), [planFeatures]);

  const openPage = (path: string) => {
    window.location.assign(path);
  };

  const renderScopeResourceRow = (
    table: 'instructions' | 'org_documents',
    row: ScopedInstructionRow | ScopedKnowledgeDocRow,
    isShared: boolean,
  ) => {
    const title = 'name' in row ? row.name : row.title;
    const keys = normalizeAgentKeyList(row.ai_agent_keys);
    const statusMeta = 'status' in row && table === 'instructions' && row.status
      ? INSTRUCTION_STATUS_META[row.status]
      : null;
    const docTypeLabel = table === 'org_documents'
      ? (DOCUMENT_TYPE_LABELS[String((row as ScopedKnowledgeDocRow).document_type || '')]
        || String((row as ScopedKnowledgeDocRow).document_type || 'عمومی'))
      : null;

    return (
      <div
        key={row.id}
        className="flex flex-col gap-2 rounded-xl border border-slate-200/85 bg-white p-2.5 dark:border-white/10 dark:bg-white/[0.02]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-semibold text-xs text-slate-800 dark:text-slate-100 truncate">
              {title || 'بدون عنوان'}
            </span>
            {isShared ? (
              <Tag color="geekblue" className="!m-0 text-[10px]">مشترک همه ایجنت‌ها</Tag>
            ) : (
              <Tag color="cyan" className="!m-0 text-[10px]">اختصاصی</Tag>
            )}
            {statusMeta ? (
              <Tag color={statusMeta.color} className="!m-0 text-[10px]">{statusMeta.label}</Tag>
            ) : null}
            {docTypeLabel ? (
              <Tag className="!m-0 text-[10px]">{docTypeLabel}</Tag>
            ) : null}
          </div>
          <Button
            size="small"
            type="link"
            icon={<ExportOutlined />}
            className="!px-1 text-xs"
            onClick={() => openPage(table === 'instructions' ? `/instructions/${row.id}` : '/org-knowledge')}
          >
            مشاهده
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            دسترسی ایجنت‌ها:
          </span>
          <Select<string[]>
            mode="multiple"
            size="small"
            allowClear
            className="min-w-[200px] flex-1"
            disabled={!effectiveCanEdit || updatingResourceId === row.id || agentKeysColumnMissing}
            loading={updatingResourceId === row.id}
            value={keys}
            options={agentSelectOptions}
            placeholder="مشترک بین همه ایجنت‌ها (خالی)"
            maxTagCount="responsive"
            onChange={(next) => void handleUpdateResourceAgentKeys(table, row.id, next)}
          />
        </div>
      </div>
    );
  };

  return (
    <div dir="rtl" className="space-y-4">
      {showHeroCard && agentDef ? (
        <AiAgentHeroCard
          agentKey={agentKey}
          titleFa={agentMeta?.titleFa || agentDef.titleFa}
          subtitleFa={agentMeta?.subtitleFa || agentDef.subtitleFa}
          descriptionFa={agentMeta?.descriptionFa || agentDef.descriptionFa}
          badgeColor={agentMeta?.badgeColor || agentDef.badgeColor}
          isWorking={Boolean(agentMeta?.isWorking)}
          orgEnabled={agentMeta?.orgEnabled !== false}
          planAllowed={agentMeta?.planAllowed !== false}
          canChat={Boolean(agentMeta?.canChat ?? true) && Boolean(onOpenChatPage)}
          onQuickPrompt={
            onOpenChatPage
              ? (prompt) => onOpenChatPage(agentKey, toneStyle, prompt)
              : undefined
          }
        />
      ) : null}

      {loading ? (
        <div className="flex justify-center py-10">
          <Spin />
        </div>
      ) : (
        <div className="space-y-4">
          {!effectiveCanEdit ? (
            <Alert
              type="info"
              showIcon
              message="حالت مشاهده دستورات ایجنت"
              description="شما دستورات و منابع فعال این ایجنت را مشاهده می‌کنید؛ برای ویرایش نیاز به مجوز تنظیم ایجنت دارید."
            />
          ) : null}

          {/* بخش ۱: لحن و دستورات کلی */}
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/20 p-3.5 dark:border-indigo-500/20 dark:bg-indigo-950/15 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
              <FileTextOutlined className="text-indigo-600" />
              لحن و دستور اختصاصی کلی مدیر برای {agentDef?.shortTitleFa || 'این ایجنت'}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
                <span>لحن پیش‌فرض پاسخ‌گویی</span>
                <Select
                  className="w-full"
                  disabled={!effectiveCanEdit}
                  value={toneStyle}
                  onChange={(value) => {
                    setDirty(true);
                    setToneStyle(value as AgentToneStyle);
                  }}
                  options={AGENT_TONE_STYLES.map((item) => ({
                    value: item.value,
                    label: `${item.labelFa} — ${item.descriptionFa}`,
                  }))}
                />
              </label>

              {toneStyle === 'custom' ? (
                <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <span>توضیح لحن سفارشی</span>
                  <Input
                    disabled={!effectiveCanEdit}
                    value={customToneNotes}
                    placeholder="مثلاً: همیشه کوتاه، مودبانه و بدون اصطلاحات فنی پاسخ بده..."
                    onChange={(e) => {
                      setDirty(true);
                      setCustomToneNotes(e.target.value);
                    }}
                  />
                </label>
              ) : null}
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
              <span>دستور اختصاصی کلی (در همه مکالمات و اجراها اعمال می‌شود)</span>
              <Input.TextArea
                rows={3}
                disabled={!effectiveCanEdit}
                value={customInstructions}
                placeholder="قوانین کلی، خط قرمزها، اولویت‌ها یا نحوه برخوردی که این ایجنت همیشه باید رعایت کند..."
                onChange={(e) => {
                  setDirty(true);
                  setCustomInstructions(e.target.value);
                }}
              />
            </label>
          </div>

          {/* بخش ۲: دستورات موضوعی و تخصصی (پشت‌پرده قابل ویرایش + موضوعات جدید مدیر) */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-white/10 dark:bg-white/[0.02] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  دستورات موضوعی و تخصصی ایجنت
                </div>
                <Text type="secondary" className="text-[11px]">
                  دستورات کاریِ پس‌زمینه (مثل گزارش‌ساز، استعلام قیمت، تقویم محتوایی و...) اینجا قابل مشاهده و ویرایش است و می‌توانید موضوعات تازه اضافه کنید.
                </Text>
              </div>
              {effectiveCanEdit ? (
                <Button
                  size="small"
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={handleAddCustomTopic}
                  disabled={skillOverrides.length >= 40}
                >
                  افزودن دستور موضوعی
                </Button>
              ) : null}
            </div>

            <Collapse
              size="small"
              activeKey={expandedTopicKeys}
              onChange={(keys) => setExpandedTopicKeys(Array.isArray(keys) ? keys : [String(keys)])}
              items={mergedTopics.map((topic) => {
                const isCustom = topic.id.startsWith('custom_');
                const builtIn = builtInSkillMap.get(topic.id);
                const hasOverride = overrideMap.has(topic.id);
                return {
                  key: topic.id,
                  label: (
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-xs text-slate-800 dark:text-slate-100">
                          {topic.title || 'دستور موضوعی جدید'}
                        </span>
                        {isCustom ? (
                          <Tag color="purple" className="!m-0 text-[10px]">اختصاصی مدیر</Tag>
                        ) : hasOverride ? (
                          <Tag color="blue" className="!m-0 text-[10px]">ویرایش‌شده</Tag>
                        ) : (
                          <Tag className="!m-0 text-[10px]">پیش‌فرض سیستم</Tag>
                        )}
                        {!topic.enabled ? <Tag color="default" className="!m-0 text-[10px]">خاموش</Tag> : null}
                      </div>
                      <span
                        className="inline-flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Switch
                          size="small"
                          disabled={!effectiveCanEdit}
                          checked={topic.enabled}
                          aria-label={`وضعیت دستور ${topic.title || 'موضوعی'}`}
                          onChange={(checked) => upsertTopicOverride({ ...topic, enabled: checked })}
                        />
                      </span>
                    </div>
                  ),
                  children: (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <label className="block space-y-1 text-xs">
                          <span className="text-slate-600 dark:text-slate-300">عنوان موضوع</span>
                          <Input
                            size="small"
                            maxLength={80}
                            disabled={!effectiveCanEdit}
                            value={topic.title}
                            placeholder="مثلاً: دستورات اینستاگرام یا تقویم محتوایی"
                            onChange={(e) => upsertTopicOverride({ ...topic, title: e.target.value })}
                          />
                        </label>

                        <label className="block space-y-1 text-xs">
                          <span className="text-slate-600 dark:text-slate-300">نمونه درخواست / کلیدواژه</span>
                          <Select<string[]>
                            size="small"
                            mode="tags"
                            tokenSeparators={[',', '،']}
                            className="w-full"
                            disabled={!effectiveCanEdit}
                            value={topic.triggers}
                            maxCount={12}
                            placeholder="کلمات کلیدی مرتبط را بنویسید"
                            onChange={(triggers) => upsertTopicOverride({
                              ...topic,
                              triggers: triggers.map((t) => String(t).slice(0, 55)),
                            })}
                          />
                        </label>
                      </div>

                      <label className="block space-y-1 text-xs">
                        <span className="text-slate-600 dark:text-slate-300">متن دستور به ایجنت در این موضوع</span>
                        <Input.TextArea
                          rows={3}
                          maxLength={1400}
                          disabled={!effectiveCanEdit}
                          value={topic.instructions}
                          placeholder="دقیقاً توضیح دهید ایجنت در این موضوع چه کارهایی انجام دهد یا چه نکاتی را رعایت کند..."
                          onChange={(e) => upsertTopicOverride({ ...topic, instructions: e.target.value })}
                        />
                      </label>

                      {builtIn?.technicalContract ? (
                        <div className="flex items-start gap-1.5 rounded-lg border border-amber-200/70 bg-amber-50/50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-500/20 dark:bg-amber-950/20 dark:text-amber-200">
                          <LockOutlined className="mt-0.5 shrink-0" />
                          <span>
                            قیود فنی و نام ابزارهای سیستمی این مهارت به‌صورت خودکار در سرور محافظت می‌شوند و با ویرایش متن بالا مختل نمی‌شوند.
                          </span>
                        </div>
                      ) : null}

                      {effectiveCanEdit && hasOverride ? (
                        <div className="flex justify-end">
                          <Button
                            size="small"
                            danger={isCustom}
                            icon={isCustom ? <DeleteOutlined /> : <UndoOutlined />}
                            onClick={() => handleRemoveOrResetTopic(topic.id)}
                          >
                            {isCustom ? 'حذف دستور موضوعی' : 'بازگشت به پیش‌فرض سیستم'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ),
                };
              })}
            />

            {agentKey === 'instagrammer' ? (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-white/10 dark:bg-white/[0.03] space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  دستورالعمل تولید محتوا و سئوی محصولات سایت
                </span>
                <Input.TextArea
                  rows={2}
                  maxLength={4000}
                  disabled={!effectiveCanEdit}
                  value={productSeoGuidelines}
                  placeholder="قوانین تولید و بهینه‌سازی توضیحات محصولات فروشگاه سایت..."
                  onChange={(e) => {
                    setDirty(true);
                    setProductSeoGuidelines(e.target.value);
                  }}
                />
              </div>
            ) : null}

            {agentKey === 'customer_response' && customerChannelFields.length > 0 ? (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-white/10 dark:bg-white/[0.03] space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  دستورات موضوعی کانال‌های پاسخگویی به مشتری
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {customerChannelFields.map(([fieldKey, label]) => (
                    <label key={fieldKey} className="block space-y-1 text-xs">
                      <span className="text-slate-600 dark:text-slate-300">{label}</span>
                      <Input.TextArea
                        rows={2}
                        maxLength={CUSTOMER_CHANNEL_INSTRUCTION_LIMIT}
                        disabled={!effectiveCanEdit}
                        value={channelInstructions[fieldKey]}
                        onChange={(e) => {
                          setDirty(true);
                          setChannelInstructions((prev) => ({
                            ...prev,
                            [fieldKey]: e.target.value,
                          }));
                        }}
                      />
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {!hideBottomSaveButton && effectiveCanEdit ? (
              <div className="flex justify-end pt-1">
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  onClick={() => void handleSave()}
                >
                  ذخیره دستورات ایجنت
                </Button>
              </div>
            ) : null}
          </div>

          {agentKeysColumnMissing ? (
            <Alert
              type="warning"
              showIcon
              message="همگام‌سازی اختصاصی اسناد در انتظار اجرای به‌روزرسانی دیتابیس"
              description="تا پیش از اجرای فایل مایگریشن ۶۵۹، تمام دستورالعمل‌ها و اسناد فعال هوش مصنوعی به‌صورت مشترک برای همه ایجنت‌ها نمایش داده می‌شوند."
            />
          ) : null}

          {/* بخش ۳: دستورالعمل‌های اصلی متصل به ماژول دستورالعمل‌ها */}
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/20 p-3.5 dark:border-emerald-500/20 dark:bg-emerald-950/15 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <CheckCircleOutlined className="text-emerald-600" />
                  دستورالعمل‌های اصلی این ایجنت (همگام با ماژول دستورالعمل‌ها)
                </div>
                <Text type="secondary" className="text-[11px]">
                  هر تغییری اینجا ثبت شود بلافاصله در ماژول دستورالعمل‌ها هم اعمال می‌شود و برعکس.
                </Text>
              </div>
              <Space size={6}>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={resourcesLoading}
                  onClick={() => void loadResources()}
                />
                <Button size="small" onClick={() => openPage('/instructions')}>
                  باز کردن دستورالعمل‌ها
                </Button>
              </Space>
            </div>

            {effectiveCanEdit && !agentKeysColumnMissing && attachableInstructions.length > 0 ? (
              <Select<string>
                size="small"
                showSearch
                allowClear
                value={undefined}
                className="w-full"
                optionFilterProp="label"
                placeholder="+ افزودن یک دستورالعمل موجود به فهرست اختصاصی این ایجنت..."
                options={attachableInstructions.map((item) => ({
                  value: item.id,
                  label: `${item.name}${normalizeAgentKeyList(item.ai_agent_keys).length === 0 ? ' (اکنون مشترک همگانی)' : ''}`,
                }))}
                onChange={(selectedId) => {
                  if (selectedId) void handleAttachToCurrentAgent('instructions', selectedId);
                }}
              />
            ) : null}

            {scopedInstructions.length === 0 && sharedInstructions.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="دستورالعمل فعالی با گزینه «در اختیار هوش مصنوعی» ثبت نشده است."
              />
            ) : (
              <div className="space-y-2.5">
                {scopedInstructions.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      اختصاصی برای {agentDef?.shortTitleFa} ({scopedInstructions.length.toLocaleString('fa-IR')})
                    </div>
                    {scopedInstructions.map((row) => renderScopeResourceRow('instructions', row, false))}
                  </div>
                ) : null}

                {sharedInstructions.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      دستورالعمل‌های مشترک همه ایجنت‌ها ({sharedInstructions.length.toLocaleString('fa-IR')})
                    </div>
                    {sharedInstructions.map((row) => renderScopeResourceRow('instructions', row, true))}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* بخش ۴: دانش سازمانی متصل به ماژول دانش سازمان */}
          <div className="rounded-xl border border-sky-200/80 bg-sky-50/20 p-3.5 dark:border-sky-500/20 dark:bg-sky-950/15 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <BookOutlined className="text-sky-600" />
                  دانش سازمانی این ایجنت (بیزنس پلن، بوم مدل و اسناد)
                </div>
                <Text type="secondary" className="text-[11px]">
                  اسنادی که ایجنت‌هایشان خالی باشد برای همه ایجنت‌ها مشترک هستند و اسناد دارای ایجنت منتخب فقط در اختیار همان ایجنت‌ها قرار می‌گیرند.
                </Text>
              </div>
              <Space size={6}>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={resourcesLoading}
                  onClick={() => void loadResources()}
                />
                <Button size="small" onClick={() => openPage('/org-knowledge')}>
                  مدیریت دانش سازمان
                </Button>
              </Space>
            </div>

            {agentKey === 'customer_response' ? (
              <Alert
                type="info"
                showIcon
                message="نکته امنیتی پاسخ به مشتری بیرونی"
                description="در پاسخ خودکار به مشتریان در کانال‌های عمومی، تنها اسنادی بیان می‌شوند که صریحاً در فهرست «منابع مجاز برای پاسخ به مشتری» انتخاب شده باشند تا اسناد داخلی مثل بیزنس پلن فاش نشوند."
              />
            ) : null}

            {effectiveCanEdit && !agentKeysColumnMissing && attachableDocs.length > 0 ? (
              <Select<string>
                size="small"
                showSearch
                allowClear
                value={undefined}
                className="w-full"
                optionFilterProp="label"
                placeholder="+ افزودن سند دانش سازمان به فهرست اختصاصی این ایجنت..."
                options={attachableDocs.map((item) => ({
                  value: item.id,
                  label: `${item.title}${normalizeAgentKeyList(item.ai_agent_keys).length === 0 ? ' (اکنون مشترک همگانی)' : ''}`,
                }))}
                onChange={(selectedId) => {
                  if (selectedId) void handleAttachToCurrentAgent('org_documents', selectedId);
                }}
              />
            ) : null}

            {scopedDocs.length === 0 && sharedDocs.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="سند فعالی برای هوش مصنوعی در دانش سازمان ثبت نشده است."
              />
            ) : (
              <div className="space-y-2.5">
                {scopedDocs.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                      اختصاصی برای {agentDef?.shortTitleFa} ({scopedDocs.length.toLocaleString('fa-IR')})
                    </div>
                    {scopedDocs.map((row) => renderScopeResourceRow('org_documents', row, false))}
                  </div>
                ) : null}

                {sharedDocs.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      اسناد مشترک همه ایجنت‌ها ({sharedDocs.length.toLocaleString('fa-IR')})
                    </div>
                    {sharedDocs.map((row) => renderScopeResourceRow('org_documents', row, true))}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AiAgentInstructionsPanel;
