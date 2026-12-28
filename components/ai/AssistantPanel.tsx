import {useAiConversationRead} from '../../hooks/useAiConversationRead';
import {aiMessageUpdateBus} from '../../utils/communicationRealtimeBus';
import {isCompletedAiResponse} from '../../utils/aiNotifications';
import {useOptionalNotificationRuntime} from '../notifications/NotificationRuntimeProvider';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { App, Avatar, Button, Checkbox, Drawer, Empty, Input, Modal, Popconfirm, Popover, Progress, Space, Spin, Tag, Tooltip } from 'antd';
import { Actions, XProvider } from '@ant-design/x';
import { CheckOutlined, CloseOutlined, LoadingOutlined, PlusOutlined, CopyOutlined, DeleteOutlined, DislikeFilled, DislikeOutlined, EditOutlined, FileTextOutlined, ForwardOutlined, GlobalOutlined, LikeFilled, LikeOutlined, MenuOutlined, PictureOutlined, BulbOutlined, RedoOutlined, SafetyCertificateOutlined, ShareAltOutlined, SoundOutlined, UserAddOutlined, UserOutlined, VideoCameraOutlined, WarningOutlined } from '@ant-design/icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from '../../supabaseClient';
import { MODULES } from '../../moduleRegistry';
import { AI_CONTEXT_EVENT, type AssistantContext } from '../../utils/aiAssistantEvents';
import AiSparkleIcon from './AiSparkleIcon';
import { AI_INSTRUCTIONS_DOCUMENT_TYPE, isAiInstructionsConfigured } from '../../utils/aiKnowledge';
import { toFaErrorMessage } from '../../utils/errorMessageFa';
import { narrowProcessGuideContext } from '../../utils/processGuideContext';
import { fetchSessionBootstrap } from '../../utils/sessionCache';
import { deleteAiThreadDraft, getAiDraftScope, hasAiDraftConversation, readAiDraftConversation, rememberAiDraftConversation, useAiComposerDraft } from '../../hooks/useAiComposerDraft';
import { fetchRecordReferenceLabels } from '../../utils/recordReference';
import ProfileAvatar from '../common/ProfileAvatar';
import AdaptiveIdentityPicker from '../AdaptiveIdentityPicker';
import type { IdentityOption } from '../../utils/identityDirectory';
import type { RecordedVoice } from './AiVoiceRecorder';
import { withOrganizationClientInfo } from '../../utils/organizationContext';
import { usePersonalAssistantTitle } from '../../hooks/usePersonalAssistantTitle';
import type { AiUploadedFilePrompt } from './AiFileUploadButton';
import { uploadAiFileAttachments } from '../../utils/aiFileAttachments';
import AiCapabilityComposerActions, { normalizeAiComposerCapabilities, type AiComposerCapability } from './AiCapabilityComposerActions';
import AiComposeModelBar, { resolveEffectiveCapability } from './AiComposeModelBar';
import AiActivityStatus from './AiActivityStatus';
import { getAiAgentLabel, resolveAiAgentId, parseAiAgentActivity, applyAiAgentActivity, type AiAgentActivity } from '../../supabase/functions/_shared/ai-agents';
import { joinAiActivityLabels } from '../../supabase/functions/_shared/ai-activity-details';
import AiGenerationStatusCard, { type AiGenerationKind } from './AiGenerationStatusCard';
import { getAiModelDisplayLabel } from '../../supabase/functions/_shared/ai-provider-catalog';
import AiAudioPlayer from './AiAudioPlayer';
import AiMediaSettingsPopover, { type AiMediaSettings, type AiMediaSourceImage } from './AiMediaSettingsPopover';
import { resolveAiAttachmentUrl } from './AiMessageAttachmentPreview';
import { blobToBase64 } from '../../utils/blobBase64';
import { buildAiRecordCreationSchema, buildAiRecordModuleOptions } from '../../utils/aiRecordCreation';
import { hasAiStructuredAction } from '../../supabase/functions/_shared/ai-record-contract';
import { scheduleOverlayLockRelease } from '../../utils/overlayLocks';
import AiMessageComposer from './AiMessageComposer';
import { buildSmartAiThreadTitle } from '../../utils/aiThreadTitle';
import { resolveModalPopupContainer } from '../../utils/popupContainer';
import { useCurrencyConfig, type CurrencyConfig } from '../../utils/currency';
import { formatAiCurrencyFromIrt } from '../../utils/aiCurrency';
import MessageAttachmentGallery from '../messaging/MessageAttachmentGallery';
import { extractAiMessageAttachments, normalizeAiMessageText } from '../../utils/aiMessageParts';
import ComposerAttachmentChips, { type ComposerAttachmentChipItem } from '../common/ComposerAttachmentChips';
import AiMessageRenderer from './AiMessageRenderer';
import { type AiRecordMutationDraft } from './AiRecordMutationApprovalCard';
import AiRecordMutationApprovalCard from './AiRecordMutationApprovalCard';
import AiRecordResultCard from './AiRecordResultCard';
import { removeAiAttachmentCaptions } from '../../utils/aiMessageParts';
import { normalizeIntakeAttachments } from '../../supabase/functions/_shared/ai-intake-attachments';
import AiQuestionCard, { type AiQuestionForm } from './AiQuestionCard';
import { normalizeAiQuestions, presentAiQuestionResponse } from '../../supabase/functions/_shared/ai-questions';
import AiProcessOperationApprovalCard from './AiProcessOperationApprovalCard';
import AiAgentTaskApprovalCard from './AiAgentTaskApprovalCard';
import AiReportCard from './AiReportCard';
import AiReportDefinitionApprovalCard from './AiReportDefinitionApprovalCard';
import AiWorkflowApprovalCard from './AiWorkflowApprovalCard';
import AiTaskChecklistCard, { type AiTaskChecklistItem } from './AiTaskChecklistCard';
import {
  AI_AGENT_CATALOG,
  buildAgentAccessMapFromOverviewAgents,
  getAgentDefinition,
  normalizeSelectedAgents,
  resolveClientAgentAccess,
  type AgentKey,
  type ClientAgentAccessEvaluation,
} from '../../utils/aiAgentCatalog';
import { AiAgentCameoFigure } from './AiAgentIcon';
import AiWelcomeState, { type AiWelcomePromptSelection } from './AiWelcomeState';
import { extractAiSourcesFromMetadata } from './AiSourcesCard';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: any;
  metadata?: Record<string, any> | null;
  created_at?: string | null;
  provider?: string | null;
  model?: string | null;
};

type AiBundleInput =
  | { id: string; type: 'file' | 'image' | 'audio'; label: string; file: AiUploadedFilePrompt }
  | { id: string; type: 'voice'; label: string; voice: RecordedVoice };

const isAiImageFilePrompt = (file: Pick<AiUploadedFilePrompt, 'fileName' | 'mimeType'>) => {
  const mimeType = String(file?.mimeType || '').toLowerCase();
  const fileName = String(file?.fileName || '').toLowerCase();
  return mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(fileName);
};

const isAiAudioFilePrompt = (file: Pick<AiUploadedFilePrompt, 'fileName' | 'mimeType'>) => {
  const mimeType = String(file?.mimeType || '').toLowerCase();
  const fileName = String(file?.fileName || '').toLowerCase();
  return mimeType.startsWith('audio/') || /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm|opus)$/i.test(fileName);
};

const revokeBundleInputPreviewUrls = (items: AiBundleInput[]) => {
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  items.forEach((item) => {
    if (item.type === 'voice' && item.voice.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(item.voice.previewUrl);
    }
  });
};

const buildBundleMessageAttachments = (items: AiBundleInput[]) => items.map((item) => {
  if (item.type === 'voice') {
    return {
      name: item.voice.filename || 'پیام صوتی',
      url: item.voice.previewUrl || '',
      mimeType: item.voice.mimeType,
      fileType: 'audio',
    };
  }
  const rawData = String(item.file.data || '').trim();
  const mimeType = String(item.file.mimeType || 'application/octet-stream');
  const url = String(item.file.url || '').trim()
    || (rawData ? (rawData.startsWith('data:') ? rawData : `data:${mimeType};base64,${rawData}`) : '');
  return {
    name: item.file.fileName || item.label || 'فایل پیوست',
    url,
    mimeType,
    fileType: item.type === 'image' ? 'image' : item.type === 'audio' ? 'audio' : 'file',
    assetId: item.file.assetId || null,
    entryId: item.file.entryId || null,
    moduleId: item.file.moduleId || null,
    recordId: item.file.recordId || null,
  };
}).filter((attachment) => Boolean(attachment.url));

const DEFAULT_COMPOSER_CAPABILITIES: AiComposerCapability[] = [];
const NON_STREAM_CHAT_CAPABILITIES = new Set([
  'document_analysis',
  'voice_input',
  'voice_output',
  'image_generation',
  'video_generation',
  'document_generation',
  'record_creation',
  'process_operation',
  'pricing_adjustment',
]);

const IMAGE_PROMPT_ONLY_PATTERNS = [
  /(?:پرامپت|prompt|متن|توضیح|دستور).*(?:برای|جهت).*(?:تولید|ساخت|ایجاد).*(?:تصویر|عکس|پوستر|بنر|کاور|image)/i,
  /(?:برای|جهت).*(?:تولید|ساخت|ایجاد).*(?:تصویر|عکس|پوستر|بنر|کاور|image).*(?:پرامپت|prompt|متن|توضیح|دستور).*(?:بنویس|بده|تهیه کن|آماده کن)/i,
  /(?:پرامپت|prompt).*(?:تصویر|عکس|image).*(?:بنویس|بده|تهیه کن|آماده کن)/i,
];

const DIRECT_IMAGE_GENERATION_PATTERNS = [
  /(?:خودت|مستقیماً|مستقیم|همین حالا).*(?:تصویر|عکس|پوستر|بنر|کاور).*(?:بساز|تولید کن|ایجاد کن|طراحی کن)/i,
  /(?:تصویر|عکس|پوستر|بنر|کاور).*(?:را|رو).*(?:بساز|تولید کن|ایجاد کن|طراحی کن)/i,
];

const IMAGE_PROMPT_WORD_PATTERN = /(?:پرامپت|prompt|متن|توضیح|دستور).*(?:تصویر|عکس|پوستر|بنر|کاور|image)|(?:تصویر|عکس|پوستر|بنر|کاور|image).*(?:پرامپت|prompt|متن|توضیح|دستور)/i;

const isImagePromptOnlyRequest = (text: string) => {
  const value = String(text || '').trim();
  const asksForPrompt = IMAGE_PROMPT_ONLY_PATTERNS.some((pattern) => pattern.test(value));
  const explicitDirectGeneration = DIRECT_IMAGE_GENERATION_PATTERNS.some((pattern) => pattern.test(value))
    && !IMAGE_PROMPT_WORD_PATTERN.test(value);
  return asksForPrompt && !explicitDirectGeneration;
};

const buildAiPendingStatusText = (capabilities: string[], fallback = 'در حال فکر کردن...') => {
  const set = new Set((capabilities || []).map((item) => String(item || '').trim()));
  if (set.has('voice_output')) return 'در حال تولید صدا...';
  if (set.has('image_generation')) return 'در حال ساخت تصویر...';
  if (set.has('document_analysis')) return 'در حال تحلیل فایل...';
  if (set.has('legal_assistant')) return 'در حال جستجو و بررسی حقوقی...';
  if (set.has('web_search')) return 'در حال جستجو...';
  if (set.has('deep_reasoning')) return 'در حال فکر کردن...';
  if (set.has('process_operation')) return 'در حال بررسی اقدام فرآیندی...';
  if (set.has('pricing_adjustment')) return 'در حال تحلیل و محاسبه تنظیم قیمت...';
  if (set.has('record_creation')) return 'در حال آماده‌سازی پیش‌نویس رکورد...';
  return fallback;
};

const buildTaskBundlePendingStatusText = (inputs: Array<{ type?: string }>, capabilities: string[]) => {
  const types = (inputs || []).map((item) => String(item?.type || '').trim());
  const imageCount = types.filter((type) => type === 'image').length;
  const voiceCount = types.filter((type) => type === 'voice' || type === 'audio').length;
  const fileCount = types.filter((type) => type === 'file').length;
  const imageLabel = imageCount > 1 ? 'تصاویر' : 'تصویر';
  const voiceLabel = voiceCount > 1 ? 'فایل‌های صوتی' : 'فایل صوتی';
  const fileLabel = fileCount > 1 ? 'اسناد' : 'سند';
  const attachments = joinAiActivityLabels([imageCount ? imageLabel : '', voiceCount ? voiceLabel : '', fileCount ? fileLabel : '']);
  if (attachments) return `در حال بررسی ${attachments}…`;
  return buildAiPendingStatusText(capabilities, 'در حال آماده‌سازی پاسخ…');
};

const GENERATION_PENDING_KINDS = new Set<AiGenerationKind>([
  'image_generation', 'voice_output', 'video_generation', 'document_generation', 'document_analysis',
]);
const getPendingGenerationKind = (item: { metadata?: Record<string, any> | null }): AiGenerationKind | null => {
  const metadata = item?.metadata || {};
  const kind = String(metadata?.kind || '') as AiGenerationKind;
  const recoverableImageTimeout = kind === 'image_generation'
    && (metadata?.status === 'delayed' || metadata?.error === 'image_generation_worker_timeout' || metadata?.error === 'image_generation_delayed');
  if ((!metadata?.pending_status || metadata?.failed) && !recoverableImageTimeout) return null;
  return GENERATION_PENDING_KINDS.has(kind) ? kind : null;
};

const estimateAiMessageTokens = (messages: ChatMessage[]) =>
  Math.ceil((messages || []).reduce((sum, item) => sum + normalizeAiMessageText(item.content).length, 0) / 3.8);

const estimateModelContextLimit = (model?: string | null) => {
  const value = String(model || '').toLowerCase();
  if (value.includes('gemini')) return 1000000;
  if (value.includes('gpt-5') || value.includes('gpt-4.1')) return 128000;
  if (value.includes('gpt-4o') || value.includes('o4') || value.includes('o3')) return 128000;
  if (value.includes('claude')) return 200000;
  return 128000;
};

interface AssistantPanelProps {
  active: boolean;
  initialThreadId?: string | null;
  initialThreadTitle?: string | null;
  initialThreadIsShared?: boolean;
  initialPrompt?: string | null;
  initialInputKind?: string | null;
  initialCapabilities?: AiComposerCapability[] | null;
  initialAgents?: AgentKey[] | null;
  initialRecordCreationTargetModuleId?: string | null;
  initialModelOverride?: string | null;
  initialReasoningOverrides?: Record<string,string>;
  initialMediaSettings?: AiMediaSettings | null;
  initialMediaSourceImages?: AiMediaSourceImage[] | null;
  initialFiles?: Array<(AiUploadedFilePrompt & { message?: string | null })> | null;
  initialFile?: (AiUploadedFilePrompt & { message?: string | null }) | null;
  initialVoipCallLogId?: string | null;
  autoSubmitInitialPrompt?: boolean;
  openCreateActivityFromMessage?: (input: any) => void | Promise<void>;
  onForwardMessage?: (input: any) => void | Promise<void>;
  onThreadDeleted?: (threadId: string) => void;
  onThreadRenamed?: (threadId: string, title: string, thread?: any) => void;
  onThreadUpserted?: (thread: any) => void;
  showThreadListButton?: boolean;
  onOpenThreadList?: () => void;
  threadListExpanded?: boolean;
  onNewConversation?: () => void;
  showAgentInboxBox?: boolean;
}

const parseRouteContext = (pathname: string, search: string): AssistantContext => {
  const parts = pathname.split('/').filter(Boolean);
  const moduleId = parts[0] || null;
  const isKnownModule = moduleId && MODULES[moduleId];
  if (!isKnownModule) {
    return {
      route: `${pathname}${search || ''}`,
      mode: 'page',
      moduleId: null,
      recordId: null,
      visibleRecordIds: [],
      selectedRecordIds: [],
    };
  }

  if (parts.length >= 2 && parts[1] !== 'create') {
    return {
      route: `${pathname}${search || ''}`,
      mode: 'record',
      moduleId,
      recordId: parts[1],
      visibleRecordIds: [],
      selectedRecordIds: [],
    };
  }

  return {
    route: `${pathname}${search || ''}`,
    mode: 'list',
    moduleId,
    recordId: null,
    visibleRecordIds: [],
    selectedRecordIds: [],
  };
};

const buildClientContextKey = (context: AssistantContext) => {
  if (context.intent === 'process_guide' && context.moduleId) {
    const processId = context.selectedProcessId || context.selectedProcessGroupId || 'unknown';
    return `process_guide:${context.moduleId}:${context.recordId || 'page'}:${context.processFieldKey || 'process'}:${processId}`;
  }
  if (context.mode === 'record' && context.moduleId && context.recordId) return `record:${context.moduleId}:${context.recordId}`;
  if (context.route) return `route:${context.route}`;
  if (context.moduleId) return `${context.mode || 'page'}:${context.moduleId}`;
  return 'page:unknown';
};

const getThreadContext = (thread: any): AssistantContext | null => {
  const metadata = thread?.metadata && typeof thread.metadata === 'object' ? thread.metadata : {};
  const stored = metadata?.context && typeof metadata.context === 'object' ? metadata.context : {};
  const moduleId = String(stored?.moduleId || thread?.module_id || metadata?.module_id || '').trim() || null;
  const recordId = String(stored?.recordId || thread?.record_id || metadata?.record_id || '').trim() || null;
  const storedMode = String(stored?.mode || '').trim();
  const mode = recordId
    ? 'record'
    : storedMode === 'list' || storedMode === 'record' || storedMode === 'page'
      ? storedMode
      : moduleId
        ? 'list'
        : 'page';
  const route = String(stored?.route || metadata?.route || '').trim()
    || (moduleId ? (recordId ? `/${moduleId}/${recordId}` : `/${moduleId}`) : '/ai-chat');
  if (!moduleId && mode === 'page' && !route) return null;
  return {
    route,
    mode,
    moduleId,
    recordId,
    visibleRecordIds: Array.isArray(stored?.visibleRecordIds) ? stored.visibleRecordIds.map(String) : [],
    selectedRecordIds: Array.isArray(stored?.selectedRecordIds) ? stored.selectedRecordIds.map(String) : [],
    intent: stored?.intent ? String(stored.intent) : undefined,
    processFieldKey: stored?.processFieldKey ? String(stored.processFieldKey) : null,
    selectedProcessId: stored?.selectedProcessId ? String(stored.selectedProcessId) : null,
    selectedProcessGroupId: stored?.selectedProcessGroupId ? String(stored.selectedProcessGroupId) : null,
    processGuideContext: stored?.processGuideContext && typeof stored.processGuideContext === 'object'
      ? stored.processGuideContext
      : null,
    availableProcesses: Array.isArray(stored?.availableProcesses) ? stored.availableProcesses : [],
  };
};

const PARTIAL_STREAM_NOTICE = 'ادامه پاسخ کامل دریافت نشد، اما متن دریافت‌شده حفظ شد. برای ادامه می‌توانید پیام «ادامه بده» را ارسال کنید.';
const AI_REPLY_TIMEOUT_MESSAGE = 'در زمان مجاز پاسخی از مدل دریافت نشد. با درخواست دیگری یا یک مدل دیگر دوباره امتحان کنید.';

const getAssistantErrorText = (error: any, fallback: string) => {
  const reason = String(error?.finishReason || error?.finish_reason || '');
  const status = Number(error?.status || error?.context?.status);
  const detail = String(error?.message || '');
  return status === 504 || status === 408 || error?.name === 'TimeoutError'
    || /deadline|timeout/.test(reason)
    || /timed?\s*out|timeout|workerrequestcancelled|cancelled by supervisor|wall clock|مهلت .*به پایان|مهلت .*تمام شد/iu.test(detail)
    ? AI_REPLY_TIMEOUT_MESSAGE : toFaErrorMessage(error, fallback);
};

const buildSteeredAssistantPrompt = (previous: string, followUp: string) =>
  `درخواست قبلی کاربر:\n${previous}\n\nدستور جدید کاربر برای هدایت همین درخواست (در صورت تعارض، این دستور اولویت دارد):\n${followUp}`;

const isRecoverableStreamError = (payload: any) => {
  const finishReason = String(payload?.finishReason || payload?.finish_reason || '').trim();
  return payload?.incomplete === true || finishReason === 'length' || finishReason === 'stream_interrupted';
};

const buildRecoverableStreamContent = (currentContent: any, payload: any, fallbackText: string) => {
  const currentText = normalizeAiMessageText(currentContent);
  const partialText = normalizeAiMessageText(payload?.partialContent || payload?.partial_content || payload?.answer);
  const baseText = currentText || partialText;
  if (!baseText) return fallbackText || PARTIAL_STREAM_NOTICE;
  return baseText.includes(PARTIAL_STREAM_NOTICE) ? baseText : `${baseText}\n\n${PARTIAL_STREAM_NOTICE}`;
};

const toFaDateTime = (value?: string | null) => {
  if (!value) return '';
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return '';
  }
};

const formatUsageMetadata = (
  metadata?: Record<string, any> | null,
  orgCurrency?: CurrencyConfig | null,
) => {
  const usageBox = metadata?.usage || metadata;
  const usage = usageBox?.usage || usageBox;
  const parts: string[] = [];
  const totalTokens = usage?.total_tokens ?? usage?.totalTokens ?? usage?.total;
  const promptTokens = usage?.prompt_tokens ?? usage?.input_tokens ?? usage?.promptTokens;
  const completionTokens = usage?.completion_tokens ?? usage?.output_tokens ?? usage?.completionTokens;
  if (totalTokens) parts.push(`${Number(totalTokens).toLocaleString('fa-IR')} توکن`);
  if (!totalTokens && (promptTokens || completionTokens)) {
    parts.push(`${Number(promptTokens || 0).toLocaleString('fa-IR')} ورودی / ${Number(completionTokens || 0).toLocaleString('fa-IR')} خروجی`);
  }

  const billed = usageBox?.customer_billing?.amount_irt
    ?? usageBox?.billing?.billed_amount_irt
    ?? metadata?.customer_billing?.amount_irt
    ?? null;
  const exchangeRateIrt = Number(
    usageBox?.customer_billing?.exchange_rate_irt
    ?? usageBox?.billing?.exchange_rate_irt
    ?? metadata?.customer_billing?.exchange_rate_irt
    ?? 0,
  ) || null;
  if (billed && Number(billed) > 0) {
    parts.push(formatAiCurrencyFromIrt(billed, orgCurrency, orgCurrency, { exchangeRateIrt }));
  }
  return parts.join(' · ');
};

const getGenerationConfirmationTitle = (kind: string) => {
  if (kind === 'image_generation') return 'تایید ساخت تصویر';
  if (kind === 'video_generation') return 'تایید ساخت ویدیو';
  if (kind === 'voice_output') return 'تایید تولید صدا';
  if (kind === 'document_generation') return 'تایید ساخت فایل';
  if (kind === 'deep_reasoning') return 'تایید تفکر عمیق';
  return 'تایید ساخت خروجی';
};

const getGenerationOutputLabel = (kind: string, settings?: AiMediaSettings | null) => {
  if (kind === 'image_generation') return Number(settings?.n || 1) > 1 ? 'تصاویر' : 'تصویر';
  if (kind === 'video_generation') return 'ویدیو';
  if (kind === 'voice_output') return 'فایل صوتی';
  if (kind === 'document_generation') return 'فایل';
  if (kind === 'deep_reasoning') return 'تحلیل عمیق';
  return 'خروجی';
};

const buildGenerationSettingsRows = (kind: string, settings?: AiMediaSettings | null, extra?: Record<string, any>) => {
  const rows: Array<{ label: string; value: string }> = [];
  rows.push({ label: 'تاریخچه گفتگوی فعلی', value: settings?.useConversationHistory === true ? 'استفاده شود' : 'استفاده نشود' });
  if (kind === 'image_generation') {
    rows.push({ label: 'اندازه', value: String(settings?.size || 'خودکار') });
    rows.push({ label: 'کیفیت', value: String(settings?.quality || 'خودکار') });
    rows.push({ label: 'فرمت خروجی', value: String(settings?.imageOutputFormat || 'png').toUpperCase() });
    rows.push({ label: 'تعداد', value: Number(settings?.n || 1).toLocaleString('fa-IR') });
    rows.push({ label: 'اطلاعات سازمان', value: settings?.useOrganizationContext === true ? 'استفاده شود' : 'استفاده نشود' });
    if (extra?.sourceImageCount) rows.push({ label: 'تصویر مبنا', value: `${Number(extra.sourceImageCount).toLocaleString('fa-IR')} تصویر` });
  }
  if (kind === 'video_generation') {
    const videoStyleLabels: Record<string, string> = { cinematic: 'سینمایی', realistic: 'واقع‌گرایانه', animation: 'انیمیشنی', product: 'معرفی محصول' };
    const videoMotionLabels: Record<string, string> = { gentle: 'ملایم', dynamic: 'پویا', static: 'ثابت' };
    const videoCameraLabels: Record<string, string> = { auto: 'انتخاب خودکار', close_up: 'نمای نزدیک', wide: 'نمای باز', tracking: 'دنبال‌کننده' };
    rows.push({ label: 'ابعاد', value: String(settings?.size || 'پیش‌فرض') });
    rows.push({ label: 'مدت', value: settings?.seconds ? `${Number(settings.seconds).toLocaleString('fa-IR')} ثانیه` : 'پیش‌فرض' });
    rows.push({ label: 'کیفیت', value: settings?.videoQuality === 'high' ? 'بالاتر' : 'استاندارد' });
    if (settings?.videoStyle) rows.push({ label: 'سبک', value: videoStyleLabels[String(settings.videoStyle)] || String(settings.videoStyle) });
    if (settings?.videoMotion) rows.push({ label: 'حرکت', value: videoMotionLabels[String(settings.videoMotion)] || String(settings.videoMotion) });
    if (settings?.videoCamera) rows.push({ label: 'دوربین', value: videoCameraLabels[String(settings.videoCamera)] || String(settings.videoCamera) });
    if (extra?.sourceImageCount) rows.push({ label: 'تصویر مبنا', value: `${Number(extra.sourceImageCount).toLocaleString('fa-IR')} تصویر` });
  }
  if (kind === 'voice_output') {
    rows.push({ label: 'صدا', value: String(settings?.voice || 'alloy') });
    rows.push({ label: 'زبان', value: String(settings?.language || 'fa-IR') });
    rows.push({ label: 'فرمت خروجی', value: String(settings?.responseFormat || 'mp3').toUpperCase() });
    rows.push({ label: 'سرعت', value: `${Number(settings?.speed || 1).toLocaleString('fa-IR')}×` });
  }
  if (kind === 'document_generation') {
    rows.push({ label: 'قالب فایل', value: String(extra?.format || settings?.format || 'docx').toUpperCase() });
    if (extra?.bundleInputCount) rows.push({ label: 'ورودی پیوست', value: `${Number(extra.bundleInputCount).toLocaleString('fa-IR')} مورد` });
  }
  if (kind === 'deep_reasoning') {
    rows.push({ label: 'حالت', value: 'تحلیل عمیق مرحله‌ای' });
  }
  return rows;
};

const buildGenerationConfirmationText = (kind: string, prompt: string, rows: Array<{ label: string; value: string }>) => {
  const outputLabel = getGenerationOutputLabel(kind);
  const settingsText = rows.length
    ? rows.map((row) => `- ${row.label}: ${row.value}`).join('\n')
    : '- تنظیمات: پیش‌فرض';
  return [
    `${outputLabel} با دستور زیر ساخته خواهد شد:`,
    `«${String(prompt || '').trim() || 'درخواست کاربر'}»`,
    'تنظیمات:',
    settingsText,
    'آیا تایید می‌کنید؟',
  ].join('\n\n');
};

const buildLocalGenerationConfirmation = (params: {
  kind: 'image_generation' | 'video_generation' | 'voice_output' | 'document_generation' | 'deep_reasoning';
  prompt: string;
  settings?: AiMediaSettings | null;
  confirmBody: Record<string, any>;
  rows?: Array<{ label: string; value: string }>;
}) => {
  const rows = params.rows || buildGenerationSettingsRows(params.kind, params.settings);
  const title = getGenerationConfirmationTitle(params.kind);
  return {
    success: true,
    autoAction: 'confirm_generation',
    answer: buildGenerationConfirmationText(params.kind, params.prompt, rows),
    proposedAction: {
      id: `local-generation-${Date.now()}`,
      actionType: 'confirm_generation',
      title,
      generationKind: params.kind,
      prompt: params.prompt,
      settingsRows: rows,
      confirmBody: params.confirmBody,
    },
  };
};

const buildPendingActionRevisionPrompt = (pendingAction: any, text: string) => {
  if (pendingAction?.actionType === 'agent_task_batch') return [
    'این پیش‌نویس‌های کار خودکار را با حفظ اطلاعات قبلی طبق اصلاح کاربر دوباره با prepare_agent_task آماده کن. هیچ کاری هنوز تأیید نشده است.',
    JSON.stringify(pendingAction.actions.map((item: any) => item.payload)), text,
  ].join('\n');
  if (pendingAction?.actionType === 'manage_agent_task') return [
    'کاربر می‌خواهد همین پیش‌نویس کار خودکار را اصلاح کند؛ اطلاعات قبلی را حفظ و فقط اصلاح درخواست‌شده را اعمال کن. دوباره با prepare_agent_task کارت آماده کن.',
    JSON.stringify(pendingAction.payload), 'اصلاح کاربر:', text,
  ].join('\n');
  if (pendingAction?.actionType === 'manage_report_definition') return [
    'کاربر می‌خواهد همین پیش‌نویس گزارش‌ساز را اصلاح کند؛ اطلاعات قبلی را حفظ و فقط اصلاح درخواست‌شده را اعمال کن. دوباره با prepare_report_definition کارت آماده کن.',
    JSON.stringify(pendingAction.payload), 'اصلاح کاربر:', text,
  ].join('\n');
  if (pendingAction?.actionType === 'manage_workflow') return [
    'کاربر می‌خواهد همین پیش‌نویس گردش‌کار را اصلاح کند؛ اطلاعات قبلی را حفظ و فقط اصلاح درخواست‌شده را اعمال کن. دوباره با prepare_workflow کارت آماده کن.',
    JSON.stringify(pendingAction.payload), 'اصلاح کاربر:', text,
  ].join('\n');
  const proposedPayload = pendingAction?.proposedPayload || pendingAction?.proposed_payload || {};
  const payload = proposedPayload?.payload && typeof proposedPayload.payload === 'object' ? proposedPayload.payload : {};
  const records = Array.isArray(proposedPayload?.records) && proposedPayload.records.length
    ? proposedPayload.records
    : [{ fields: payload }];
  const moduleLabel = String(pendingAction?.title || proposedPayload?.module_label || '').trim();
  if (!records.some((record: any) => Object.keys(record?.fields || {}).length > 0)) return text;
  const isUpdate = String(pendingAction?.actionType || '') === 'update_record_from_prompt';
  return [
    `کاربر می‌خواهد پیش‌نویس ${isUpdate ? 'ویرایش' : 'ساخت'} رکورد قبلی را اصلاح یا تکمیل کند.`,
    moduleLabel ? `نوع رکورد: ${moduleLabel}` : '',
    'پیش‌نویس قبلی:',
    JSON.stringify(records),
    '',
    'توضیح جدید کاربر:',
    text,
    '',
    `با حفظ اطلاعات قبلی، فقط موارد جدید یا اصلاح‌شده را اعمال کن و دوباره پیش‌نویس تایید ${isUpdate ? 'ویرایش' : 'ساخت'} بساز.`,
  ].filter(Boolean).join('\n');
};

const normalizeInitialCapabilities = (items?: AiComposerCapability[] | null) => {
  return normalizeAiComposerCapabilities(items || []);
};

const AssistantPanel: React.FC<AssistantPanelProps> = ({
  active,
  initialThreadId,
  initialThreadTitle,
  initialThreadIsShared = false,
  initialPrompt,
  initialInputKind,
  initialCapabilities,
  initialAgents,
  initialRecordCreationTargetModuleId,
  initialModelOverride,
  initialReasoningOverrides,
  initialMediaSettings,
  initialMediaSourceImages,
  initialFiles,
  initialFile,
  initialVoipCallLogId,
  autoSubmitInitialPrompt = false,
  openCreateActivityFromMessage,
  onForwardMessage,
  onThreadDeleted,
  onThreadRenamed,
  onThreadUpserted,
  showThreadListButton = false,
  onOpenThreadList,
  threadListExpanded,
  onNewConversation,
  showAgentInboxBox = false,
}) => {
  const { message } = App.useApp();
  const personalTitle = usePersonalAssistantTitle();
  const orgCurrency = useCurrencyConfig();
  const location = useLocation();
  const navigate = useNavigate();
  const [draftScope, setDraftScope] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadId, setThreadId] = useState<string | null>(() => String(initialThreadId || '').trim() || null);
  const threadIdRef = useRef(threadId);
  const threadLoadSequence = useRef(0);
  threadIdRef.current = threadId;
  const [submitting, setSubmitting] = useState(false);
  const [remoteThreadGenerating, setRemoteThreadGenerating] = useState(false);
  const [stoppingTurn, setStoppingTurn] = useState(false);
  const [queuedFollowUp, setQueuedFollowUp] = useState<string | null>(null);
  const [followUpToSend, setFollowUpToSend] = useState<{ text: string; interruptedText?: string; scope: string } | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const notificationRuntime=useOptionalNotificationRuntime();
  const lastNotificationFetchRef=useRef('');
  useAiConversationRead(threadId,messages,!!active&&!submitting&&!loadingThread);
  useEffect(()=>{
    if(!active||!threadId||submitting)return;
    return aiMessageUpdateBus.subscribe(row=>{
      if(String(row.thread_id||'')!==threadId||!isCompletedAiResponse(row))return;
      const incoming:ChatMessage={id:String(row.id),role:'assistant',content:normalizeAiMessageText(row.content),metadata:row.metadata||{},created_at:row.created_at,provider:row.provider,model:row.model};
      setMessages(current=>[...current.filter(item=>item.id!==incoming.id),incoming].sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))));
    });
  },[active,threadId,submitting]);
  const [deletingThread, setDeletingThread] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [canDeleteThreadMessages, setCanDeleteThreadMessages] = useState(!initialThreadId);
  const deletingThreadRef = useRef(false);
  const [aiKnowledgeConfigured, setAiKnowledgeConfigured] = useState(true);
  const [checkingAiKnowledge, setCheckingAiKnowledge] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [generatingVoiceOutput, setGeneratingVoiceOutput] = useState(false);
  const [generatingVideo, setGeneratingVideo] = useState(false);
  const [generatingDocument, setGeneratingDocument] = useState(false);
  const [recheckingId, setRecheckingId] = useState<string | null>(null);
  const [imageEditSourceUrl, setImageEditSourceUrl] = useState<string | null>(null);
  const [currentUserView, setCurrentUserView] = useState({ name: 'شما', avatarUrl: null as string | null });
  const [capabilityAvailability, setCapabilityAvailability] = useState<Record<string, any>>({});
  const [selectedCapabilities, setSelectedCapabilities] = useState<AiComposerCapability[]>(DEFAULT_COMPOSER_CAPABILITIES);
  const [autoSuggestedCapabilities, setAutoSuggestedCapabilities] = useState<AiComposerCapability[]>([]);
  const [selectedAgents, setSelectedAgents] = useState<AgentKey[]>([]);
  const [agentAccessMap, setAgentAccessMap] = useState<Partial<Record<AgentKey, ClientAgentAccessEvaluation>> | null>(null);
  const [mediaSettings, setMediaSettings] = useState<AiMediaSettings>({});
  const [mediaSourceImages, setMediaSourceImages] = useState<AiMediaSourceImage[]>([]);
  const [bundleInputs, setBundleInputs] = useState<AiBundleInput[]>([]);
  const composerImageSources = useMemo(() => {
    const seen = new Set<string>();
    const candidates = [
      ...mediaSourceImages,
      ...bundleInputs.flatMap((item) => {
        if (item.type !== 'image' || !String(item.file.data || '').trim()) return [];
        return [{
          data: String(item.file.data || ''),
          mimeType: String(item.file.mimeType || 'image/png'),
          filename: String(item.file.fileName || 'image.png'),
        }];
      }),
    ];
    return candidates.flatMap((item) => {
      const data = String(item?.data || '').trim();
      if (!data || seen.has(data)) return [];
      seen.add(data);
      return [{
        data,
        mimeType: String(item?.mimeType || 'image/png'),
        filename: String(item?.filename || 'image.png'),
      }];
    });
  }, [bundleInputs, mediaSourceImages]);
  const bundleInputsRef = useRef<AiBundleInput[]>([]);
  const [contextRecordLabel, setContextRecordLabel] = useState<string | null>(null);
  const [liveContext, setLiveContext] = useState<AssistantContext | null>(null);
  const [threadContext, setThreadContext] = useState<AssistantContext | null>(null);
  const [pendingProcessSelectionId, setPendingProcessSelectionId] = useState<string | null>(null);
  const [recordCreationTargetModuleId, setRecordCreationTargetModuleId] = useState<string | null>(null);
  const [processOperationMode, setProcessOperationMode] = useState(false);
  const [pendingAiAction, setPendingAiAction] = useState<any | null>(null);
  const [animatedReceiptId, setAnimatedReceiptId] = useState<string | null>(null);
  const [confirmingAiAction, setConfirmingAiAction] = useState(false);
  const [rememberGenerationPreference, setRememberGenerationPreference] = useState(false);
  const [skipGenerationConfirmationByKind, setSkipGenerationConfirmationByKind] = useState<Record<string, boolean>>({});
  const [modelOverrides, setModelOverrides] = useState<Record<string, string>>({});
  const [reasoningOverrides,setReasoningOverrides]=useState<Record<string,string>>(initialReasoningOverrides || {});
  const changeReasoning=useCallback((effort:string | null,model:string) => {
    setReasoningOverrides(previous => { const next={ ...previous };if (effort) next[model]=effort;else delete next[model];return next; });
  },[]);
  const initialTitle = String(initialThreadTitle || '').trim() || 'گفتگوی هوش مصنوعی';
  const [threadTitle, setThreadTitle] = useState(initialTitle);
  const [editingThreadTitle, setEditingThreadTitle] = useState(false);
  const [draftThreadTitle, setDraftThreadTitle] = useState(initialTitle);
  const [renamingThread, setRenamingThread] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharingThread, setSharingThread] = useState(false);
  const [sharedIdentityTokens, setSharedIdentityTokens] = useState<string[]>([]);
  const [threadIsShared, setThreadIsShared] = useState(initialThreadIsShared);
  const [threadListOpen, setThreadListOpen] = useState(false);
  const [drawerThreads, setDrawerThreads] = useState<any[]>([]);
  const [drawerThreadsLoading, setDrawerThreadsLoading] = useState(false);
  const [messageFeedback, setMessageFeedback] = useState<Record<string, 'like' | 'dislike'>>({});
  const renamingThreadRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const messageContentRef = useRef<HTMLDivElement | null>(null);
  const positionedThreadRef = useRef<string | null>(null);
  const shouldStickToBottomRef = useRef(true);
  const activeTurnRef = useRef<{ controller: AbortController; text: string } | null>(null);
  const autoSubmittedInitialPromptRef = useRef('');
  const autoSubmittedInitialBundleRef = useRef('');
  const initializedPanelSessionRef = useRef<string | null>(null);
  const modelOverrideRef = useRef<string | null>(null);
  const composerPreferencesRef = useRef<Record<string, any>>({});
  const restoredRecordThreadScopeRef = useRef('');
  const appliedInitialPromptRef = useRef('');
  const normalizedInitialThreadId = String(initialThreadId || '').trim() || null;
  const normalizedInitialInputKind = String(initialInputKind || 'text').trim() || 'text';

  useEffect(() => {
    bundleInputsRef.current = bundleInputs;
  }, [bundleInputs]);

  useEffect(() => () => {
    revokeBundleInputPreviewUrls(bundleInputsRef.current);
  }, []);

  const applyThreadTitleFromResponse = useCallback((payload: any, fallbackPrompt?: string) => {
    const nextThreadId = String(payload?.threadId || payload?.thread?.id || '').trim();
    const nextTitle = String(payload?.threadTitle || payload?.thread?.title || '').trim()
      || (!threadId && fallbackPrompt ? buildSmartAiThreadTitle(fallbackPrompt) : '');
    if (!nextTitle) return;
    setThreadTitle(nextTitle);
    setDraftThreadTitle(nextTitle);
    if (nextThreadId) onThreadUpserted?.({
      ...(payload?.thread && typeof payload.thread === 'object' ? payload.thread : {}),
      id: nextThreadId,
      title: nextTitle,
      module_id: payload?.thread?.module_id || null,
      record_id: payload?.thread?.record_id || null,
      updated_at: payload?.thread?.updated_at || new Date().toISOString(),
    });
    if (nextThreadId) onThreadRenamed?.(nextThreadId, nextTitle, payload?.thread || { id: nextThreadId, title: nextTitle });
  }, [onThreadRenamed, onThreadUpserted, threadId]);

  const sanitizeMediaSourceImagesForPreferences = useCallback((items: AiMediaSourceImage[]) => (
    (Array.isArray(items) ? items : [])
      .slice(0, 4)
      .map((item) => ({
        data: String(item?.data || '').trim(),
        mimeType: String(item?.mimeType || 'image/png').trim() || 'image/png',
        filename: String(item?.filename || '').trim() || undefined,
        previewUrl: String(item?.previewUrl || '').trim(),
      }))
      .filter((item) => item.data)
  ), []);

  const effectiveAgents = useMemo(
    () => (selectedCapabilities.includes('free_chat') ? [] : normalizeSelectedAgents(selectedAgents)),
    [selectedAgents, selectedCapabilities],
  );

  const buildComposerPreferences = useCallback(() => ({
    selectedCapabilities,
    selectedAgents: effectiveAgents,
    mediaSettings,
    mediaSourceImages: sanitizeMediaSourceImagesForPreferences(mediaSourceImages),
    recordCreationTargetModuleId,
    processOperationMode,
    modelOverrides,
    reasoningOverrides,
    skipGenerationConfirmationByKind,
    currentModelOverride: modelOverrideRef.current || null,
  }), [effectiveAgents, mediaSettings, mediaSourceImages, modelOverrides,reasoningOverrides, processOperationMode, recordCreationTargetModuleId, sanitizeMediaSourceImagesForPreferences, selectedCapabilities, skipGenerationConfirmationByKind]);

  useEffect(() => {
    composerPreferencesRef.current = buildComposerPreferences();
  }, [buildComposerPreferences]);

  const applyComposerPreferences = useCallback((raw: any, options: { preferCurrentInitial?: boolean } = {}) => {
    const prefs = raw && typeof raw === 'object' ? raw : {};
    const preferenceCapabilities = Array.isArray(prefs.selectedCapabilities)
      ? normalizeInitialCapabilities(prefs.selectedCapabilities)
      : null;
    if (Array.isArray(prefs.selectedCapabilities)) {
      const nextCapabilities = preferenceCapabilities || [];
      if (nextCapabilities.length || !options.preferCurrentInitial) {
        setSelectedCapabilities(nextCapabilities);
        setProcessOperationMode(nextCapabilities.includes('process_operation'));
      }
    }
    if (Array.isArray(prefs.selectedAgents)) {
      const nextAgents = normalizeSelectedAgents(prefs.selectedAgents);
      if (nextAgents.length || !options.preferCurrentInitial) {
        setSelectedAgents(nextAgents);
      }
    }
    if (Object.prototype.hasOwnProperty.call(prefs, 'processOperationMode') && !Array.isArray(prefs.selectedCapabilities)) {
      setProcessOperationMode(prefs.processOperationMode === true);
    }
    if (prefs.mediaSettings && typeof prefs.mediaSettings === 'object') {
      setMediaSettings(prefs.mediaSettings as AiMediaSettings);
    }
    if (Array.isArray(prefs.mediaSourceImages)) {
      setMediaSourceImages(sanitizeMediaSourceImagesForPreferences(prefs.mediaSourceImages as AiMediaSourceImage[]));
    }
    if (Object.prototype.hasOwnProperty.call(prefs, 'recordCreationTargetModuleId')) {
      setRecordCreationTargetModuleId(String(prefs.recordCreationTargetModuleId || '').trim() || null);
    }
    const loadedOverrides = prefs.modelOverrides && typeof prefs.modelOverrides === 'object'
      ? Object.fromEntries(Object.entries(prefs.modelOverrides)
        .map(([key, value]) => [String(key), String(value || '').trim()])
        .filter(([, value]) => value))
      : {};
    if (prefs.modelOverrides && typeof prefs.modelOverrides === 'object') setModelOverrides(loadedOverrides);
    if (prefs.reasoningOverrides && typeof prefs.reasoningOverrides==='object') setReasoningOverrides(prefs.reasoningOverrides);
    if (Object.prototype.hasOwnProperty.call(prefs, 'currentModelOverride')) {
      modelOverrideRef.current = String(prefs.currentModelOverride || '').trim() || null;
    }
    if (preferenceCapabilities?.includes('free_chat')) {
      setProcessOperationMode(false);
      setRecordCreationTargetModuleId(null);
      setMediaSourceImages([]);
      setSelectedAgents([]);
      setPendingAiAction(null);
    }
    if (prefs.skipGenerationConfirmationByKind && typeof prefs.skipGenerationConfirmationByKind === 'object') {
      setSkipGenerationConfirmationByKind(Object.fromEntries(Object.entries(prefs.skipGenerationConfirmationByKind)
        .map(([key, value]) => [String(key), value === true])
        .filter(([, value]) => value)));
    }
  }, [sanitizeMediaSourceImagesForPreferences]);

  useEffect(() => {
    if (pendingAiAction?.actionType === 'confirm_generation') setRememberGenerationPreference(false);
  }, [pendingAiAction?.id, pendingAiAction?.actionType]);


  useEffect(() => {
    if (active) return undefined;
    return scheduleOverlayLockRelease();
  }, [active]);

  useEffect(() => () => {
    scheduleOverlayLockRelease(0);
  }, []);

  useEffect(() => {
    const handleContextUpdate = (event: Event) => {
      const detail = (event as CustomEvent<AssistantContext>).detail || null;
      if (!detail?.moduleId) return;
      setLiveContext({
        route: detail.route,
        mode: detail.mode || 'list',
        moduleId: detail.moduleId,
        recordId: detail.recordId || null,
        visibleRecordIds: Array.isArray(detail.visibleRecordIds) ? detail.visibleRecordIds : [],
        selectedRecordIds: Array.isArray(detail.selectedRecordIds) ? detail.selectedRecordIds : [],
        intent: detail.intent || undefined,
        processFieldKey: detail.processFieldKey || null,
        selectedProcessId: detail.selectedProcessId || null,
        selectedProcessGroupId: detail.selectedProcessGroupId || null,
        processGuideContext: detail.processGuideContext || null,
        availableProcesses: Array.isArray(detail.availableProcesses) ? detail.availableProcesses : [],
      });
    };
    window.addEventListener(AI_CONTEXT_EVENT, handleContextUpdate as EventListener);
    return () => window.removeEventListener(AI_CONTEXT_EVENT, handleContextUpdate as EventListener);
  }, []);

  const context = useMemo(() => {
    const routeContext = parseRouteContext(location.pathname, location.search);
    const sameRouteContext = !!liveContext
      && liveContext.moduleId === routeContext.moduleId
      && String(liveContext.recordId || '') === String(routeContext.recordId || '');
    if (
      routeContext.mode === 'list'
      && liveContext?.mode === 'list'
      && liveContext.moduleId === routeContext.moduleId
    ) {
      return {
        ...routeContext,
        visibleRecordIds: liveContext.visibleRecordIds || [],
        selectedRecordIds: liveContext.selectedRecordIds || [],
        intent: liveContext.intent,
        processFieldKey: liveContext.processFieldKey || null,
        selectedProcessId: liveContext.selectedProcessId || null,
        selectedProcessGroupId: liveContext.selectedProcessGroupId || null,
        processGuideContext: liveContext.processGuideContext || null,
        availableProcesses: Array.isArray(liveContext.availableProcesses) ? liveContext.availableProcesses : [],
      };
    }
    if (sameRouteContext && liveContext?.intent === 'process_guide') {
      return {
        ...routeContext,
        intent: liveContext.intent,
        processFieldKey: liveContext.processFieldKey || null,
        selectedProcessId: liveContext.selectedProcessId || null,
        selectedProcessGroupId: liveContext.selectedProcessGroupId || null,
        processGuideContext: liveContext.processGuideContext || null,
        availableProcesses: Array.isArray(liveContext.availableProcesses) ? liveContext.availableProcesses : [],
      };
    }
    return routeContext;
  }, [liveContext, location.pathname, location.search]);

  const contextKey = useMemo(() => buildClientContextKey(context), [context]);
  const draftContextKey = location.pathname === '/ai' ? 'route:/ai' : contextKey;
  const [input, setInput] = useAiComposerDraft(draftScope, draftContextKey, threadId);

  const conversationContext = useMemo<AssistantContext>(() => (
    threadId && threadContext ? threadContext : context
  ), [context, threadContext, threadId]);

  useEffect(() => {
    let active = true;
    const moduleId = String(conversationContext.moduleId || '').trim();
    const recordId = String(conversationContext.recordId || '').trim();
    if (conversationContext.mode !== 'record' || !moduleId || !recordId) {
      setContextRecordLabel(null);
      return () => { active = false; };
    }
    fetchRecordReferenceLabels(supabase, [{ moduleId, recordId }])
      .then((labels) => {
        if (!active) return;
        setContextRecordLabel(String(labels[`${moduleId}:${recordId}`] || '').trim() || null);
      })
      .catch(() => {
        if (active) setContextRecordLabel(null);
      });
    return () => { active = false; };
  }, [conversationContext.mode, conversationContext.moduleId, conversationContext.recordId]);

  const contextLabel = useMemo(() => {
    if (!conversationContext.moduleId) return 'گفتگوی آزاد';
    const moduleTitle = MODULES[conversationContext.moduleId]?.titles?.fa || conversationContext.moduleId;
    if (conversationContext.mode === 'record' && conversationContext.recordId) return contextRecordLabel || `رکورد ${moduleTitle}`;
    if (conversationContext.mode === 'list') {
      const selectedCount = conversationContext.selectedRecordIds?.length || 0;
      const visibleCount = conversationContext.visibleRecordIds?.length || 0;
      if (selectedCount > 0) return `${moduleTitle} / ${selectedCount} رکورد انتخاب‌شده`;
      return visibleCount > 0 ? `${moduleTitle} / ${Math.min(visibleCount, 10)} رکورد صفحه` : `${moduleTitle} / لیست`;
    }
    return moduleTitle;
  }, [contextRecordLabel, conversationContext]);

  const processGuideAvailableProcesses = useMemo(
    () => Array.isArray(conversationContext.availableProcesses) ? conversationContext.availableProcesses : [],
    [conversationContext.availableProcesses]
  );

  const selectedProcessId = useMemo(
    () => String(
      conversationContext.selectedProcessId
      || conversationContext.selectedProcessGroupId
      || pendingProcessSelectionId
      || ''
    ).trim() || null,
    [conversationContext.selectedProcessGroupId, conversationContext.selectedProcessId, pendingProcessSelectionId]
  );

  const resolvedProcessGuideContext = useMemo(() => {
    if (conversationContext.intent !== 'process_guide') return null;
    return narrowProcessGuideContext(conversationContext.processGuideContext || null, selectedProcessId);
  }, [conversationContext.intent, conversationContext.processGuideContext, selectedProcessId]);

  const contextWithSelection = useMemo<AssistantContext>(() => {
    if (conversationContext.intent !== 'process_guide') return conversationContext;
    return {
      ...conversationContext,
      selectedProcessId,
      selectedProcessGroupId: selectedProcessId,
      processGuideContext: resolvedProcessGuideContext,
    };
  }, [conversationContext, resolvedProcessGuideContext, selectedProcessId]);

  const fileRecordScope = useMemo(() => ({
    moduleId: contextWithSelection.mode === 'record' ? String(contextWithSelection.moduleId || '').trim() || null : null,
    recordId: contextWithSelection.mode === 'record' ? String(contextWithSelection.recordId || '').trim() || null : null,
  }), [contextWithSelection]);
  const imageMode = selectedCapabilities.includes('image_generation');
  const voiceOutputMode = selectedCapabilities.includes('voice_output');
  const videoMode = selectedCapabilities.includes('video_generation');
  const documentMode = selectedCapabilities.includes('document_generation');
  const activeMediaModelId = imageMode
    ? modelOverrides.image_generation || modelOverrideRef.current
    : videoMode
      ? modelOverrides.video_generation || modelOverrideRef.current
      : voiceOutputMode
        ? modelOverrides.voice_output || modelOverrideRef.current
        : null;
  const workflowCapabilityCount = selectedCapabilities.filter((capability) => (
    capability === 'record_creation'
    || capability === 'process_operation'
    || capability === 'document_generation'
  )).length;
  // Image and video generation consume attached images as provider references,
  // so they must not be diverted into the generic analysis bundle.
  const shouldUseTaskBundle = !imageMode && !videoMode && (bundleInputs.length > 0 || workflowCapabilityCount > 1);
  const handleComposerCapabilitiesChange = useCallback((next: AiComposerCapability[]) => {
    const normalizedNext = normalizeAiComposerCapabilities(next);
    const changesChatMode = normalizedNext.includes('free_chat') !== selectedCapabilities.includes('free_chat');
    setSelectedCapabilities(normalizedNext);
    setAutoSuggestedCapabilities([]);
    if (changesChatMode) {
      setThreadId(null);
      setThreadContext(null);
      setMessages([]);
      setThreadTitle('');
      setDraftThreadTitle('');
      setSelectedAgents([]);
      setBundleInputs((previous) => {
        revokeBundleInputPreviewUrls(previous);
        return [];
      });
    }
    const wantsProcessOperation = normalizedNext.includes('process_operation');
    setProcessOperationMode(wantsProcessOperation);
    if (normalizedNext.includes('free_chat')) setPendingAiAction(null);
    if (!normalizedNext.includes('record_creation')) {
      setRecordCreationTargetModuleId(null);
    }
  }, [selectedCapabilities]);

  const composerSuggestions = useMemo(() => {
    const slashCommands: Array<{
      label: React.ReactNode;
      value: string;
      icon: React.ReactNode;
      extra: React.ReactNode;
      trigger: '/' | '@';
      keywords: string;
    }> = [
      { label: 'تحلیل عمیق', value: 'cap:deep_reasoning', icon: <BulbOutlined />, extra: '/deep', trigger: '/', keywords: 'تحلیل عمیق deep reasoning فکر' },
      { label: 'جستجو در اینترنت', value: 'cap:web_search', icon: <GlobalOutlined />, extra: '/web', trigger: '/', keywords: 'جستجو اینترنت وب web search' },
      { label: 'مشاوره حقوقی', value: 'cap:legal_assistant', icon: <SafetyCertificateOutlined />, extra: '/legal', trigger: '/', keywords: 'حقوقی قرارداد legal' },
      { label: 'ساخت تصویر', value: 'cap:image_generation', icon: <PictureOutlined />, extra: '/image', trigger: '/', keywords: 'تصویر عکس بنر image' },
      { label: 'تولید فایل', value: 'cap:document_generation', icon: <FileTextOutlined />, extra: '/doc', trigger: '/', keywords: 'فایل اکسل ورد پی دی اف document' },
      { label: 'تولید صدا', value: 'cap:voice_output', icon: <SoundOutlined />, extra: '/voice', trigger: '/', keywords: 'صدا صوتی ویس voice' },
      { label: 'ساخت ویدیو', value: 'cap:video_generation', icon: <VideoCameraOutlined />, extra: '/video', trigger: '/', keywords: 'ویدیو کلیپ video' },
      { label: 'ثبت یا ویرایش رکورد', value: 'cap:record_creation', icon: <EditOutlined />, extra: '/record', trigger: '/', keywords: 'ثبت ویرایش رکورد مشتری فاکتور record' },
      { label: 'گفتگوی آزاد', value: 'cap:free_chat', icon: <PlusOutlined />, extra: '/free', trigger: '/', keywords: 'گفتگوی آزاد free chat' },
    ];
    const agentMentions = AI_AGENT_CATALOG.filter((agent) => {
      if (!agentAccessMap) return true;
      const access = agentAccessMap[agent.key];
      return Boolean(access && (access.canView ?? access.canUse) !== false && (access.canChat ?? access.canUse) !== false);
    }).map((agent) => ({
      label: agent.titleFa,
      value: `agent:${agent.key}`,
      icon: <AiAgentCameoFigure agentKey={agent.key} size={16} accentColor={agent.badgeColor} />,
      extra: `@${agent.shortTitleFa || agent.titleFa}`,
      trigger: '@' as const,
      keywords: `${agent.titleFa} ${agent.shortTitleFa || ''} ${agent.key}`,
    }));
    return [...slashCommands, ...agentMentions];
  }, [agentAccessMap]);

  const handleSelectSuggestion = useCallback((selectedValue: string, rawTriggerMatch: string) => {
    if (rawTriggerMatch) {
      setInput((prev) => {
        const text = String(prev || '');
        const idx = text.lastIndexOf(rawTriggerMatch);
        if (idx === -1) return text;
        const prefix = text.slice(0, idx);
        const suffix = text.slice(idx + rawTriggerMatch.length);
        return `${prefix}${suffix}`.replace(/\s{2,}/g, ' ').trimStart();
      });
    }
    if (selectedValue.startsWith('cap:')) {
      const cap = selectedValue.slice(4) as AiComposerCapability;
      const next = cap === 'free_chat'
        ? ['free_chat' as AiComposerCapability]
        : [...selectedCapabilities.filter((c) => c !== 'free_chat' && c !== 'text_chat'), cap];
      handleComposerCapabilitiesChange(next);
      return;
    }
    if (selectedValue.startsWith('agent:')) {
      const agentKey = selectedValue.slice(6) as AgentKey;
      setSelectedAgents((prev) => normalizeSelectedAgents(prev.includes(agentKey) ? prev : [...prev, agentKey]));
    }
  }, [handleComposerCapabilitiesChange, selectedCapabilities]);

  const handleWelcomePromptSelect = useCallback((selection: AiWelcomePromptSelection) => {
    setInput(selection.prompt);
    if (selection.capabilities?.length) {
      const next = [...selectedCapabilities.filter((c) => c !== 'free_chat' && c !== 'text_chat'), ...selection.capabilities];
      handleComposerCapabilitiesChange(next);
    }
  }, [handleComposerCapabilitiesChange, selectedCapabilities]);
  const recordCreationModuleOptions = useMemo(() => buildAiRecordModuleOptions(), []);
  const recordCreationSchema = useMemo(
    () => recordCreationTargetModuleId ? buildAiRecordCreationSchema(recordCreationTargetModuleId) : null,
    [recordCreationTargetModuleId],
  );
  const pendingRecordCreationSchema = useMemo(
    () => ['create_record_from_prompt', 'update_record_from_prompt'].includes(String(pendingAiAction?.actionType || '')) && pendingAiAction?.schema
      ? pendingAiAction.schema
      : null,
    [pendingAiAction],
  );
  const activeRecordCreationSchema = recordCreationSchema || pendingRecordCreationSchema;

  const callAssistant = useCallback(async (body: Record<string, any>, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const requestBody = {
      ...body,
      composerPreferences: body.composerPreferences ?? composerPreferencesRef.current,
    };
    const { data, error } = await supabase.functions.invoke('ai-assistant', { body: requestBody, ...(signal ? { signal } : {}) });
    signal?.throwIfAborted();
    if (error) {
      if (error.context instanceof Response) {
        const failure = await error.context.clone().json().catch(() => null);
        signal?.throwIfAborted();
        const detail = failure?.message || failure?.msg;
        if (detail) throw Object.assign(new Error(String(detail)), { status: error.context.status, payload: failure });
      }
      throw error;
    }
    if (!data?.success) {
      const nextError: any = new Error(String(data?.message || 'درخواست دستیار ناموفق بود.'));
      nextError.payload = data;
      throw nextError;
    }
    return data;
  }, []);

  const copyText = useCallback(async (text: string, label = 'متن') => {
    const value = String(text || '').trim();
    if (!value) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(value);
      message?.success?.(`${label} کپی شد.`);
    } catch {
      message?.error?.('کپی کردن متن ناموفق بود.');
    }
  }, [message]);

  const forwardMessage = useCallback(async (input: any) => {
    if (onForwardMessage) {
      await onForwardMessage(input);
      return;
    }
    const text = String(input?.content || '').trim();
    const attachments = Array.isArray(input?.attachments) ? input.attachments : [];
    if (!text && attachments.length === 0) return;
    navigate('/messages', {
      state: {
        aiForwardMessage: {
          ...input,
          content: text,
          attachments,
        },
      },
    });
  }, [navigate, onForwardMessage]);

  const createActivityFromMessage = useCallback(async (input: any) => {
    if (openCreateActivityFromMessage) {
      await openCreateActivityFromMessage(input);
      return;
    }
    const content = String(input?.content || '').trim();
    if (!content) return;
    const relatedModuleId = contextWithSelection.mode === 'record' ? String(contextWithSelection.moduleId || '').trim() : '';
    const relatedRecordId = contextWithSelection.mode === 'record' ? String(contextWithSelection.recordId || '').trim() : '';
    if (!relatedModuleId || !relatedRecordId) {
      message.info('برای ایجاد فعالیت، گفتگو باید روی صفحه یک رکورد باز باشد.');
      return;
    }
    try {
      const title = content.split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 90) || 'پیگیری پیام هوش مصنوعی';
      const description = [
        `منبع: ${input?.actorName || 'هوش مصنوعی'}`,
        input?.createdAtLabel ? `زمان پیام: ${input.createdAtLabel}` : '',
        '',
        content,
      ].filter(Boolean).join('\n');
      const { error } = await supabase.from('tasks').insert({
        name: title,
        status: 'todo',
        priority: 'medium',
        task_type: 'فعالیت سازمانی',
        related_to_module: relatedModuleId,
        source_record_id: relatedRecordId,
        description,
      });
      if (error) throw error;
      message.success('فعالیت از روی پیام ساخته شد.');
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'ایجاد فعالیت از روی پیام ناموفق بود.'));
    }
  }, [contextWithSelection.mode, contextWithSelection.moduleId, contextWithSelection.recordId, message, openCreateActivityFromMessage]);

  const stopActiveTurn = useCallback(() => {
    const turn = activeTurnRef.current;
    if (!turn || turn.controller.signal.aborted) return;
    setStoppingTurn(true);
    turn.controller.abort();
  }, []);

  const callAssistantStream = useCallback(async (
    body: Record<string, any>,
    handlers: {
      onMeta?: (payload: any) => void;
      onAccepted?: (payload: { threadId: string; userMessageId: string }) => void;
      onActivity?: (payload: unknown) => void;
      onChecklist?: (payload: { items?: AiTaskChecklistItem[] }) => void;
      onDelta?: (text: string) => void;
      onDone?: (payload: any) => void;
      onError?: (payload: any) => void;
    },
    signal: AbortSignal,
  ) => {
    const sessionResult = await supabase.auth.getSession();
    const token = sessionResult.data.session?.access_token;
    if (!token) throw new Error('نشست شما معتبر نیست. دوباره وارد حساب کاربری شوید.');
    signal.throwIfAborted();
    const response = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/ai-assistant`, {
      method: 'POST',
      headers: withOrganizationClientInfo(new Headers({
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      })),
      body: JSON.stringify({ ...body, action: 'chat_stream', composerPreferences: body.composerPreferences ?? composerPreferencesRef.current }),
      signal,
    });
    if (!response.ok) {
      const raw = await response.text();
      const parsed = (() => {
        try { return JSON.parse(raw); } catch { return null; }
      })();
      throw Object.assign(new Error(String(parsed?.message || raw || 'ارتباط با دستیار ناموفق بود.')), { status: response.status });
    }
    if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
      const raw = await response.text().catch(() => '');
      const data = (() => { try { return JSON.parse(raw); } catch { return null; } })();
      throw new Error(String(data?.message || 'پاسخ زنده از دستیار دریافت نشد.'));
    }

    const reader = response.body.getReader();
    const cancelReader = () => { void reader.cancel().catch(() => undefined); };
    signal.addEventListener('abort', cancelReader, { once: true });
    if (signal.aborted) cancelReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let terminalEventReceived = false;
    let streamedText = '';
    let acceptedTurn: { threadId: string; userMessageId: string } | null = null;
    const handleEvent = (rawEvent: string) => {
      signal.throwIfAborted();
      const eventName = rawEvent.split(/\r?\n/).find((line) => line.startsWith('event:'))?.slice(6).trim() || 'message';
      const dataText = rawEvent
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n');
      if (!dataText) return;
      let payload: any = null;
      try { payload = JSON.parse(dataText); } catch { payload = { text: dataText }; }
      if (eventName === 'accepted' || eventName === 'meta') {
        if (payload?.threadId && payload?.userMessageId) {
          if (!acceptedTurn) handlers.onAccepted?.({ threadId: payload.threadId, userMessageId: payload.userMessageId });
          acceptedTurn = { threadId: payload.threadId, userMessageId: payload.userMessageId };
        }
        if (eventName === 'meta') handlers.onMeta?.(payload);
      }
      if (eventName === 'agent_activity') handlers.onActivity?.(payload);
      if (eventName === 'checklist') handlers.onChecklist?.(payload);
      if (eventName === 'delta') {
        const text = String(payload?.text || '');
        streamedText += text;
        handlers.onDelta?.(text);
      }
      if (eventName === 'done') {
        terminalEventReceived = true;
        handlers.onDone?.(payload);
      }
      if (eventName === 'error') {
        terminalEventReceived = true;
        handlers.onError?.(payload);
      }
    };

    const recoverSavedAnswer = async (turn: { threadId: string; userMessageId: string }) => {
      const startedAt = Date.now();
      const maxRecoveryMs = 120_000;
      let reconnectNotified = false;
      let networkFailures = 0;
      let idleChecks = 0;
      let delayMs = 0;

      while (Date.now() - startedAt < maxRecoveryMs) {
        if (delayMs > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
        }
        if (signal.aborted) return false;
        const saved = await callAssistant(
          { action: 'get_thread', threadId: turn.threadId, afterUserMessageId: turn.userMessageId },
          signal,
        ).catch(() => null);
        if (signal.aborted) return false;

        const answer = saved?.messages?.[0];
        if (answer) {
          const metadata = answer.metadata || {};
          if (reconnectNotified) {
            handlers.onActivity?.({
              agentId: 'auto_decision',
              phase: metadata.failed === true ? 'failed' : 'completed',
              at: Date.now(),
              stepId: 'stream-reconnect',
              actionType: 'routing',
              detail: metadata.failed === true ? 'توقف پردازش روی سرور' : 'ادامه پاسخ از سرور بازیابی شد',
            });
          }
          const result = {
            ...turn,
            messageId: answer.id,
            answer: answer.content,
            message: answer.content,
            incomplete: metadata.incomplete === true,
            finishReason: metadata.finish_reason,
            attachments: metadata.attachments,
            questions: metadata.clarification_questions,
            selectedAgents: metadata.selected_agents,
            primaryAgent: metadata.agent_key,
            reportCards: Array.isArray(metadata.report_cards) ? metadata.report_cards : [],
            instagramMediaCards: Array.isArray(metadata.instagram_media_cards) ? metadata.instagram_media_cards : [],
            agentActivities: Array.isArray(metadata.agent_activities) ? metadata.agent_activities : undefined,
            provider: answer.provider,
            model: answer.model,
            usage: metadata.usage,
          };
          if (metadata.failed === true) handlers.onError?.(result);
          else handlers.onDone?.(result);
          return true;
        }

        if (!reconnectNotified) {
          reconnectNotified = true;
          handlers.onActivity?.({
            agentId: 'auto_decision',
            phase: 'started',
            at: Date.now(),
            stepId: 'stream-reconnect',
            actionType: 'routing',
            detail: 'اتصال زنده ناپایدار شد؛ در حال دریافت ادامه پاسخ از سرور...',
          });
        }

        if (saved === null) {
          networkFailures += 1;
          if (networkFailures > 12) return false;
          delayMs = Math.min(4_000, 1_500 + networkFailures * 500);
          continue;
        }

        networkFailures = 0;
        if (saved?.isGenerating === true) {
          idleChecks = 0;
          delayMs = 2_500;
          continue;
        }

        idleChecks += 1;
        if (idleChecks === 1) {
          delayMs = 800;
          continue;
        }
        if (idleChecks === 2) {
          delayMs = 1_800;
          continue;
        }
        if (saved?.activeRequestStatus !== 'running') {
          return false;
        }
        delayMs = 2_500;
      }
      return false;
    };
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() || '';
        parts.forEach((part) => {
          if (part.trim()) handleEvent(part);
        });
        if (terminalEventReceived) break;
      }
      buffer += decoder.decode();
      if (!terminalEventReceived && buffer.trim()) handleEvent(buffer);
    } catch (error) {
      if (signal.aborted) throw error;
    } finally {
      signal.removeEventListener('abort', cancelReader);
      await reader.cancel().catch(() => {});
    }
    signal.throwIfAborted();
    const recovered = !terminalEventReceived && acceptedTurn && await recoverSavedAnswer(acceptedTurn);
    signal.throwIfAborted();
    if (!terminalEventReceived && !recovered) {
      handlers.onError?.({
        success: false,
        message: 'ارتباط زنده با دستیار پیش از پایان پاسخ قطع شد.',
        incomplete: true,
        finishReason: 'stream_interrupted',
        partialContent: streamedText,
      });
    }
  }, [callAssistant]);

  const buildBundleInputPayloads = useCallback(async () => Promise.all(bundleInputs.map(async (item) => {
    if (item.type === 'voice') {
      const transcript = String(item.voice.transcript || '').trim();
      const [uploads, audioData] = await Promise.all([uploadAiFileAttachments([new File([item.voice.blob], item.voice.filename, { type: item.voice.mimeType })], {
        moduleId: contextWithSelection.mode === 'record' ? contextWithSelection.moduleId : null,
        recordId: contextWithSelection.mode === 'record' ? contextWithSelection.recordId : null,
      }), transcript ? Promise.resolve(null) : blobToBase64(item.voice.blob)]);
      const [stored] = uploads;
      return {
        id: item.id,
        type: 'voice',
        label: item.label,
        text: transcript,
        audio: {
          data: audioData,
          mimeType: item.voice.mimeType,
          durationMs: item.voice.durationMs,
          filename: item.voice.filename,
          url: stored?.url || null,
          assetId: stored?.assetId || null,
          entryId: stored?.entryId || null,
          moduleId: stored?.moduleId || null,
          recordId: stored?.recordId || null,
        },
      };
    }
    if (item.type === 'audio') {
      return {
        id: item.id,
        type: 'audio',
        label: item.label,
        audio: {
          data: String(item.file.data || '').trim(),
          mimeType: item.file.mimeType || 'audio/mpeg',
          durationMs: 0,
          filename: item.file.fileName || item.label || 'audio.mp3',
          url: item.file.url || null,
          assetId: item.file.assetId || null,
          entryId: item.file.entryId || null,
          moduleId: item.file.moduleId || null,
          recordId: item.file.recordId || null,
        },
      };
    }
    return {
      id: item.id,
      type: item.type,
      label: item.label,
      file: {
        filename: item.file.fileName,
        mimeType: item.file.mimeType,
        size: item.file.size,
        text: item.file.inputKind === 'text' ? item.file.prompt : '',
        data: item.file.data || null,
        url: item.file.url || null,
        assetId: item.file.assetId || null,
        entryId: item.file.entryId || null,
        moduleId: item.file.moduleId || null,
        recordId: item.file.recordId || null,
      },
    };
  })), [bundleInputs, contextWithSelection]);

  const requestAutoRoute = useCallback(async (params: {
    messageText: string;
    inputKind: string;
    bundlePayload?: any[];
    forceNewThread?: boolean;
    signal?: AbortSignal;
  }) => {
    const data = await callAssistant({
      action: 'suggest_auto_capabilities',
      message: params.messageText,
      inputKind: params.inputKind,
      bundle: params.bundlePayload?.length ? { inputs: params.bundlePayload } : undefined,
      threadId: params.forceNewThread ? null : threadId,
      forceNewThread: params.forceNewThread === true,
      context: contextWithSelection,
      modelOverride: modelOverrideRef.current,
      capabilities: selectedCapabilities,
      ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
    }, params.signal);
    const rawSuggestedCapabilities = Array.from(new Set(
      Array.isArray(data?.capabilities)
        ? data.capabilities.map((item: any) => String(item || '').trim()).filter(Boolean)
        : [],
    )) as AiComposerCapability[];
    const suggestedCapabilities = isImagePromptOnlyRequest(params.messageText)
      ? rawSuggestedCapabilities.filter((capability) => capability !== 'image_generation')
      : rawSuggestedCapabilities;
    const result = {
      suggestedCapabilities,
      targetModuleId: String(data?.targetModuleId || '').trim() || null,
      mutationMode: String(data?.mutationMode || '').trim() === 'update' ? 'update' as const : 'create' as const,
      voiceTranscripts: Array.isArray(data?.voiceTranscripts) ? data.voiceTranscripts : [],
      agentPlan: data?.agentPlan && typeof data.agentPlan === 'object' ? data.agentPlan : null,
      primaryModelOnly: data?.primaryModelOnly === true,
    };
    setAutoSuggestedCapabilities(result.suggestedCapabilities);
    return result;
  }, [callAssistant, contextWithSelection, effectiveAgents, selectedCapabilities, threadId]);

  const executeAutoRoute = useCallback(async (params: {
    messageText: string;
    inputKind: string;
    bundlePayload?: any[];
    forceNewThread?: boolean;
    route?: any;
    signal?: AbortSignal;
    userMessageText?: string;
  }) => {
    const invoke = (body: Record<string, any>) => callAssistant({
      ...body,
      ...(params.userMessageText !== undefined ? { userMessageText: params.userMessageText } : {}),
    }, params.signal);
    let bundlePayload = Array.isArray(params.bundlePayload) ? params.bundlePayload : [];
    const route = params.route || await requestAutoRoute({
      messageText: params.messageText,
      inputKind: params.inputKind,
      bundlePayload,
      forceNewThread: params.forceNewThread,
      signal: params.signal,
    });
    bundlePayload = bundlePayload.map((item) => {
      const transcript = route.voiceTranscripts?.find((entry: any) => String(entry?.inputId || '') === String(item?.id || ''));
      return transcript?.transcript ? { ...item, text: String(transcript.transcript), audio: { ...item.audio, data: null } } : item;
    });
    const clarificationQuestions = Array.isArray(route?.agentPlan?.clarification_questions)
      ? route.agentPlan.clarification_questions.map((item: any) => String(item || '').trim()).filter(Boolean).slice(0, 3)
      : [];
    const withAgentPlan = async (result: any) => ({
      ...(await result),
      ...(route?.agentPlan ? { agentPlan: route.agentPlan } : {}),
    });
    if (clarificationQuestions.length > 0 && !route.primaryModelOnly
      && !route.suggestedCapabilities.some((capability: string) => ['agent_task','record_creation','process_operation'].includes(capability))) {
      return {
        success: true,
        answer: 'برای ادامهٔ درخواست، این موارد را مشخص کنید.',
        questions: normalizeAiQuestions(clarificationQuestions),
        agentPlan: route.agentPlan,
      };
    }
    const routeCapabilities = route.suggestedCapabilities;
    const capabilitySet = new Set(routeCapabilities);
    const needsDedicatedGenerationOperator = capabilitySet.has('image_generation')
      || capabilitySet.has('video_generation')
      || capabilitySet.has('document_generation')
      || capabilitySet.has('voice_output');
    const needsStructuredAction = capabilitySet.has('record_creation')
      || capabilitySet.has('process_operation');
    // In automatic mode, analysis belongs to the selected primary model.  Do
    // not turn ordinary files, media, web questions, or internal context into
    // a chain of specialized operators.  Creation actions intentionally keep
    // their dedicated confirmation cards below.
    if (route.primaryModelOnly && !needsDedicatedGenerationOperator && !needsStructuredAction) {
      return await withAgentPlan(invoke({
        action: bundlePayload.length > 0 ? 'run_task_bundle' : 'chat',
        primaryModelOnly: true,
        capabilities: routeCapabilities,
        ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
        message: params.messageText || 'ورودی‌های پیوست‌شده را بررسی کن.',
        userMessageText: params.messageText,
        inputKind: bundlePayload.length > 0 ? 'task_bundle' : params.inputKind,
        bundle: bundlePayload.length ? { inputs: bundlePayload } : undefined,
        threadId: params.forceNewThread ? null : threadId,
        forceNewThread: params.forceNewThread === true,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
      }));
    }
    const mutationTargetModuleId = route.targetModuleId
      || (route.mutationMode === 'update' ? String(contextWithSelection.moduleId || '').trim() : '');
    const autoRecordSchema = capabilitySet.has('record_creation') && mutationTargetModuleId
      ? buildAiRecordCreationSchema(mutationTargetModuleId)
      : null;
    if (capabilitySet.has('record_creation') && !autoRecordSchema) {
      return {
        success: true,
        answer: 'می‌خواهید چه اطلاعاتی ثبت یا اصلاح شود؟ فقط مورد مبهم را توضیح دهید؛ اطلاعات ارسال‌شدهٔ قبلی حفظ می‌شود.',
        agentPlan: route.agentPlan,
      };
    }

    if (capabilitySet.has('image_generation')) {
      const autoSourceImages = composerImageSources;
      const prompt = params.messageText || 'این تصویر را با توجه به درخواست کاربر اصلاح یا کامل کن.';
      const confirmBody = {
        action: 'generate_image',
        prompt,
        capabilities: routeCapabilities,
        inputKind: params.inputKind,
        threadId: params.forceNewThread ? null : threadId,
        forceNewThread: params.forceNewThread === true,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
        sourceImages: autoSourceImages,
        sourceImageUrls: imageEditSourceUrl ? [imageEditSourceUrl] : [],
      };
      if (skipGenerationConfirmationByKind.image_generation === true) return await withAgentPlan(invoke(confirmBody));
      return await withAgentPlan(buildLocalGenerationConfirmation({
        kind: 'image_generation',
        prompt,
        settings: mediaSettings,
        rows: buildGenerationSettingsRows('image_generation', mediaSettings, {
          sourceImageCount: autoSourceImages.length + (imageEditSourceUrl ? 1 : 0),
        }),
        confirmBody,
      }));
    }

    if (capabilitySet.has('voice_output') && !capabilitySet.has('voice_input') && bundlePayload.length === 0) {
      const prompt = params.messageText || 'این متن را به فایل صوتی تبدیل کن.';
      const confirmBody = {
        action: 'generate_voice_output',
        text: prompt,
        capabilities: routeCapabilities,
        inputKind: params.inputKind,
        threadId: params.forceNewThread ? null : threadId,
        forceNewThread: params.forceNewThread === true,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
      };
      if (skipGenerationConfirmationByKind.voice_output === true) return await withAgentPlan(invoke(confirmBody));
      return await withAgentPlan(buildLocalGenerationConfirmation({
        kind: 'voice_output',
        prompt,
        settings: mediaSettings,
        rows: buildGenerationSettingsRows('voice_output', mediaSettings),
        confirmBody,
      }));
    }

    if (capabilitySet.has('video_generation')) {
      const prompt = params.messageText || 'با توجه به درخواست کاربر ویدیو بساز.';
      const autoSourceImages = composerImageSources;
      const confirmBody = {
        action: 'generate_video',
        prompt,
        capabilities: routeCapabilities,
        inputKind: params.inputKind,
        threadId: params.forceNewThread ? null : threadId,
        forceNewThread: params.forceNewThread === true,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
        sourceImages: autoSourceImages,
      };
      if (skipGenerationConfirmationByKind.video_generation === true) return await withAgentPlan(invoke(confirmBody));
      return await withAgentPlan(buildLocalGenerationConfirmation({
        kind: 'video_generation',
        prompt,
        settings: mediaSettings,
        rows: buildGenerationSettingsRows('video_generation', mediaSettings, {
          sourceImageCount: autoSourceImages.length,
        }),
        confirmBody,
      }));
    }

    if (capabilitySet.has('document_generation')) {
      const format = String(mediaSettings.format || 'docx');
      const prompt = params.messageText || (bundlePayload.length > 0
        ? 'بر اساس ورودی‌های پیوست‌شده فایل مناسب را بساز.'
        : 'بر اساس درخواست کاربر فایل مناسب را بساز.');
      const confirmBody = bundlePayload.length > 0
        ? {
          action: 'run_task_bundle',
          capabilities: routeCapabilities,
          message: prompt,
          userMessageText: params.messageText,
          inputKind: 'task_bundle',
          bundle: { inputs: bundlePayload },
          threadId: params.forceNewThread ? null : threadId,
          forceNewThread: params.forceNewThread === true,
          context: contextWithSelection,
          modelOverride: modelOverrideRef.current,
          settings: mediaSettings,
          previewOnly: false,
        }
        : {
          action: 'generate_document',
          prompt,
          format,
          capabilities: routeCapabilities,
          inputKind: params.inputKind,
          threadId: params.forceNewThread ? null : threadId,
          forceNewThread: params.forceNewThread === true,
          context: contextWithSelection,
          modelOverride: modelOverrideRef.current,
          settings: mediaSettings,
        };
      if (skipGenerationConfirmationByKind.document_generation === true) return await withAgentPlan(invoke(confirmBody));
      return await withAgentPlan(buildLocalGenerationConfirmation({
        kind: 'document_generation',
        prompt,
        settings: mediaSettings,
        rows: buildGenerationSettingsRows('document_generation', mediaSettings, {
          format,
          bundleInputCount: bundlePayload.length,
        }),
        confirmBody,
      }));
    }

    const executionBundlePayload = bundlePayload.map((item) => {
      if (String(item?.type || '') !== 'voice') return item;
      const transcript = route.voiceTranscripts.find((entry: any) => String(entry?.inputId || '') === String(item?.id || ''));
      return transcript?.transcript
        ? { ...item, text: String(transcript.transcript), audio: { ...item.audio, data: null } }
        : item;
    });

    const hasNonVoiceBundle = executionBundlePayload.some((item) => String(item?.type || '') !== 'voice' || !item?.text);
    const transcribedVoicePrompt = executionBundlePayload
      .filter((item) => String(item?.type || '') === 'voice' && item?.text)
      .map((item) => String(item.text).trim())
      .filter(Boolean)
      .join('\n');
    const effectiveChatMessage = [params.messageText, transcribedVoicePrompt].filter(Boolean).join('\n').trim();
    if (hasNonVoiceBundle
      || capabilitySet.has('document_analysis')
      || capabilitySet.has('record_creation')
      || capabilitySet.has('process_operation')) {
      return await withAgentPlan(invoke({
        action: 'run_task_bundle',
        capabilities: routeCapabilities,
        ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
        message: effectiveChatMessage || params.messageText || (autoRecordSchema
          ? 'از ورودی‌های پیوست‌شده یک رکورد جدید بساز.'
          : capabilitySet.has('process_operation')
          ? 'با توجه به ورودی‌های پیوست‌شده، اقدام لازم را پیشنهاد بده.'
          : 'ورودی‌های پیوست‌شده را بررسی کن.'),
        userMessageText: effectiveChatMessage || params.messageText,
        inputKind: bundlePayload.length > 0 ? 'task_bundle' : params.inputKind,
        bundle: executionBundlePayload.length ? { inputs: executionBundlePayload } : undefined,
        threadId: params.forceNewThread ? null : threadId,
        forceNewThread: params.forceNewThread === true,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
        recordCreation: autoRecordSchema,
        recordMutationMode: route.mutationMode,
        previewOnly: true,
      }));
    }

    return await withAgentPlan(invoke({
      action: 'chat',
      capability: routeCapabilities.includes('legal_assistant')
        ? 'legal_assistant'
        : routeCapabilities.includes('deep_reasoning')
        ? 'deep_reasoning'
        : contextWithSelection.mode === 'record'
        ? 'record_chat'
        : 'dashboard_chat',
      capabilities: routeCapabilities,
      ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
      message: effectiveChatMessage || params.messageText,
      metadata: { attachments: normalizeIntakeAttachments(executionBundlePayload) },
      inputKind: params.inputKind,
      threadId: params.forceNewThread ? null : threadId,
      forceNewThread: params.forceNewThread === true,
      context: contextWithSelection,
      modelOverride: modelOverrideRef.current,
    }));
  }, [callAssistant, composerImageSources, contextWithSelection, effectiveAgents, imageEditSourceUrl, mediaSettings, requestAutoRoute, skipGenerationConfirmationByKind, threadId]);

  const resolvePendingMessage = useCallback((pendingId: string, serverMsg: any) => {
    setMessages((prev) => prev.map((item) => item.id === pendingId ? {
      id: String(serverMsg?.id || pendingId),
      role: 'assistant' as const,
      content: normalizeAiMessageText(serverMsg?.content) || 'آماده شد.',
      provider: serverMsg?.provider || null,
      model: serverMsg?.model || null,
      metadata: serverMsg?.metadata || null,
      created_at: serverMsg?.created_at || new Date().toISOString(),
    } : item));
  }, []);

  const markPendingError = useCallback((pendingId: string, note: string) => {
    setMessages((prev) => prev.map((m) => m.id === pendingId
      ? { ...m, metadata: { ...(m.metadata || {}), pending_status: true, recheckable: true, failed_note: note } }
      : m));
  }, []);

  // Re-check a pending generation WITHOUT re-triggering it (poll job / reload thread).
  const recheckPending = useCallback(async (item: ChatMessage) => {
    if (recheckingId) return;
    const kind = String(item?.metadata?.kind || '') as AiGenerationKind;
    const startedAt = Number(item?.metadata?.started_at || 0);
    const currentThreadId = threadId;
    setRecheckingId(item.id);
    try {
      if (kind === 'image_generation') {
        const messageId = String(item?.metadata?.server_message_id || item?.id || '').trim();
        if (messageId && !messageId.startsWith('assistant-image-pending')) {
          const poll = await callAssistant({ action: 'get_image_status', messageId, threadId: currentThreadId });
          if (poll?.status === 'processing' || poll?.status === 'delayed') {
            if (poll?.message && typeof poll.message === 'object') {
              setMessages((prev) => prev.map((m) => m.id === item.id ? {
                ...m,
                id: String(poll.message.id || m.id),
                provider: poll.message.provider || m.provider || null,
                model: poll.message.model || m.model || null,
                metadata: {
                  ...(m.metadata || {}),
                  ...(poll.message.metadata || {}),
                  pending_status: true,
                  failed_note: poll?.diagnosticMessage || poll.message.metadata?.failed_note || m.metadata?.failed_note || null,
                  manual_recheck_only: poll?.status === 'delayed' ? true : poll.message.metadata?.manual_recheck_only || m.metadata?.manual_recheck_only || false,
                  server_message_id: poll.message.id || messageId,
                },
              } : m));
            } else if (poll?.diagnosticMessage) {
              setMessages((prev) => prev.map((m) => m.id === item.id
                ? { ...m, metadata: { ...(m.metadata || {}), failed_note: poll.diagnosticMessage, manual_recheck_only: poll?.status === 'delayed' ? true : m.metadata?.manual_recheck_only || false } }
                : m));
            }
            return;
          }
          if (poll?.status === 'completed' && poll?.message && typeof poll.message === 'object') {
            resolvePendingMessage(item.id, poll.message);
            return;
          }
          if (poll?.status === 'failed') {
            const serverMessage = poll?.message && typeof poll.message === 'object' ? poll.message : null;
            const failureContent = serverMessage
              ? normalizeAiMessageText(serverMessage.content) || 'ساخت تصویر ناموفق بود.'
              : String(poll?.message || poll?.diagnosticMessage || 'ساخت تصویر ناموفق بود.');
            setMessages((prev) => prev.map((m) => m.id === item.id
              ? {
                ...m,
                id: String(serverMessage?.id || m.id),
                content: failureContent,
                provider: serverMessage?.provider || m.provider || null,
                model: serverMessage?.model || m.model || null,
                metadata: {
                  ...(m.metadata || {}),
                  ...(serverMessage?.metadata || {}),
                  pending_status: false,
                  failed: true,
                },
              }
              : m));
            return;
          }
        }
      }
      if (kind === 'video_generation') {
        let videoId = String(item?.metadata?.video_id || '').trim();
        if (!videoId && currentThreadId) {
          const data = await callAssistant({ action: 'get_thread', threadId: currentThreadId });
          const msgs = Array.isArray(data?.messages) ? data.messages : [];
          const vmsg = msgs
            .filter((m: any) => m.role === 'assistant' && String(m.metadata?.capability || '') === 'video_generation')
            .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0];
          if (vmsg?.metadata?.file) { resolvePendingMessage(item.id, vmsg); return; }
          videoId = String(vmsg?.metadata?.video_id || '').trim();
        }
        if (videoId) {
          const poll = await callAssistant({ action: 'get_video_status', videoId, threadId: currentThreadId, prompt: item.metadata?.prompt || '', context: contextWithSelection });
          if (poll?.status === 'completed') {
            resolvePendingMessage(item.id, { content: 'ویدیو آماده شد.', metadata: { file: poll.file, usage: poll.usage, capability: 'video_generation' } });
          } else if (poll?.status === 'failed') {
            setMessages((prev) => prev.map((m) => m.id === item.id ? { ...m, content: 'ساخت ویدیو ناموفق بود.', metadata: { ...m.metadata, pending_status: false, failed: true } } : m));
          }
        }
        return;
      }
      if (!currentThreadId) return;
      const data = await callAssistant({ action: 'get_thread', threadId: currentThreadId });
      const msgs = Array.isArray(data?.messages) ? data.messages : [];
      const match = msgs
        .filter((m: any) => m.role === 'assistant'
          && !m.metadata?.pending_status
          && new Date(m.created_at || 0).getTime() >= startedAt - 3000
          && (kind === 'document_analysis' ? true : (String(m.metadata?.capability || '') === kind && (m.metadata?.image || m.metadata?.file))))
        .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0];
      if (match) resolvePendingMessage(item.id, match);
    } catch {
      // keep waiting
    } finally {
      setRecheckingId(null);
    }
  }, [callAssistant, contextWithSelection, recheckingId, resolvePendingMessage, threadId]);

  const loadThread = useCallback(async (targetThreadId?: string | null) => {
    if (!active) return;
    const requestSequence = ++threadLoadSequence.current;
    const requestedThreadId = String(targetThreadId || threadIdRef.current || '').trim();
    if (!requestedThreadId) {
      setThreadContext(null);
      setMessages([]);
      return;
    }
    setLoadingThread(true);
    try {
      const data = await callAssistant({
        action: 'get_thread',
        threadId: requestedThreadId,
      });
      if (requestSequence !== threadLoadSequence.current) return;
      setThreadId(data.threadId ? String(data.threadId) : null);
      setRemoteThreadGenerating(data?.isGenerating === true || data?.thread?.is_generating === true || data?.thread?.active_request_status === 'running');
      setPendingAiAction(data.proposedAction?.id ? data.proposedAction : null);
      setThreadContext(getThreadContext(data?.thread));
      if (data?.thread) onThreadUpserted?.(data.thread);
      setThreadIsShared(data?.thread?.is_shared === true);
      setCanDeleteThreadMessages(data?.canDeleteMessages === true);
      setSharedIdentityTokens([
        ...(Array.isArray(data?.thread?.shared_user_ids) ? data.thread.shared_user_ids.map((id: any) => `user:${String(id || '').trim()}`) : []),
        ...(Array.isArray(data?.thread?.shared_role_ids) ? data.thread.shared_role_ids.map((id: any) => `role:${String(id || '').trim()}`) : []),
      ].filter((token) => token !== 'user:' && token !== 'role:'));
      const loadedThreadTitle = String(data?.thread?.title || '').trim() || 'گفتگوی هوش مصنوعی';
      setThreadTitle(loadedThreadTitle);
      setDraftThreadTitle(loadedThreadTitle);
      setEditingThreadTitle(false);
      const loadedOverrides = data?.thread?.metadata?.model_overrides && typeof data.thread.metadata.model_overrides === 'object'
        ? data.thread.metadata.model_overrides
        : {};
      setModelOverrides(Object.fromEntries(Object.entries(loadedOverrides)
        .map(([key, value]) => [String(key), String(value || '').trim()])
        .filter(([, value]) => value)));
      const loadedComposerPreferences = data?.thread?.metadata?.composer_preferences && typeof data.thread.metadata.composer_preferences === 'object'
        ? data.thread.metadata.composer_preferences
        : null;
      const savedAgents = normalizeSelectedAgents(loadedComposerPreferences?.selectedAgents);
      const threadAgents = normalizeSelectedAgents(data?.thread?.selected_agents);
      const lastSpecialist = [...(Array.isArray(data.messages) ? data.messages : [])].reverse()
        .find((item) => item?.role === 'assistant' && !item.metadata?.failed
          && normalizeSelectedAgents([item.metadata?.agent_key]).some((agent) => agent !== 'lead_orchestrator'));
      const isFreeChat = data?.thread?.metadata?.free_chat === true
        || loadedComposerPreferences?.selectedCapabilities?.includes?.('free_chat') === true;
      const intentionallySelected = data?.thread?.metadata?.explicit_agent_selected === true
        || savedAgents.some((agent) => agent !== 'lead_orchestrator');
      const explicitlyAutoRouted = data?.thread?.metadata?.explicit_agent_selected === false;
      const fallbackAgents = threadAgents.some((agent) => agent !== 'lead_orchestrator') ? threadAgents
        : normalizeSelectedAgents([lastSpecialist?.metadata?.agent_key || (data?.thread?.agent_key !== 'lead_orchestrator' ? data?.thread?.agent_key : null)]);
      applyComposerPreferences({
        ...(loadedComposerPreferences || {}),
        selectedCapabilities: isFreeChat ? ['free_chat'] : loadedComposerPreferences?.selectedCapabilities || [],
        selectedAgents: isFreeChat ? [] : intentionallySelected && savedAgents.length ? savedAgents : explicitlyAutoRouted ? [] : fallbackAgents,
      });
      const nextMessages = (Array.isArray(data.messages) ? data.messages : [])
        .filter((item: any) => item?.role === 'user' || item?.role === 'assistant')
        .map((item: any) => ({
          id: String(item.id || `${item.role}-${item.created_at}`),
          role: item.role,
          content: normalizeAiMessageText(item.content || ''),
          metadata: item.metadata || null,
          created_at: item.created_at || null,
          provider: item.provider || null,
          model: item.model || null,
        }));
      setMessages(nextMessages);
    } catch (error: any) {
      if (requestSequence === threadLoadSequence.current) message.error(toFaErrorMessage(error, 'خواندن تاریخچه چت ناموفق بود.'));
    } finally {
      if (requestSequence === threadLoadSequence.current) setLoadingThread(false);
    }
  }, [active, applyComposerPreferences, callAssistant, message, onThreadUpserted]);

  useEffect(() => {
    if (!active || !threadId || !remoteThreadGenerating || submitting) return;
    const timer = window.setInterval(() => {
      void callAssistant({ action: 'get_thread', threadId })
        .then((data) => {
          const stillRunning = data?.isGenerating === true || data?.thread?.is_generating === true || data?.thread?.active_request_status === 'running';
          setRemoteThreadGenerating(stillRunning);
          if (data?.thread) onThreadUpserted?.(data.thread);
          if (data?.proposedAction?.id) setPendingAiAction(data.proposedAction);
          const nextMessages = (Array.isArray(data?.messages) ? data.messages : [])
            .filter((item: any) => item?.role === 'user' || item?.role === 'assistant')
            .map((item: any) => ({
              id: String(item.id || `${item.role}-${item.created_at}`),
              role: item.role,
              content: normalizeAiMessageText(item.content || ''),
              metadata: item.metadata || null,
              created_at: item.created_at || null,
              provider: item.provider || null,
              model: item.model || null,
            }));
          if (nextMessages.length > 0) setMessages(nextMessages);
        })
        .catch(() => {});
    }, 3000);
    return () => window.clearInterval(timer);
  }, [active, callAssistant, onThreadUpserted, remoteThreadGenerating, submitting, threadId]);

  useEffect(()=>{
    if(!active||!threadId||submitting||loadingThread)return;
    const notification=notificationRuntime.ai?.items.find(item=>item.thread_id===threadId);
    if(!notification)return;
    const existing=messages.find(item=>item.id===notification.source_id);
    if(existing&&isCompletedAiResponse(existing))return;
    const signature=threadId+':'+notification.source_id+':'+notification.created_at;
    if(lastNotificationFetchRef.current===signature)return;
    lastNotificationFetchRef.current=signature;void loadThread(threadId);
  },[active,threadId,submitting,loadingThread,messages,notificationRuntime.ai?.items,loadThread]);

  const loadAiKnowledgeStatus = useCallback(async () => {
    setCheckingAiKnowledge(true);
    try {
      const { data, error } = await supabase
        .from('org_documents')
        .select('id, body, document_type, status, updated_at')
        .eq('document_type', AI_INSTRUCTIONS_DOCUMENT_TYPE)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : null;
      setAiKnowledgeConfigured(isAiInstructionsConfigured(row?.body || ''));
    } catch {
      setAiKnowledgeConfigured(true);
    } finally {
      setCheckingAiKnowledge(false);
    }
  }, []);

  const initialPanelSessionKey = `${contextKey}:${normalizedInitialThreadId || 'new'}`;
  const followUpScope = `${draftScope || ''}:${initialPanelSessionKey}`;

  useEffect(() => {
    if (!active) return;
    setQueuedFollowUp(null);
  }, [active, followUpScope]);

  useEffect(() => {
    if (!active) {
      threadLoadSequence.current += 1;
      initializedPanelSessionRef.current = null;
      return;
    }
    // Cosmetic updates to the thread list (such as a generated title) must
    // never reset the live conversation. Only a real thread/context switch is
    // allowed to initialise the composer again.
    if (initializedPanelSessionRef.current === initialPanelSessionKey) return;
    threadLoadSequence.current += 1;
    initializedPanelSessionRef.current = initialPanelSessionKey;
    activeTurnRef.current?.controller.abort();
    setQueuedFollowUp(null);
    setFollowUpToSend(null);
    setLoadingThread(false);
    setThreadId(normalizedInitialThreadId);
    setThreadContext(null);
    setMessages([]);
    setThreadTitle(initialTitle);
    setDraftThreadTitle(initialTitle);
    setThreadIsShared(initialThreadIsShared);
    setRemoteThreadGenerating(false);
    setCanDeleteThreadMessages(!normalizedInitialThreadId);
    setSharedIdentityTokens([]);
    setEditingThreadTitle(false);
    setPendingAiAction(null);
    const nextInitialCapabilities = normalizeInitialCapabilities(initialCapabilities);
    const startsInFreeChatMode = nextInitialCapabilities.includes('free_chat');
    setSelectedCapabilities(nextInitialCapabilities);
    setSelectedAgents(startsInFreeChatMode ? [] : normalizeSelectedAgents(initialAgents));
    setAutoSuggestedCapabilities([]);
    setRecordCreationTargetModuleId(startsInFreeChatMode ? null : String(initialRecordCreationTargetModuleId || '').trim() || null);
    setProcessOperationMode(nextInitialCapabilities.includes('process_operation'));
    setMediaSettings(initialMediaSettings && typeof initialMediaSettings === 'object' ? initialMediaSettings : {});
    setMediaSourceImages(startsInFreeChatMode ? [] : sanitizeMediaSourceImagesForPreferences(Array.isArray(initialMediaSourceImages) ? initialMediaSourceImages : []));
    const seededFiles = (startsInFreeChatMode
      ? []
      : (Array.isArray(initialFiles) ? initialFiles : []).concat(initialFile?.fileName ? [initialFile] : []))
      .filter((item): item is AiUploadedFilePrompt & { message?: string | null } => Boolean(item?.fileName));
    setBundleInputs(seededFiles.map((filePrompt, index) => ({
      id: `initial-file-${Date.now()}-${index}`,
      type: isAiImageFilePrompt(filePrompt) ? 'image' : isAiAudioFilePrompt(filePrompt) ? 'audio' : 'file',
      label: filePrompt.fileName || 'فایل پیوست',
      file: filePrompt,
    })));
    modelOverrideRef.current = String(initialModelOverride || '').trim() || null;
    const initialCapability=resolveEffectiveCapability(new Set(initialCapabilities || []),contextWithSelection.mode==='record' ? 'record_chat' : 'dashboard_chat');
    setModelOverrides(initialCapability && initialModelOverride ? { [initialCapability]: initialModelOverride } : {});
    setReasoningOverrides(initialReasoningOverrides || {});
    autoSubmittedInitialPromptRef.current = '';
    autoSubmittedInitialBundleRef.current = '';
  }, [active, initialPanelSessionKey]);

  useEffect(() => {
    if (!active || !normalizedInitialThreadId) return;
    void loadThread(normalizedInitialThreadId);
  }, [active, loadThread, normalizedInitialThreadId]);

  useEffect(() => {
    const prompt = String(initialPrompt || '').trim();
    if (!active || !prompt || appliedInitialPromptRef.current === prompt) return;
    appliedInitialPromptRef.current = prompt;
    setInput((current) => (String(current || '').trim() ? current : prompt));
  }, [active, initialPrompt, setInput]);

  useEffect(() => {
    if (conversationContext.intent !== 'process_guide') {
      setPendingProcessSelectionId(null);
      return;
    }
    const nextSelectedId = String(conversationContext.selectedProcessId || conversationContext.selectedProcessGroupId || '').trim() || null;
    if (nextSelectedId) {
      setPendingProcessSelectionId(nextSelectedId);
      return;
    }
    if (processGuideAvailableProcesses.length === 1) {
      setPendingProcessSelectionId(processGuideAvailableProcesses[0].id);
      return;
    }
    setPendingProcessSelectionId(null);
  }, [conversationContext.intent, conversationContext.selectedProcessGroupId, conversationContext.selectedProcessId, processGuideAvailableProcesses]);

  useEffect(() => {
    if (!active) return;
    void loadAiKnowledgeStatus();
  }, [active, loadAiKnowledgeStatus]);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    const loadUserAndAiOverview = async () => {
      try {
        const bootstrap = await fetchSessionBootstrap(supabase);
        if (!mounted) return;
        setDraftScope(getAiDraftScope(bootstrap?.user?.id, bootstrap?.orgId));
        setCurrentUserView({
          name: String(bootstrap?.profile?.full_name || bootstrap?.user?.email || bootstrap?.profile?.mobile_1 || 'شما').trim() || 'شما',
          avatarUrl: bootstrap?.profile?.avatar_url || null,
        });
        setAgentAccessMap(resolveClientAgentAccess({
          permissions: bootstrap?.permissions || null,
          userId: bootstrap?.user?.id || null,
          roleId: bootstrap?.roleId || null,
          softwareRole: bootstrap?.orgId ? bootstrap.profile?.role : null,
        }));
        const [overviewRes, workspaceRes] = await Promise.allSettled([
          callAssistant({ action: 'get_ai_overview' }),
          callAssistant({ action: 'get_agents_workspace_overview' }),
        ]);
        if (mounted && overviewRes.status === 'fulfilled') {
          setCapabilityAvailability(overviewRes.value?.capabilityAvailability || {});
        }
        if (mounted && workspaceRes.status === 'fulfilled' && Array.isArray(workspaceRes.value?.agents)) {
          setAgentAccessMap(buildAgentAccessMapFromOverviewAgents(workspaceRes.value.agents));
        }
      } catch {
        // Sending requests will surface capability errors.
      }
    };
    void loadUserAndAiOverview();
    return () => {
      mounted = false;
    };
  }, [active, callAssistant]);

  useEffect(() => {
    if (!agentAccessMap) return;
    setSelectedAgents((prev) => {
      const next = prev.filter((key) => {
        const access = agentAccessMap[key];
        return Boolean(access && (access.canView ?? access.canUse) !== false && (access.canChat ?? access.canUse) !== false);
      });
      return next.length === prev.length ? prev : next;
    });
  }, [agentAccessMap]);

  const positionAtLatestMessage = useCallback(() => {
    const node = scrollRef.current;
    if (node && shouldStickToBottomRef.current) node.scrollTop = node.scrollHeight;
  }, []);
  const hasRenderedMessages = messages.length > 0;

  useLayoutEffect(() => {
    if (!active) return;
    if (positionedThreadRef.current !== threadId) {
      positionedThreadRef.current = threadId;
      shouldStickToBottomRef.current = true;
    }
    positionAtLatestMessage();
  }, [active, messages, positionAtLatestMessage, threadId]);

  useLayoutEffect(() => {
    const content = messageContentRef.current;
    if (!active || !content || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(positionAtLatestMessage);
    observer.observe(content);
    return () => observer.disconnect();
  }, [active, hasRenderedMessages, positionAtLatestMessage]);

  const handleMessageScroll = useCallback(() => {
    const node = scrollRef.current;
    if (!node) return;
    shouldStickToBottomRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 96;
  }, []);

  const submitChat = useCallback(async (rawText?: string, inputKind = 'text', clarification?: {
    messageId: string; form: AiQuestionForm; fieldAnswers: Record<string, unknown>;
  }, interruptedText?: string) => {
    const text = String(rawText ?? input).trim();
    if (!text || activeTurnRef.current) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const invoke = (body: Record<string, any>) => callAssistant({
      ...body,
      ...(interruptedText ? { userMessageText: text } : {}),
    }, signal);
    const assistantText = interruptedText ? buildSteeredAssistantPrompt(interruptedText, text)
      : pendingAiAction && (activeRecordCreationSchema || ['manage_agent_task', 'agent_task_batch', 'manage_report_definition', 'manage_workflow'].includes(pendingAiAction.actionType))
      ? buildPendingActionRevisionPrompt(pendingAiAction, text)
      : text;
    activeTurnRef.current = { controller, text: assistantText };
    const shouldStartProcessGuideThread = false;
    if (rawText === undefined) setInput('');
    if (!threadId) {
      const optimisticTitle = buildSmartAiThreadTitle(text);
      setThreadTitle(optimisticTitle);
      setDraftThreadTitle(optimisticTitle);
    }
    setPendingAiAction(null);
    if (selectedCapabilities.length > 0) setAutoSuggestedCapabilities([]);
    const userMessage: ChatMessage = { id: `user-${Date.now()}`, role: 'user', content: text, created_at: new Date().toISOString(), metadata: { input_kind: inputKind } };
    const thinkingMessage: ChatMessage = {
      id: `assistant-pending-${Date.now()}`,
      role: 'assistant',
      content: selectedCapabilities.length > 0
        ? buildAiPendingStatusText(selectedCapabilities)
        : 'در حال تصمیم‌گیری و آماده‌سازی پاسخ...',
      created_at: new Date().toISOString(),
      metadata: { pending_status: true, capabilities: selectedCapabilities.length > 0 ? selectedCapabilities : ['auto_router'] },
    };
    setMessages((prev) => [...prev, userMessage, thinkingMessage]);
    setSubmitting(true);
    try {
      const runStreamingChat = async (streamBody: Record<string, any>) => {
        let serverError: any = null;
        let receivedStreamText = false;
        await callAssistantStream(streamBody, {
          onAccepted: (turn) => {
            setThreadId(turn.threadId);
            setMessages(prev => prev.map(item => item.id === userMessage.id ? { ...item, id: turn.userMessageId } : item));
          },
          onActivity: (payload) => {
            const activity = parseAiAgentActivity(payload);
            if (!activity) return;
            setMessages(prev => prev.map(item => item.id === thinkingMessage.id ? {
              ...item, metadata: { ...(item.metadata || {}), agent_activities: applyAiAgentActivity(item.metadata?.agent_activities || [], activity) },
            } : item));
          },
          onChecklist: (payload) => {
            const items = Array.isArray(payload?.items) ? payload.items : [];
            if (!items.length) return;
            setMessages(prev => prev.map(item => item.id === thinkingMessage.id ? {
              ...item, metadata: { ...(item.metadata || {}), task_checklist: items },
            } : item));
          },
          onMeta: (payload) => {
            if (payload?.threadId) setThreadId(String(payload.threadId));
            applyThreadTitleFromResponse(payload, text);
            setMessages((prev) => prev.map((item) => {
              if (item.id === userMessage.id) return { ...item, id: payload?.userMessageId || item.id };
              if (item.id === thinkingMessage.id) {
                return {
                  ...item,
                  content: '',
                  provider: payload?.provider || null,
                  model: payload?.model || null,
                  metadata: {
                    ...(item.metadata || {}),
                    pending_status: true,
                    streaming: true,
                    source_user_text: text,
                    ...(payload?.agentId ? { agent_id: resolveAiAgentId(payload.agentId) } : {}),
                    ...(Array.isArray(payload?.selectedAgents) ? { selected_agents: payload.selectedAgents } : {}),
                    ...(payload?.primaryAgent ? { agent_key: payload.primaryAgent } : {}),
                    ...(payload?.toneStyle ? { tone_style: payload.toneStyle } : {}),
                    ...(Array.isArray(payload?.instagramMediaCards) && payload.instagramMediaCards.length > 0
                      ? { instagram_media_cards: payload.instagramMediaCards }
                      : {}),
                    ...(Array.isArray(payload?.reportCards) && payload.reportCards.length > 0
                      ? { report_cards: payload.reportCards }
                      : {}),
                    ...(Array.isArray(payload?.agentActivities) && payload.agentActivities.length > 0
                      ? { agent_activities: payload.agentActivities }
                      : {}),
                  },
                };
              }
              return item;
            }));
          },
          onDelta: (delta) => {
            if (!delta) return;
            if (delta.trim()) receivedStreamText = true;
            setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
              ? { ...item, content: `${String(item.content || '')}${delta}` }
              : item));
          },
          onDone: (payload) => {
            if (payload?.threadId) setThreadId(String(payload.threadId));
            if (payload?.proposedAction?.id) setPendingAiAction(payload.proposedAction);
            applyThreadTitleFromResponse(payload, text);
            setMessages((prev) => prev.map((item) => {
              if (item.id === thinkingMessage.id) {
                return {
                  ...item,
                  id: payload?.messageId || item.id,
                  content: normalizeAiMessageText(payload?.answer) || normalizeAiMessageText(item.content) || 'پاسخی دریافت نشد.',
                  provider: payload?.provider || item.provider || null,
                  model: payload?.model || item.model || null,
                  metadata: {
                    ...(item.metadata || {}),
                    pending_status: false,
                    streaming: false,
                    failed: false,
                    incomplete: payload?.incomplete === true,
                    finish_reason: payload?.finishReason || payload?.finish_reason || null,
                    usage: payload?.usage,
                    clarification_questions: normalizeAiQuestions(payload?.questions),
                    attachments: Array.isArray(payload?.attachments) ? payload.attachments : [],
                    ...(Array.isArray(payload?.selectedAgents) ? { selected_agents: payload.selectedAgents } : {}),
                    ...(payload?.primaryAgent ? { agent_key: payload.primaryAgent } : {}),
                    ...(payload?.toneStyle ? { tone_style: payload.toneStyle } : {}),
                    ...(Array.isArray(payload?.instagramMediaCards) && payload.instagramMediaCards.length > 0
                      ? { instagram_media_cards: payload.instagramMediaCards }
                      : {}),
                    ...(Array.isArray(payload?.reportCards) && payload.reportCards.length > 0
                      ? { report_cards: payload.reportCards }
                      : {}),
                    ...(Array.isArray(payload?.agentActivities) && payload.agentActivities.length > 0
                      ? { agent_activities: payload.agentActivities }
                      : {}),
                    ...(Array.isArray(payload?.taskChecklist) && payload.taskChecklist.length > 0
                      ? { task_checklist: payload.taskChecklist }
                      : {}),
                  },
                };
              }
              return item;
            }));
          },
          onError: (payload) => {
            serverError = payload;
            const errorText = getAssistantErrorText(payload, String(payload?.message || 'ارتباط با دستیار ناموفق بود.'));
            const recoverableError = isRecoverableStreamError(payload);
            if (payload?.threadId) setThreadId(String(payload.threadId));
            setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
              ? {
                ...item,
                id: payload?.messageId || item.id,
                content: recoverableError ? buildRecoverableStreamContent(item.metadata?.streaming ? item.content : '', payload, errorText) : errorText,
                metadata: {
                  ...(item.metadata || {}),
                  pending_status: false,
                  streaming: false,
                  failed: !recoverableError,
                  incomplete: recoverableError || payload?.incomplete === true,
                  finish_reason: payload?.finishReason || payload?.finish_reason || null,
                  source_user_text: text,
                },
              }
              : item));
          },
        }, signal);
        if (serverError) {
          if (isRecoverableStreamError(serverError)) {
            message?.warning?.(receivedStreamText || normalizeAiMessageText(serverError?.partialContent || serverError?.partial_content || serverError?.answer)
              ? PARTIAL_STREAM_NOTICE : getAssistantErrorText(serverError, 'پاسخ کامل دریافت نشد.'));
          } else {
            message?.error?.(getAssistantErrorText(serverError, String(serverError?.message || 'ارتباط با دستیار ناموفق بود.')));
          }
        }
      };

      let plannedAutoRoute: any = null;
      let plannedRecordMutationMode: 'create' | 'update' = pendingAiAction?.actionType === 'update_record_from_prompt'
        ? 'update'
        : 'create';
      if (!clarification && activeRecordCreationSchema) {
        const route = await requestAutoRoute({
          signal,
          messageText: assistantText,
          inputKind,
          forceNewThread: shouldStartProcessGuideThread,
        });
        plannedAutoRoute = route;
        if (route?.mutationMode === 'update') plannedRecordMutationMode = 'update';
        if (route?.agentPlan) {
          setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id ? {
            ...item,
            metadata: { ...(item.metadata || {}), agent_plan: route.agentPlan },
          } : item));
        }
      }
      if (!clarification && !processOperationMode && !activeRecordCreationSchema) {
        let streamCapabilities: AiComposerCapability[] = selectedCapabilities.filter((capability) => capability !== 'text_chat');
        let streamCapability = selectedCapabilities.includes('legal_assistant')
          ? 'legal_assistant'
          : selectedCapabilities.includes('deep_reasoning')
          ? 'deep_reasoning'
          : contextWithSelection.mode === 'record'
          ? 'record_chat'
          : 'dashboard_chat';
        let canStream = selectedCapabilities.every((capability) => !NON_STREAM_CHAT_CAPABILITIES.has(capability));
        const directContinuation = threadId && !shouldStartProcessGuideThread && !pendingAiAction
          && /^(?:ادامه(?:\s+بده|\s+دهید)?|ادامه[‌ ]اش(?:\s+رو)?(?:\s+بگو)?)[.!؟?\s]*$/u.test(assistantText);
        if (!directContinuation && (selectedCapabilities.length === 0 || selectedCapabilities.every((item) => ['text_chat', 'document_analysis', 'voice_input', 'record_creation'].includes(item)))) {
          const route = await requestAutoRoute({
            signal,
            messageText: assistantText,
            inputKind,
            forceNewThread: shouldStartProcessGuideThread,
          });
          plannedAutoRoute = route;
          if (route.agentPlan) {
            setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id ? {
              ...item,
              metadata: { ...(item.metadata || {}), agent_plan: route.agentPlan },
            } : item));
          }
          streamCapabilities = route.suggestedCapabilities;
          const capabilitySet = new Set(streamCapabilities);
          const hasClarificationQuestions = Array.isArray(route?.agentPlan?.clarification_questions)
            && route.agentPlan.clarification_questions.some((item: any) => String(item || '').trim());
          canStream = !hasClarificationQuestions
            && streamCapabilities.every((capability) => !NON_STREAM_CHAT_CAPABILITIES.has(capability));
          streamCapability = capabilitySet.has('legal_assistant')
            ? 'legal_assistant'
            : capabilitySet.has('deep_reasoning')
            ? 'deep_reasoning'
            : contextWithSelection.mode === 'record'
            ? 'record_chat'
            : 'dashboard_chat';
          if (route.primaryModelOnly && !hasAiStructuredAction(route.suggestedCapabilities)) {
            streamCapabilities = [];
            canStream = true;
            streamCapability = contextWithSelection.mode === 'record' ? 'record_chat' : 'dashboard_chat';
          }
        }
        if (canStream) {
          await runStreamingChat({
            action: 'chat_stream',
            capability: streamCapability,
            capabilities: streamCapabilities,
            ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
            message: assistantText,
            ...(interruptedText ? { userMessageText: text } : {}),
            inputKind,
            threadId: shouldStartProcessGuideThread ? null : threadId,
            forceNewThread: shouldStartProcessGuideThread,
            context: contextWithSelection,
            modelOverride: modelOverrideRef.current,
            primaryModelOnly: plannedAutoRoute?.primaryModelOnly === true,
          });
          return;
        }
      }

      const data = await (clarification ? invoke({
        action: clarification.form.actionType,
        message: assistantText,
        inputKind,
        threadId,
        context: contextWithSelection,
        ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
        modelOverride: modelOverrideRef.current,
        recordCreation: { moduleId: clarification.form.moduleId },
        clarification: { messageId: clarification.messageId, fieldAnswers: clarification.fieldAnswers },
        previewOnly: true,
      }) : plannedAutoRoute && !processOperationMode && !activeRecordCreationSchema
        ? executeAutoRoute({
          signal,
          messageText: assistantText,
          inputKind,
          forceNewThread: shouldStartProcessGuideThread,
          route: plannedAutoRoute,
          userMessageText: interruptedText ? text : undefined,
        })
        : invoke(processOperationMode ? {
        action: 'process_operation_from_prompt',
        capability: 'record_chat',
        capabilities: selectedCapabilities.filter((capability) => capability !== 'text_chat'),
        ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
        message: assistantText,
        inputKind,
        threadId: shouldStartProcessGuideThread ? null : threadId,
        forceNewThread: shouldStartProcessGuideThread,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        previewOnly: true,
      } : activeRecordCreationSchema ? {
        action: plannedRecordMutationMode === 'update' ? 'update_record_from_prompt' : 'create_record_from_prompt',
        outputMode: plannedRecordMutationMode === 'update' ? 'update_record' : 'create_record',
        capability: contextWithSelection.mode === 'record' ? 'record_chat' : 'dashboard_chat',
        capabilities: selectedCapabilities.filter((capability) => capability !== 'text_chat'),
        ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
        message: assistantText,
        inputKind,
        threadId: shouldStartProcessGuideThread ? null : threadId,
        forceNewThread: shouldStartProcessGuideThread,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        recordCreation: activeRecordCreationSchema,
        previewOnly: true,
      } : {
        action: 'chat',
        capability: selectedCapabilities.includes('pricing_adjustment')
          ? 'pricing_adjustment'
          : selectedCapabilities.includes('legal_assistant')
          ? 'legal_assistant'
          : selectedCapabilities.includes('deep_reasoning')
          ? 'deep_reasoning'
          : contextWithSelection.mode === 'record'
          ? 'record_chat'
          : 'dashboard_chat',
        capabilities: selectedCapabilities.filter((capability) => capability !== 'text_chat'),
        ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
        message: assistantText,
        inputKind,
        threadId: shouldStartProcessGuideThread ? null : threadId,
        forceNewThread: shouldStartProcessGuideThread,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
      }));
      if (data?.proposedAction?.id) setPendingAiAction(data.proposedAction);
      if (data.threadId) setThreadId(String(data.threadId));
      applyThreadTitleFromResponse(data, text);
      const savedReply = Array.isArray(data?.messages)
        ? (data.messages as ChatMessage[]).find(item => item.id === data.messageId && item.role === 'assistant')
        : undefined;
      if (data?.autoAction === 'generate_image') {
        if (data?.pending) {
          const serverMessages = Array.isArray(data?.messages) ? data.messages as ChatMessage[] : [];
          if (serverMessages.length) {
            setMessages((prev) => [
              ...prev.filter((item) => item.id !== userMessage.id && item.id !== thinkingMessage.id),
              ...serverMessages.map((item) => item.id === data.messageId
                ? { ...item, metadata: { ...(item.metadata || {}), server_message_id: data.messageId } }
                : item),
            ]);
          } else {
            setMessages((prev) => prev.map((item) => {
              if (item.id === userMessage.id) return { ...item, id: data.userMessageId || item.id };
              if (item.id === thinkingMessage.id) {
                return {
                  ...item,
                  id: data.messageId || item.id,
                  content: 'در حال ساخت تصویر...',
                  provider: data.provider || null,
                  model: data.model || null,
                  metadata: {
                    ...(item.metadata || {}),
                    pending_status: true,
                    capabilities: ['image_generation'],
                    kind: 'image_generation',
                    started_at: Date.now(),
                    server_message_id: data.messageId || null,
                  },
                };
              }
              return item;
            }));
          }
          return;
        }
        const newImageUrl = data?.image ? resolveAiAttachmentUrl(data.image) : '';
        if (newImageUrl) setImageEditSourceUrl(newImageUrl);
      }
      if (data?.autoAction === 'generate_video') {
        const videoId = String(data?.videoId || '').trim();
        setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
          ? {
            ...item,
            id: data?.messageId || item.id,
            content: 'در حال ساخت ویدیو... (ممکن است چند دقیقه طول بکشد)',
            provider: data.provider || null,
            model: data.model || null,
            metadata: {
              ...(item.metadata || {}),
              pending_status: true,
              capabilities: ['video_generation'],
              kind: 'video_generation',
              started_at: Date.now(),
              video_id: videoId,
              server_message_id: data?.messageId || null,
            },
          }
          : item));
        return;
      }
      setMessages((prev) => [
        ...prev.filter((item) => item.id !== thinkingMessage.id),
        {
          id: data.messageId || `assistant-${Date.now()}`,
          role: 'assistant',
          content: normalizeAiMessageText(data.answer) || (data?.autoAction === 'generate_voice_output' ? 'فایل صوتی آماده شد.' : 'پاسخی دریافت نشد.'),
            metadata: {
              ...(savedReply?.metadata || {}),
              usage: data.usage,
              clarification_questions: normalizeAiQuestions(data.questions?.length ? data.questions : savedReply?.metadata?.clarification_questions),
              clarification_form: data.clarificationForm ?? savedReply?.metadata?.clarification_form,
              ...(Array.isArray(data?.agentActivities) ? { agent_activities: data.agentActivities } : {}),
              ...(data?.agentPlan ? { agent_plan: data.agentPlan } : {}),
              ...(Array.isArray(data?.selectedAgents) ? { selected_agents: data.selectedAgents } : {}),
              ...(data?.primaryAgent ? { agent_key: data.primaryAgent } : {}),
              ...(data?.toneStyle ? { tone_style: data.toneStyle } : {}),
              ...(Array.isArray(data?.instagramMediaCards) && data.instagramMediaCards.length > 0
                ? { instagram_media_cards: data.instagramMediaCards }
                : {}),
              ...(Array.isArray(data?.reportCards) && data.reportCards.length > 0
                ? { report_cards: data.reportCards }
                : {}),
              attachments: Array.isArray(data.attachments) ? data.attachments : [],
            ...(data?.file ? { file: data.file } : {}),
            ...(data?.image ? { image: data.image } : {}),
          },
          provider: data.provider || null,
          model: data.model || null,
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (error: any) {
      if (signal.aborted) {
        setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
          ? {
            ...item,
            content: (item.metadata?.streaming ? normalizeAiMessageText(item.content) : '') || 'دریافت پاسخ متوقف شد.',
            metadata: {
              ...(item.metadata || {}),
              pending_status: false,
              streaming: false,
              stopped: true,
              source_user_text: text,
            },
          }
          : item));
        return;
      }
      const errorText = getAssistantErrorText(error, 'ارتباط با دستیار ناموفق بود.');
      message.error(errorText);
      if (clarification) {
        setMessages(prev => prev.filter(item => item.id !== userMessage.id && item.id !== thinkingMessage.id));
        return false;
      }
      const payload = error?.payload && typeof error.payload === 'object' ? error.payload : null;
      const payloadThreadId = String(payload?.threadId || payload?.thread?.id || '').trim();
      const serverMessages = Array.isArray(payload?.messages) ? payload.messages as ChatMessage[] : [];
      if (payloadThreadId && serverMessages.length) {
        setThreadId(payloadThreadId);
        setMessages((prev) => [
          ...prev.filter((item) => item.id !== userMessage.id && item.id !== thinkingMessage.id),
          ...serverMessages,
        ]);
        return;
      }
      if (!clarification) setInput(current => current || text);
      setMessages(prev => prev.map(item => item.id === thinkingMessage.id ? {
        ...item, content: errorText,
        metadata: { ...item.metadata, pending_status: false, streaming: false, failed: true },
      } : item));
    } finally {
      activeTurnRef.current = null;
      setStoppingTurn(false);
      setSubmitting(false);
    }
    return undefined;
  }, [activeRecordCreationSchema, applyThreadTitleFromResponse, callAssistant, callAssistantStream, contextWithSelection, effectiveAgents, executeAutoRoute, input, message, pendingAiAction, processOperationMode, requestAutoRoute, selectedCapabilities, setInput, threadId]);

  useEffect(() => {
    const prompt = String(initialPrompt || '').trim();
    if (!active || initialFile || !autoSubmitInitialPrompt || !prompt || submitting || loadingThread || (input.trim() && input.trim() !== prompt)) return;
    const expectedCapabilities = normalizeInitialCapabilities(initialCapabilities);
    const capabilitiesReady = expectedCapabilities.length === selectedCapabilities.length
      && expectedCapabilities.every((capability) => selectedCapabilities.includes(capability));
    const expectedRecordTarget = String(initialRecordCreationTargetModuleId || '').trim() || null;
    const recordTargetReady = String(recordCreationTargetModuleId || '') === String(expectedRecordTarget || '');
    if (!capabilitiesReady || !recordTargetReady) return;
    // A routed initial prompt must run only once. The active thread changes
    // when the user browses conversations, which is not a new analysis.
    const signature = `${normalizedInitialInputKind}:${prompt}:${String(initialVoipCallLogId || '').trim()}`;
    if (autoSubmittedInitialPromptRef.current === signature) return;
    autoSubmittedInitialPromptRef.current = signature;
    setInput('');
    void submitChat(prompt, normalizedInitialInputKind);
  }, [active, autoSubmitInitialPrompt, initialCapabilities, initialFile, initialPrompt, initialRecordCreationTargetModuleId, input, loadingThread, normalizedInitialInputKind, normalizedInitialThreadId, recordCreationTargetModuleId, selectedCapabilities, setInput, submitChat, submitting]);

  const submitImagePrompt = useCallback(async () => {
    const text = input.trim();
    if (!text || generatingImage || submitting) return;
    setInput('');
    const userMessage: ChatMessage = { id: `user-image-${Date.now()}`, role: 'user', content: text, created_at: new Date().toISOString(), metadata: { input_kind: 'image_prompt' } };
    const thinkingMessage: ChatMessage = {
      id: `assistant-image-pending-${Date.now()}`,
      role: 'assistant',
      content: 'در حال ساخت تصویر...',
      created_at: new Date().toISOString(),
      metadata: { pending_status: true, capabilities: ['image_generation'], kind: 'image_generation', started_at: Date.now(), prompt: text },
    };
    setMessages((prev) => [...prev, userMessage, thinkingMessage]);
    setGeneratingImage(true);
    try {
      const data = await callAssistant({
        action: 'generate_image',
        prompt: text,
        threadId,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
        sourceImages: composerImageSources,
        sourceImageUrls: imageEditSourceUrl ? [imageEditSourceUrl] : [],
      });
      if (data.threadId) setThreadId(String(data.threadId));
      if (data?.pending) {
        const serverMessages = Array.isArray(data?.messages) ? data.messages as ChatMessage[] : [];
        if (serverMessages.length) {
          setMessages((prev) => [
            ...prev.filter((item) => item.id !== userMessage.id && item.id !== thinkingMessage.id),
            ...serverMessages.map((item) => item.id === data.messageId
              ? { ...item, metadata: { ...(item.metadata || {}), server_message_id: data.messageId } }
              : item),
          ]);
        } else {
          setMessages((prev) => prev.map((item) => {
            if (item.id === userMessage.id) return { ...item, id: data.userMessageId || item.id };
            if (item.id === thinkingMessage.id) {
              return {
                ...item,
                id: data.messageId || item.id,
                provider: data.provider || null,
                model: data.model || null,
                metadata: { ...(item.metadata || {}), server_message_id: data.messageId || null },
              };
            }
            return item;
          }));
        }
        return;
      }
      const newImageUrl = data?.image ? resolveAiAttachmentUrl(data.image) : '';
      if (newImageUrl) setImageEditSourceUrl(newImageUrl);
      setMessages((prev) => [
        ...prev.filter((item) => item.id !== thinkingMessage.id),
        {
          id: data.messageId || `assistant-image-${Date.now()}`,
          role: 'assistant',
          content: normalizeAiMessageText(data.answer) || 'تصویر آماده شد.',
          metadata: { usage: data.usage,
              clarification_questions: normalizeAiQuestions(data.questions), image: data.image, capability: 'image_generation' },
          provider: data.provider || null,
          model: data.model || null,
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (error: any) {
      markPendingError(thinkingMessage.id, toFaErrorMessage(error, 'ارتباط قطع شد؛ در حال بررسی وضعیت ساخت…'));
    } finally {
      setGeneratingImage(false);
    }
  }, [callAssistant, composerImageSources, contextWithSelection, generatingImage, imageEditSourceUrl, input, markPendingError, mediaSettings, message, submitting, threadId]);

  const handleEditImage = useCallback((url: string) => {
    const clean = String(url || '').trim();
    if (!clean) return;
    setImageEditSourceUrl(clean);
    setSelectedCapabilities((prev) => prev.includes('image_generation') ? prev : [...prev, 'image_generation']);
    message.info('این تصویر مبنای اصلاح شد؛ تغییر موردنظر را بنویسید و «ساخت تصویر» را بزنید.');
  }, [message]);

  const submitVoiceOutputPrompt = useCallback(async () => {
    const text = input.trim();
    if (!text || generatingVoiceOutput || submitting) return;
    setInput('');
    const userMessage: ChatMessage = { id: `user-voice-output-${Date.now()}`, role: 'user', content: text, created_at: new Date().toISOString(), metadata: { input_kind: 'voice_output_prompt' } };
    const thinkingMessage: ChatMessage = {
      id: `assistant-voice-output-pending-${Date.now()}`,
      role: 'assistant',
      content: 'در حال تولید صدا...',
      created_at: new Date().toISOString(),
      metadata: { pending_status: true, capabilities: ['voice_output'], kind: 'voice_output', started_at: Date.now(), prompt: text },
    };
    setMessages((prev) => [...prev, userMessage, thinkingMessage]);
    setGeneratingVoiceOutput(true);
    try {
      const data = await callAssistant({
        action: 'generate_voice_output',
        text,
        threadId,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
      });
      if (data.threadId) setThreadId(String(data.threadId));
      setMessages((prev) => [
        ...prev.filter((item) => item.id !== thinkingMessage.id),
        {
          id: data.messageId || `assistant-voice-output-${Date.now()}`,
          role: 'assistant',
          content: normalizeAiMessageText(data.answer) || 'فایل صوتی آماده شد.',
          metadata: { usage: data.usage,
              clarification_questions: normalizeAiQuestions(data.questions), file: data.file, capability: 'voice_output' },
          provider: data.provider || null,
          model: data.model || null,
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (error: any) {
      markPendingError(thinkingMessage.id, toFaErrorMessage(error, 'ارتباط قطع شد؛ در حال بررسی وضعیت تولید صدا…'));
    } finally {
      setGeneratingVoiceOutput(false);
    }
  }, [callAssistant, contextWithSelection, generatingVoiceOutput, input, markPendingError, mediaSettings, message, submitting, threadId]);

  const submitVideoPrompt = useCallback(async () => {
    const text = input.trim();
    if (!text || generatingVideo || submitting) return;
    setInput('');
    const userMessage: ChatMessage = { id: `user-video-${Date.now()}`, role: 'user', content: text, created_at: new Date().toISOString(), metadata: { input_kind: 'video_prompt' } };
    const thinkingMessage: ChatMessage = {
      id: `assistant-video-pending-${Date.now()}`,
      role: 'assistant',
      content: 'در حال ساخت ویدیو... (ممکن است چند دقیقه طول بکشد)',
      created_at: new Date().toISOString(),
      metadata: { pending_status: true, capabilities: ['video_generation'], kind: 'video_generation', started_at: Date.now(), prompt: text },
    };
    setMessages((prev) => [...prev, userMessage, thinkingMessage]);
    setGeneratingVideo(true);
    try {
      // Create the async job, then hand off to the pending card's auto-poll.
      const data = await callAssistant({
        action: 'generate_video',
        prompt: text,
        threadId,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
        sourceImages: composerImageSources,
      });
      if (data.threadId) setThreadId(String(data.threadId));
      const videoId = String(data?.videoId || '').trim();
      setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
        ? { ...item, metadata: { ...(item.metadata || {}), video_id: videoId, server_message_id: data?.messageId || null } }
        : item));
    } catch (error: any) {
      markPendingError(thinkingMessage.id, toFaErrorMessage(error, 'ارتباط قطع شد؛ در حال بررسی وضعیت ساخت ویدیو…'));
    } finally {
      setGeneratingVideo(false);
    }
  }, [callAssistant, composerImageSources, contextWithSelection, generatingVideo, input, markPendingError, mediaSettings, message, submitting, threadId]);

  const submitDocumentPrompt = useCallback(async () => {
    const text = input.trim();
    if (!text || generatingDocument || submitting) return;
    const format = String(mediaSettings.format || 'docx');
    setInput('');
    const userMessage: ChatMessage = { id: `user-doc-${Date.now()}`, role: 'user', content: text, created_at: new Date().toISOString(), metadata: { input_kind: 'document_prompt' } };
    const thinkingMessage: ChatMessage = {
      id: `assistant-doc-pending-${Date.now()}`,
      role: 'assistant',
      content: `در حال ساخت فایل ${format.toUpperCase()}...`,
      created_at: new Date().toISOString(),
      metadata: { pending_status: true, capabilities: ['document_generation'], kind: 'document_generation', started_at: Date.now(), prompt: text },
    };
    setMessages((prev) => [...prev, userMessage, thinkingMessage]);
    setGeneratingDocument(true);
    try {
      const data = await callAssistant({
        action: 'generate_document',
        prompt: text,
        format,
        threadId,
        context: contextWithSelection,
        modelOverride: modelOverrideRef.current,
        settings: mediaSettings,
      });
      if (data.threadId) setThreadId(String(data.threadId));
      setMessages((prev) => [
        ...prev.filter((item) => item.id !== thinkingMessage.id),
        {
          id: data.messageId || `assistant-doc-${Date.now()}`,
          role: 'assistant',
          content: normalizeAiMessageText(data.answer) || 'فایل آماده شد.',
          metadata: { usage: data.usage,
              clarification_questions: normalizeAiQuestions(data.questions), file: data.file, capability: 'document_generation', format: data.format || format },
          provider: data.provider || null,
          model: data.model || null,
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (error: any) {
      markPendingError(thinkingMessage.id, toFaErrorMessage(error, 'ارتباط قطع شد؛ در حال بررسی وضعیت ساخت فایل…'));
    } finally {
      setGeneratingDocument(false);
    }
  }, [callAssistant, contextWithSelection, generatingDocument, input, markPendingError, mediaSettings, message, submitting, threadId]);

  const queueUploadedFile = useCallback(async (filePrompt: AiUploadedFilePrompt) => {
    setBundleInputs((prev) => [
      ...prev,
      {
        id: `file-${Date.now()}-${prev.length}`,
        type: isAiImageFilePrompt(filePrompt) ? 'image' : isAiAudioFilePrompt(filePrompt) ? 'audio' : 'file',
        label: filePrompt.fileName || 'فایل پیوست',
        file: filePrompt,
      },
    ]);
  }, []);

  const queueUploadedFiles = useCallback(async (filePrompts: AiUploadedFilePrompt[]) => {
    const nextFiles = (filePrompts || []).filter((item) => String(item?.fileName || '').trim());
    if (!nextFiles.length) return;
    setBundleInputs((prev) => [
      ...prev,
      ...nextFiles.map((filePrompt, index) => ({
        id: `file-${Date.now()}-${prev.length + index}`,
        type: isAiImageFilePrompt(filePrompt) ? 'image' as const : isAiAudioFilePrompt(filePrompt) ? 'audio' as const : 'file' as const,
        label: filePrompt.fileName || 'فایل پیوست',
        file: filePrompt,
      })),
    ]);
  }, []);

  const queueVoiceInput = useCallback(async (voice: RecordedVoice) => {
    setBundleInputs((prev) => [
      ...prev,
      {
        id: `voice-${Date.now()}-${prev.length}`,
        type: 'voice',
        label: `فایل صوتی ${Math.max(1, Math.round(Number(voice.durationMs || 0) / 1000)).toLocaleString('fa-IR')} ثانیه`,
        voice,
      },
    ]);
  }, []);

  const removeBundleInput = useCallback((id: string) => {
    setBundleInputs((prev) => {
      const removed = prev.filter((item) => item.id === id);
      revokeBundleInputPreviewUrls(removed);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const bundlePreviewItems = useMemo<ComposerAttachmentChipItem[]>(() => bundleInputs.map((item) => ({
    id: item.id,
    name: item.label || ((item.type === 'voice' || item.type === 'audio') ? 'فایل صوتی' : item.file.fileName || 'فایل پیوست'),
    mimeType: item.type === 'voice' ? item.voice.mimeType : item.file.mimeType,
    fileType: item.type === 'voice' || item.type === 'audio' ? 'voice' : item.type === 'image' ? 'image' : 'file',
    url: item.type === 'voice'
      ? (item.voice.previewUrl || null)
      : ((item.type === 'image' || item.type === 'audio') ? (item.file.data || item.file.url || null) : null),
    subtitle: null,
    sizeText: item.type === 'voice'
      ? `${Math.max(1, Math.round(Number(item.voice.durationMs || 0) / 1000)).toLocaleString('fa-IR')} ثانیه`
      : `${Math.max(1, Math.round(Number(item.file.size || 0) / 1024)).toLocaleString('fa-IR')} کیلوبایت`,
    loading: false,
    onRemove: submitting ? null : () => removeBundleInput(item.id),
    removeDisabled: submitting,
  })), [bundleInputs, removeBundleInput, submitting]);

  const submitTaskBundle = useCallback(async (rawText?: string, interruptedText?: string) => {
    const prompt = (rawText ?? input).trim();
    if (activeTurnRef.current || (!prompt && bundleInputs.length === 0)) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const assistantPrompt = interruptedText ? buildSteeredAssistantPrompt(interruptedText, prompt)
      : pendingAiAction && (activeRecordCreationSchema || ['manage_agent_task', 'agent_task_batch', 'manage_report_definition', 'manage_workflow'].includes(pendingAiAction.actionType)) && prompt
      ? buildPendingActionRevisionPrompt(pendingAiAction, prompt)
      : prompt;
    activeTurnRef.current = { controller, text: assistantPrompt };
    const effectiveCapabilities = (() => {
      const next = [...selectedCapabilities];
      if (selectedCapabilities.length > 0 && bundleInputs.some((item) => item.type === 'file' || item.type === 'image') && !next.includes('document_analysis')) {
        next.push('document_analysis' as AiComposerCapability);
      }
      if (selectedCapabilities.length > 0 && bundleInputs.some((item) => item.type === 'voice' || item.type === 'audio') && !next.includes('voice_input')) {
        next.push('voice_input' as AiComposerCapability);
      }
      return next;
    })();
    if (rawText === undefined) setInput('');
    setPendingAiAction(null);
    const userMessage: ChatMessage = {
      id: `user-bundle-${Date.now()}`,
      role: 'user',
      content: prompt || '',
      created_at: new Date().toISOString(),
      metadata: {
        input_kind: 'task_bundle',
        attachments: buildBundleMessageAttachments(bundleInputs),
        bundle_inputs: bundleInputs.map((item) => item.type === 'voice'
          ? { type: item.type, label: item.label, durationMs: item.voice.durationMs, mimeType: item.voice.mimeType }
          : {
            type: item.type,
            label: item.label,
            name: item.file.fileName,
            filename: item.file.fileName,
            mimeType: item.file.mimeType,
            size: item.file.size,
            url: item.file.url || null,
            data: item.file.data || null,
            assetId: item.file.assetId || null,
            entryId: item.file.entryId || null,
            moduleId: item.file.moduleId || null,
            recordId: item.file.recordId || null,
          }),
      },
    };
    const thinkingMessage: ChatMessage = {
      id: `assistant-bundle-pending-${Date.now()}`,
      role: 'assistant',
      content: buildTaskBundlePendingStatusText(bundleInputs, effectiveCapabilities),
      created_at: new Date().toISOString(),
      metadata: {
        pending_status: true,
        capabilities: effectiveCapabilities.length > 0 ? effectiveCapabilities : ['auto_router'],
        kind: bundleInputs.some((item) => item.type === 'file' || item.type === 'image')
          ? 'document_analysis'
          : bundleInputs.some((item) => item.type === 'voice' || item.type === 'audio')
            ? 'voice_input'
            : 'auto_router',
        started_at: Date.now(),
      },
    };
    setMessages((prev) => [...prev, userMessage, thinkingMessage]);
    setSubmitting(true);
    try {
      const inputs = await buildBundleInputPayloads();
      signal.throwIfAborted();
      const recordRoute = activeRecordCreationSchema
        ? await requestAutoRoute({
          signal,
          messageText: assistantPrompt,
          inputKind: 'task_bundle',
          bundlePayload: inputs,
        })
        : null;
      const recordMutationMode = pendingAiAction?.actionType === 'update_record_from_prompt'
        ? 'update'
        : recordRoute?.mutationMode === 'update'
          ? 'update'
          : 'create';
      if (recordRoute?.agentPlan) {
        setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id ? {
          ...item,
          metadata: { ...(item.metadata || {}), agent_plan: recordRoute.agentPlan },
        } : item));
      }
      const data = await (effectiveCapabilities.every((item) => ['text_chat', 'document_analysis', 'voice_input', 'record_creation'].includes(item)) && !processOperationMode && !activeRecordCreationSchema
        ? executeAutoRoute({
          signal,
          messageText: assistantPrompt,
          inputKind: 'task_bundle',
          bundlePayload: inputs,
          userMessageText: interruptedText ? prompt : undefined,
        })
        : callAssistant({
          action: 'run_task_bundle',
          capabilities: effectiveCapabilities,
          ...(effectiveAgents.length ? { agents: effectiveAgents } : {}),
          message: assistantPrompt || (activeRecordCreationSchema ? 'از ورودی‌های پیوست‌شده یک رکورد جدید بساز.' : processOperationMode ? 'با توجه به ورودی‌های پیوست‌شده، اقدام لازم را پیشنهاد بده.' : 'ورودی‌های پیوست‌شده را تحلیل کن.'),
          userMessageText: interruptedText ? prompt : assistantPrompt,
          inputKind: 'task_bundle',
          bundle: { inputs },
          voipCallLogId: String(initialVoipCallLogId || '').trim() || null,
          threadId,
          context: contextWithSelection,
          modelOverride: modelOverrideRef.current,
          settings: mediaSettings,
          recordCreation: activeRecordCreationSchema,
          recordMutationMode,
          previewOnly: true,
        }, signal));
      if (data?.proposedAction?.id) setPendingAiAction(data.proposedAction);
      if (data.threadId) setThreadId(String(data.threadId));
      if (data?.autoAction === 'generate_image') {
        if (data?.pending) {
          const serverMessages = Array.isArray(data?.messages) ? data.messages as ChatMessage[] : [];
          if (serverMessages.length) {
            setMessages(serverMessages);
          } else {
            setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
              ? {
                ...item,
                id: data.messageId || item.id,
                content: 'در حال ساخت تصویر...',
                provider: data.provider || null,
                model: data.model || null,
                metadata: {
                  ...(item.metadata || {}),
                  pending_status: true,
                  capabilities: ['image_generation'],
                  kind: 'image_generation',
                  started_at: Date.now(),
                  server_message_id: data.messageId || null,
                },
              }
              : item));
          }
          setBundleInputs((prev) => {
            revokeBundleInputPreviewUrls(prev);
            return [];
          });
          return;
        }
        const newImageUrl = data?.image ? resolveAiAttachmentUrl(data.image) : '';
        if (newImageUrl) setImageEditSourceUrl(newImageUrl);
      }
      if (data?.autoAction === 'generate_video') {
        const videoId = String(data?.videoId || '').trim();
        setMessages((prev) => prev.map((item) => item.id === thinkingMessage.id
          ? {
            ...item,
            id: data?.messageId || item.id,
            content: 'در حال ساخت ویدیو... (ممکن است چند دقیقه طول بکشد)',
            provider: data.provider || null,
            model: data.model || null,
            metadata: {
              ...(item.metadata || {}),
              pending_status: true,
              capabilities: ['video_generation'],
              kind: 'video_generation',
              started_at: Date.now(),
              video_id: videoId,
              server_message_id: data?.messageId || null,
            },
          }
          : item));
        setBundleInputs((prev) => {
          revokeBundleInputPreviewUrls(prev);
          return [];
        });
        return;
      }
      const serverMessages = Array.isArray(data?.messages) ? data.messages as ChatMessage[] : [];
      const hasVisibleAssistantReply = serverMessages.some((item) => item?.role === 'assistant');
      if (serverMessages.length && hasVisibleAssistantReply) {
        setMessages(serverMessages.map(item => item.id === data.messageId && item.role === 'assistant'
          ? {
            ...item,
            metadata: {
              ...item.metadata,
              ...(data.agentActivities?.length ? { agent_activities: data.agentActivities } : {}),
              ...(data.questions?.length ? { clarification_questions: normalizeAiQuestions(data.questions) } : {}),
              ...(data.clarificationForm ? { clarification_form: data.clarificationForm } : {}),
            },
          }
          : item));
      } else {
        setMessages((prev) => [
          ...(serverMessages.length
            ? serverMessages
            : prev.filter((item) => item.id !== thinkingMessage.id)),
          {
            id: data.messageId || `assistant-bundle-${Date.now()}`,
            role: 'assistant',
            content: normalizeAiMessageText(data.answer) || (data?.autoAction === 'generate_voice_output' ? 'فایل صوتی آماده شد.' : 'نتیجه آماده شد.'),
            metadata: {
              usage: data.usage,
              clarification_questions: normalizeAiQuestions(data.questions),
              clarification_form: data.clarificationForm,
              ...(Array.isArray(data?.agentActivities) ? { agent_activities: data.agentActivities } : {}),
              ...(data?.agentPlan ? { agent_plan: data.agentPlan } : {}),
              ...(Array.isArray(data?.selectedAgents) ? { selected_agents: data.selectedAgents } : {}),
              ...(data?.primaryAgent ? { agent_key: data.primaryAgent } : {}),
              ...(data?.toneStyle ? { tone_style: data.toneStyle } : {}),
              ...(Array.isArray(data?.instagramMediaCards) && data.instagramMediaCards.length > 0
                ? { instagram_media_cards: data.instagramMediaCards }
                : {}),
              ...(Array.isArray(data?.reportCards) && data.reportCards.length > 0
                ? { report_cards: data.reportCards }
                : {}),
              capability: activeRecordCreationSchema ? 'record_creation' : processOperationMode ? 'process_operation' : (bundleInputs.some((item) => item.type === 'file' || item.type === 'image') ? 'document_analysis' : 'text_chat'),
              ...(data?.file ? { file: data.file } : {}),
              ...(data?.image ? { image: data.image } : {}),
            },
            provider: data.provider || null,
            model: data.model || null,
            created_at: new Date().toISOString(),
          },
        ]);
      }
      setBundleInputs((prev) => {
        revokeBundleInputPreviewUrls(prev);
        return [];
      });
    } catch (error: any) {
      if (signal.aborted) {
        setMessages(prev => prev.map(item => item.id === thinkingMessage.id ? {
          ...item, content: 'دریافت پاسخ متوقف شد.',
          metadata: { ...item.metadata, pending_status: false, streaming: false, stopped: true },
        } : item));
        return;
      }
      setInput(current => current || prompt);
      const errorText = getAssistantErrorText(error, 'ارسال درخواست هوش مصنوعی ناموفق بود.');
      const payload = error?.payload && typeof error.payload === 'object' ? error.payload : null;
      const payloadThreadId = String(payload?.threadId || payload?.thread?.id || '').trim();
      const serverMessages = Array.isArray(payload?.messages) ? payload.messages as ChatMessage[] : [];
      if (payloadThreadId) setThreadId(payloadThreadId);
      if (serverMessages.length) {
        // The server may already have persisted both the user turn and its
        // error message. Keep them visible instead of clearing the chat.
        setMessages((prev) => [
          ...prev.filter((item) => item.id !== userMessage.id && item.id !== thinkingMessage.id),
          ...serverMessages,
        ]);
      } else {
        setMessages((prev) => [
          ...prev.filter((item) => item.id !== thinkingMessage.id),
          {
            id: `assistant-bundle-error-${Date.now()}`,
            role: 'assistant',
            content: errorText,
            metadata: { failed: true },
            created_at: new Date().toISOString(),
          },
        ]);
      }
      message.error(errorText);
    } finally {
      activeTurnRef.current = null;
      setStoppingTurn(false);
      setSubmitting(false);
    }
  }, [activeRecordCreationSchema, buildBundleInputPayloads, bundleInputs, callAssistant, contextWithSelection, effectiveAgents, executeAutoRoute, initialVoipCallLogId, input, message, pendingAiAction, processOperationMode, requestAutoRoute, selectedCapabilities, threadId]);

  useEffect(() => {
    if (!active || !followUpToSend || submitting || followUpToSend.scope !== followUpScope) return;
    setFollowUpToSend(null);
    if (shouldUseTaskBundle) void submitTaskBundle(followUpToSend.text, followUpToSend.interruptedText);
    else void submitChat(followUpToSend.text, 'text', undefined, followUpToSend.interruptedText);
  }, [active, followUpToSend, followUpScope, shouldUseTaskBundle, submitChat, submitTaskBundle, submitting]);

  useEffect(() => {
    if (!active || !autoSubmitInitialPrompt || !initialFile || submitting || loadingThread || bundleInputs.length === 0) return;
    const fileName = String(initialFile.fileName || '').trim();
    // The initial request belongs to the route, not the selected conversation.
    // Including the active thread here retriggered VoIP analysis whenever the
    // user switched conversations while this page remained mounted.
    const fileIdentity = String((initialFile as any).assetId || (initialFile as any).entryId || (initialFile as any).url || fileName).trim();
    const signature = `${fileIdentity}:${String(initialFile.message || initialPrompt || '').trim()}:${String(initialVoipCallLogId || '').trim()}`;
    if (!fileName || autoSubmittedInitialBundleRef.current === signature) return;
    const storageKey = `taze-ai-initial-audio:${window.location.pathname}:${signature}`;
    try {
      if (window.sessionStorage.getItem(storageKey) === 'submitted') {
        autoSubmittedInitialBundleRef.current = signature;
        return;
      }
    } catch { /* storage can be unavailable in privacy mode */ }
    autoSubmittedInitialBundleRef.current = signature;
    void submitTaskBundle().then(() => {
      try { window.sessionStorage.setItem(storageKey, 'submitted'); } catch { /* ignore storage failures */ }
    });
  }, [active, autoSubmitInitialPrompt, bundleInputs.length, initialFile, initialPrompt, loadingThread, normalizedInitialThreadId, submitTaskBundle, submitting]);

  const confirmPendingAiAction = useCallback(async () => {
    const actionId = String(pendingAiAction?.id || '').trim();
    if (!actionId) return;
    setConfirmingAiAction(true);
    try {
      if (String(pendingAiAction?.actionType || '') === 'confirm_generation') {
        const confirmBody = pendingAiAction?.confirmBody && typeof pendingAiAction.confirmBody === 'object'
          ? pendingAiAction.confirmBody
          : null;
        if (!confirmBody?.action) throw new Error('دستور ساخت برای تایید کامل نیست.');
        const generationKind = String(pendingAiAction?.generationKind || '').trim();
        const finalConfirmBody: Record<string, any> = {
          ...confirmBody,
          modelOverride: modelOverrideRef.current || confirmBody.modelOverride || null,
          composerPreferences: buildComposerPreferences(),
        };
        if (rememberGenerationPreference && generationKind) {
          const nextSkipPreferences = {
            ...skipGenerationConfirmationByKind,
            [generationKind]: true,
          };
          setSkipGenerationConfirmationByKind(nextSkipPreferences);
          finalConfirmBody.composerPreferences = {
            ...finalConfirmBody.composerPreferences,
            skipGenerationConfirmationByKind: nextSkipPreferences,
          };
        }
        if (generationKind === 'image_generation') {
          finalConfirmBody.settings = mediaSettings;
          finalConfirmBody.sourceImages = Array.isArray(confirmBody.sourceImages) && confirmBody.sourceImages.length
            ? confirmBody.sourceImages
            : composerImageSources;
          finalConfirmBody.sourceImageUrls = Array.isArray(confirmBody.sourceImageUrls) && confirmBody.sourceImageUrls.length
            ? confirmBody.sourceImageUrls
            : imageEditSourceUrl ? [imageEditSourceUrl] : [];
        } else if (generationKind === 'video_generation') {
          finalConfirmBody.settings = mediaSettings;
          finalConfirmBody.sourceImages = Array.isArray(confirmBody.sourceImages) && confirmBody.sourceImages.length
            ? confirmBody.sourceImages
            : composerImageSources;
        } else if (generationKind === 'voice_output') {
          finalConfirmBody.settings = mediaSettings;
        } else if (generationKind === 'document_generation') {
          finalConfirmBody.settings = mediaSettings;
          finalConfirmBody.format = String(mediaSettings.format || confirmBody.format || 'docx');
        }
        const data = await callAssistant(finalConfirmBody);
        message.success('درخواست تایید شد و اجرا شد.');
        setPendingAiAction(null);
        const nextThreadId = String(data?.threadId || finalConfirmBody?.threadId || threadId || '').trim();
        if (data?.threadId) setThreadId(String(data.threadId));
        if (rememberGenerationPreference && generationKind && nextThreadId) {
          await callAssistant({
            action: 'save_agent_confirmation_grant',
            threadId: nextThreadId,
            operatorKey: generationKind,
          }).catch(() => undefined);
        }
        if (nextThreadId) {
          await loadThread(nextThreadId);
        }
        setBundleInputs((prev) => {
          revokeBundleInputPreviewUrls(prev);
          return [];
        });
        return;
      }
      const proposedRecords = Array.isArray(pendingAiAction?.proposedPayload?.records)
        ? pendingAiAction.proposedPayload.records.filter((record: any) => record?.selected !== false)
        : null;
      if (Array.isArray(proposedRecords) && proposedRecords.length === 0) {
        throw new Error('حداقل یک رکورد را برای اجرا انتخاب کنید.');
      }
      const proposedOperations = Array.isArray(pendingAiAction?.operations)
        ? pendingAiAction.operations
            .map((_operation: any, index: number) => index)
            .filter((index: number) => pendingAiAction?.selectedOperationIndexes?.includes?.(index) !== false)
        : null;
      if (Array.isArray(proposedOperations) && proposedOperations.length === 0) {
        throw new Error('حداقل یک اقدام را برای اجرا انتخاب کنید.');
      }
      const data = await callAssistant({
        action: 'confirm_action',
        actionLogId: actionId,
        ...(pendingAiAction?.actionType === 'agent_task_batch' ? {
          actionLogIds: pendingAiAction.actions.filter((item: any) => item.selected !== false).map((item: any) => item.id),
          proposedTasks: Object.fromEntries(pendingAiAction.actions.filter((item: any) => item.selected !== false).map((item: any) => [item.id, item.payload])),
        } : {}),
        proposedTask: pendingAiAction?.actionType === 'manage_agent_task' ? pendingAiAction.payload : undefined,
        proposedReport: pendingAiAction?.actionType === 'manage_report_definition' ? pendingAiAction.payload : undefined,
        proposedWorkflow: pendingAiAction?.actionType === 'manage_workflow' ? pendingAiAction.payload : undefined,
        proposedRecords,
        selectedOperationIndexes: proposedOperations,
        operationEdits: pendingAiAction?.operationEdits,
      });
      const executedRecords = [
        ...(data?.createdRecords || data?.created_records || []),
        ...(data?.updatedRecords || data?.updated_records || []),
      ];
      const executedOperationCount = Array.isArray(data?.operations) ? data.operations.length : 0;
      const updatedCalendars = new Set<string>((Array.isArray(data?.operations) ? data.operations : [])
        .filter((operation: any) => operation?.calendar_id)
        .map((operation: any) => String(operation.calendar_id)));
      updatedCalendars.forEach((calendarId) => {
        window.dispatchEvent(new CustomEvent('content-calendar-draft-saved', { detail: { calendarId } }));
      });
      const requiresRecordOrProcessResult = Boolean(pendingRecordMutationType || pendingProcessOperations.length > 0);
      if (
        (data?.executed !== true && data?.success !== true)
        || (requiresRecordOrProcessResult && executedRecords.length === 0 && executedOperationCount === 0)
      ) {
        throw new Error('ثبت یا ویرایش رکورد نتیجه قابل تایید نداشت.');
      }
      if (executedRecords.length) setAnimatedReceiptId(actionId);
      message.success(
        executedOperationCount > 0
          ? `${executedOperationCount.toLocaleString('fa-IR')} اقدام با موفقیت اجرا شد.`
          : executedRecords.length > 0
          ? `${executedRecords.length.toLocaleString('fa-IR')} رکورد با موفقیت ثبت یا ویرایش شد.`
          : String(data?.message || 'اقدام پیشنهادی با موفقیت تایید و اجرا شد.'),
      );
      setPendingAiAction(null);
      await loadThread();
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'اجرای اقدام تاییدشده ناموفق بود.'));
      if (pendingAiAction?.actionType === 'process_operation_from_prompt' && error?.payload?.reviewRequired !== true) {
        const receipt = error?.payload;
        if (receipt?.partial === true && (receipt.created_records?.length || receipt.updated_records?.length)) {
          setAnimatedReceiptId(actionId);
        }
        setPendingAiAction(null);
        await loadThread();
      }
    } finally {
      setConfirmingAiAction(false);
    }
  }, [buildComposerPreferences, callAssistant, composerImageSources, imageEditSourceUrl, loadThread, mediaSettings, message, pendingAiAction, rememberGenerationPreference, skipGenerationConfirmationByKind, threadId]);

  const saveThreadTitle = useCallback(async () => {
    if (renamingThreadRef.current) return;
    const nextTitle = String(draftThreadTitle || '').trim();
    if (!threadId) {
      setEditingThreadTitle(false);
      setThreadTitle(nextTitle || 'گفتگوی هوش مصنوعی');
      return;
    }
    if (!nextTitle) {
      message.warning?.('عنوان گفتگو نمی‌تواند خالی باشد.');
      setDraftThreadTitle(threadTitle);
      return;
    }
    if (nextTitle === threadTitle) {
      setEditingThreadTitle(false);
      return;
    }
    renamingThreadRef.current = true;
    setRenamingThread(true);
    try {
      const data = await callAssistant({
        action: 'rename_thread',
        threadId,
        title: nextTitle,
      });
      setThreadTitle(nextTitle);
      setDraftThreadTitle(nextTitle);
      setEditingThreadTitle(false);
      onThreadRenamed?.(threadId, nextTitle, data?.thread || null);
      message.success?.('عنوان گفتگو به‌روزرسانی شد.');
    } catch (error: any) {
      message.error?.(toFaErrorMessage(error, 'تغییر عنوان گفتگو ناموفق بود.'));
    } finally {
      renamingThreadRef.current = false;
      setRenamingThread(false);
    }
  }, [callAssistant, draftThreadTitle, message, onThreadRenamed, threadId, threadTitle]);

  const cancelThreadTitleEdit = useCallback(() => {
    setDraftThreadTitle(threadTitle || 'گفتگوی هوش مصنوعی');
    setEditingThreadTitle(false);
  }, [threadTitle]);

  const clearThread = useCallback(async () => {
    if (deletingThreadRef.current) return;
    if (!threadId) {
      setMessages([]);
      return;
    }
    deletingThreadRef.current = true;
    setDeletingThread(true);
    try {
      const data = await callAssistant({
        action: 'delete_thread',
        threadId,
      });
      if (data?.archived === false && data?.deleted === false) {
        throw new Error('گفتگو پیدا نشد یا اجازه حذف آن را ندارید.');
      }
      const deletedThreadId = threadId;
      if (draftScope) {
        deleteAiThreadDraft(draftScope, deletedThreadId);
        rememberAiDraftConversation(draftScope, draftContextKey, null);
      }
      setThreadId(null);
      setThreadContext(null);
      setMessages([]);
      setThreadTitle('گفتگوی هوش مصنوعی');
      setDraftThreadTitle('گفتگوی هوش مصنوعی');
      onThreadDeleted?.(deletedThreadId);
      message.success?.('گفتگو حذف شد.');
    } catch (error: any) {
      message.error?.(toFaErrorMessage(error, 'حذف گفتگو ناموفق بود.'));
    } finally {
      deletingThreadRef.current = false;
      setDeletingThread(false);
    }
  }, [callAssistant, draftContextKey, draftScope, message, onThreadDeleted, threadId]);

  const startFreshConversation = useCallback(() => {
    if (submitting || loadingThread) return;
    setThreadListOpen(false);
    setQueuedFollowUp(null);
    setFollowUpToSend(null);
    setCanDeleteThreadMessages(true);
    if (onNewConversation) {onNewConversation();return;}
    if (conversationContext.mode==='record') restoredRecordThreadScopeRef.current=`${conversationContext.moduleId}:${conversationContext.recordId}`;
    if (draftScope) rememberAiDraftConversation(draftScope, draftContextKey, null);
    setThreadId(null);setThreadContext(null);setMessages([]);setThreadTitle('');setDraftThreadTitle('');setPendingAiAction(null);
    setImageEditSourceUrl(null);
    setBundleInputs(previous => {revokeBundleInputPreviewUrls(previous);return [];});
  },[submitting,loadingThread,onNewConversation,conversationContext.mode,conversationContext.moduleId,conversationContext.recordId,draftScope,draftContextKey]);

  const saveThreadSharing = useCallback(async () => {
    if (!threadId || sharingThread) return;
    setSharingThread(true);
    try {
      const selected = sharedIdentityTokens
        .map((token) => String(token || '').trim())
        .filter(Boolean);
      const sharedUserIds = selected.filter((token) => token.startsWith('user:')).map((token) => token.slice(5));
      const sharedRoleIds = selected.filter((token) => token.startsWith('role:')).map((token) => token.slice(5));
      const data = await callAssistant({ action: 'share_thread', threadId, sharedUserIds, sharedRoleIds });
      if (data?.success === false) throw new Error(String(data?.message || 'اشتراک‌گذاری گفتگو ناموفق بود.'));
      const shared = data?.thread?.is_shared === true;
      setThreadIsShared(shared);
      if (data?.thread) onThreadUpserted?.(data.thread);
      setShareOpen(false);
      message.success(shared ? 'دسترسی گفتگو به‌روزرسانی شد.' : 'اشتراک‌گذاری گفتگو برداشته شد.');
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'اشتراک‌گذاری گفتگو ناموفق بود.'));
    } finally {
      setSharingThread(false);
    }
  }, [callAssistant, message, onThreadUpserted, sharedIdentityTokens, sharingThread, threadId]);

  const deleteConversationMessage = useCallback(async (item: ChatMessage) => {
    if (!threadId || deletingMessageId || submitting) return;
    setDeletingMessageId(item.id);
    try {
      const result = await callAssistant({ action: 'delete_conversation_message', threadId, messageId: item.id });
      setMessages(current => current.filter(entry => entry.id !== item.id));
      const rejected = new Set<string>(result?.rejectedActionIds || []);
      setPendingAiAction((current: { id?: unknown; actionType?: string; actions?: Array<{ id?: unknown }> } | null) => {
        const wasRejected = current && (rejected.has(String(current.id)) ||
          (current.actionType === 'agent_task_batch' && current.actions?.some(action => rejected.has(String(action.id)))));
        return wasRejected ? null : current;
      });
      message.success('پیام حذف شد.');
    } catch (error) {
      message.error(toFaErrorMessage(error, 'حذف پیام انجام نشد.'));
    } finally {
      setDeletingMessageId(null);
    }
  }, [callAssistant, deletingMessageId, message, submitting, threadId]);

  // Keep rich message cards stable while typing in the composer.
  const renderMessage = useCallback((item: ChatMessage, index: number) => {
    const isUser = item.role === 'user';
    const messageAuthor = item.metadata?.author && typeof item.metadata.author === 'object' ? item.metadata.author : null;
    const authorName = String(messageAuthor?.name || '').trim() || currentUserView.name;
    const authorAvatarUrl = String(messageAuthor?.avatar_url || '').trim() || currentUserView.avatarUrl;
    const usageText = !isUser ? formatUsageMetadata(item.metadata?.usage || item.metadata, orgCurrency) : '';
    const attachments = extractAiMessageAttachments(item);
    const rawMessageText = isUser ? removeAiAttachmentCaptions(normalizeAiMessageText(item.content), attachments) : normalizeAiMessageText(item.content);
    const presentation = !isUser ? presentAiQuestionResponse(rawMessageText) : { answer: rawMessageText, questions: [] };
    const questions = isUser ? [] : normalizeAiQuestions(item.metadata?.clarification_questions || presentation.questions);
    const clarificationForm = item.metadata?.clarification_form as AiQuestionForm | undefined;
    const messageText = !isUser && item.metadata?.streaming === true && /^\s*(?:```json\s*)?\{/.test(rawMessageText)
      ? 'در حال آماده‌سازی پاسخ…' : presentation.answer;
    const pendingKind = getPendingGenerationKind(item);
    const retryText = !isUser
      ? normalizeAiMessageText([...messages].slice(0, index).reverse().find((messageItem) => messageItem.role === 'user')?.content)
      : '';
    const isStreaming = !isUser && item.metadata?.streaming === true;
    const isFailed = !isUser && (item.metadata?.failed === true || item.metadata?.incomplete === true);
    const isStopped = !isUser && item.metadata?.stopped === true;
    const waitingForResponse = !isUser && item.metadata?.pending_status === true && !isFailed && !isStopped && (!isStreaming || !messageText.trim());
    const activeAgents: AiAgentActivity[] = (Array.isArray(item.metadata?.agent_activities) ? item.metadata.agent_activities : []).map(parseAiAgentActivity).filter((activity: AiAgentActivity | null): activity is AiAgentActivity => Boolean(activity));
    const capabilities = Array.isArray(item.metadata?.capabilities) ? item.metadata.capabilities : [];
    const effectiveAgentKey = (
      item.metadata?.agent_key
      || item.metadata?.agent_id
      || (selectedAgents.length === 1 ? selectedAgents[0] : null)
      || (initialAgents?.length === 1 ? initialAgents[0] : null)
      || 'lead_orchestrator'
    ) as AgentKey;
    const isFreeConversation = item.metadata?.free_chat === true || capabilities.includes('free_chat');
    const agentDef = isFreeConversation ? null : getAgentDefinition(effectiveAgentKey);
    const agentTitle = isFreeConversation ? 'گفتگوی آزاد' : effectiveAgentKey === 'lead_orchestrator' ? personalTitle : agentDef?.titleFa || personalTitle;
    const rawSelectedAgents = Array.isArray(item.metadata?.selected_agents) ? item.metadata.selected_agents : [];
    const collaboratingAgents = isFreeConversation ? [] : Array.from(new Set(
      [effectiveAgentKey, ...rawSelectedAgents]
        .map((k) => getAgentDefinition(k as AgentKey))
        .filter((d): d is NonNullable<typeof d> => Boolean(d)),
    ));
    const respondingAgent = resolveAiAgentId(item.metadata?.agent_id || item.metadata?.capability || capabilities[0]);
    return (
      <div
        key={item.id}
        className={`flex w-full items-start gap-2.5 my-2.5 ${isUser ? 'justify-start flex-row' : 'justify-end flex-row-reverse'}`}
      >
        {isUser ? (
          <ProfileAvatar size={28} src={authorAvatarUrl} name={authorName} icon={<UserOutlined />} className="shrink-0 mt-0.5" />
        ) : (
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-900 shadow-sm overflow-hidden mt-0.5"
            style={{ borderColor: agentDef?.badgeColor ? `${agentDef.badgeColor}90` : undefined }}
            title={agentTitle}
          >
            <AiAgentCameoFigure
              agentKey={effectiveAgentKey}
              size={24}
              accentColor={agentDef?.badgeColor}
            />
          </div>
        )}
        <div className={`ai-chat-message-column ${isUser ? 'is-user items-start max-w-[85%] sm:max-w-[78%]' : 'is-assistant items-end max-w-[90%] sm:max-w-[84%]'} flex flex-col min-w-0`}>
          {!isUser ? (
            <div className="mb-1 flex flex-wrap items-center justify-end gap-1.5 self-stretch text-[11px]">
              {collaboratingAgents.length > 1 ? (
                collaboratingAgents.map((colDef) => (
                  <span
                    key={colDef.key}
                    className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      borderColor: `${colDef.badgeColor}40`,
                      backgroundColor: `${colDef.badgeColor}14`,
                      color: colDef.badgeColor,
                    }}
                  >
                    <AiAgentCameoFigure agentKey={colDef.key} size={13} accentColor={colDef.badgeColor} />
                    <span>{colDef.key === 'lead_orchestrator' ? personalTitle : colDef.titleFa}</span>
                  </span>
                ))
              ) : (
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {agentTitle}
                </span>
              )}
            </div>
          ) : null}
          {pendingKind ? (
            <AiGenerationStatusCard
              kind={pendingKind}
              startedAtMs={Number(item.metadata?.started_at) || Date.now()}
              checking={recheckingId === item.id}
              statusDetail={pendingKind === 'document_analysis' ? messageText : undefined}
              failedNote={item.metadata?.failed_note || null}
              onRecheck={() => recheckPending(item)}
              onDismiss={() => setMessages((prev) => prev.filter((m) => m.id !== item.id))}
              autoPoll={item.metadata?.manual_recheck_only !== true && item.metadata?.error !== 'image_generation_worker_timeout'}
            />
          ) : (
          <div
            className={`ai-chat-message text-right${isUser ? ' is-user' : ' is-assistant w-full'}`}
          >
            {!isUser && Array.isArray(item.metadata?.task_checklist) && item.metadata.task_checklist.length > 0 ? (
              <AiTaskChecklistCard
                items={item.metadata.task_checklist as AiTaskChecklistItem[]}
                streaming={isStreaming}
                failed={isFailed}
                onResume={() => void submitChat('از آخرین گام ناتمام چک‌لیست ادامه بده', 'text')}
              />
            ) : null}
            {isUser ? (messageText ? <div className="whitespace-pre-wrap break-words">{messageText}</div> : null) : waitingForResponse ? (
              <AiActivityStatus agentId={respondingAgent} activities={activeAgents}
                pendingDetail={item.metadata?.kind === 'voice_input' ? messageText : undefined}
                onStop={isStreaming ? stopActiveTurn : undefined} />
            ) : (
              <AiMessageRenderer
                agentId={effectiveAgentKey || respondingAgent}
                activities={activeAgents}
                text={messageText}
                streaming={isStreaming}
                failed={isFailed}
                stopped={isStopped}
                sources={extractAiSourcesFromMetadata(item.metadata, messageText)}
                onCopyText={copyText}
                onStop={isStreaming ? stopActiveTurn : undefined}
                onRetry={retryText ? () => void submitChat(retryText, 'text') : undefined}
              />
            )}
            {!isUser ? <AiRecordResultCard
              metadata={item.metadata}
              onAnimationComplete={animatedReceiptId && item.metadata?.action_log_id === animatedReceiptId
                ? () => setAnimatedReceiptId((current) => current === animatedReceiptId ? null : current)
                : undefined}
            /> : null}
            {!isUser && Array.isArray(item.metadata?.report_cards) && item.metadata.report_cards.length > 0 ? (
              <div className="space-y-2">
                {item.metadata.report_cards.map((reportCard: any, rcIdx: number) => (
                  <AiReportCard
                    key={String(reportCard?.id || `report-card-${rcIdx}`)}
                    card={reportCard}
                    messageId={item.id}
                    threadId={threadId}
                    onSavedReport={(cardId, reportId) => {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === item.id && Array.isArray(m.metadata?.report_cards)
                            ? {
                                ...m,
                                metadata: {
                                  ...m.metadata,
                                  report_cards: m.metadata.report_cards.map((c: any) =>
                                    String(c?.id || '') === cardId ? { ...c, reportId, canSaveToBuilder: false } : c,
                                  ),
                                },
                              }
                            : m,
                        ),
                      );
                    }}
                  />
                ))}
              </div>
            ) : null}
            <MessageAttachmentGallery attachments={attachments} presentation={isUser ? undefined : 'assistant'} />
            {questions.length > 0 ? (
              <AiQuestionCard questions={questions} form={clarificationForm}
                disabled={submitting || messages.slice(index + 1).some((later) => later.role === 'user')}
                onAnswer={(answer, fieldAnswers) => submitChat(answer, 'clarification_answer',
                  clarificationForm && fieldAnswers ? { messageId: item.id, form: clarificationForm, fieldAnswers } : undefined)} />
            ) : null}

            {!isUser ? (() => {
              const instagramCards = Array.isArray(item.metadata?.instagram_media_cards)
                ? item.metadata.instagram_media_cards
                : Array.isArray(item.metadata?.instagramMediaCards)
                  ? item.metadata.instagramMediaCards
                  : [];
              if (!instagramCards.length) return null;
              return (
                <div className="mt-2.5 space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-white/10">
                  <div className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                    رسانه‌های اینستاگرام جهت انتخاب و بررسی:
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {instagramCards.map((card: any, cardIdx: number) => {
                      const thumb = String(card?.thumbnail_url || card?.media_url || '').trim();
                      const mediaType = String(card?.media_type || 'post').toLowerCase();
                      const mediaLabel = mediaType === 'story' ? 'استوری' : mediaType === 'reel' ? 'ریل' : 'پست';
                      const permalink = String(card?.permalink || '').trim();
                      const caption = String(card?.caption || '').trim();
                      const isExpired = card?.is_expired === true;
                      return (
                        <div
                          key={String(card?.id || permalink || cardIdx)}
                          className="flex flex-col justify-between gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/85 p-2 text-right dark:border-white/10 dark:bg-white/[0.04]"
                        >
                          <div className="flex items-start gap-2">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={mediaLabel}
                                className="h-14 w-14 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-white/10"
                                loading="lazy"
                              />
                            ) : (
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-pink-50 text-[10px] font-bold text-pink-600 dark:bg-pink-500/15 dark:text-pink-300">
                                {mediaLabel}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <Tag color="magenta" className="m-0 text-[10px]">{mediaLabel}</Tag>
                                {mediaType === 'story' ? (
                                  <Tag color={isExpired ? 'default' : 'green'} className="m-0 text-[10px]">
                                    {isExpired ? 'منقضی شده (۲۴ساعت)' : 'استوری فعال'}
                                  </Tag>
                                ) : null}
                                {card?.account_username ? (
                                  <span className="truncate text-[10px] text-slate-400">@{String(card.account_username)}</span>
                                ) : null}
                              </div>
                              <div className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-700 dark:text-slate-200">
                                {caption || 'بدون کپشن'}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 pt-1">
                            {permalink ? (
                              <a
                                href={permalink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10.5px] font-semibold text-[rgb(var(--brand-700-rgb))] underline decoration-dotted"
                              >
                                مشاهده در اینستاگرام
                              </a>
                            ) : <span />}
                            <Button
                              size="small"
                              type="primary"
                              ghost
                              disabled={isExpired && mediaType === 'story'}
                              className="!h-6 !px-2 !text-[10.5px]"
                              onClick={() => {
                                const snippet = [
                                  `این ${mediaLabel} را انتخاب می‌کنم:`,
                                  permalink || caption.slice(0, 80),
                                ].filter(Boolean).join(' ');
                                setInput((prev) => (String(prev || '').trim() ? `${prev}\n${snippet}` : snippet));
                              }}
                            >
                              انتخاب برای شرط/کارت
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })() : null}
            {!isUser && attachments.length === 1 && String(attachments[0]?.fileType || '').trim() === 'image' && String(attachments[0]?.url || '').trim() ? (
              <div className="mt-2 flex justify-end">
                <Button size="small" type="primary" ghost onClick={() => handleEditImage(String(attachments[0]?.url || ''))}>
                  اصلاح این تصویر
                </Button>
              </div>
            ) : null}
          </div>
          )}
          <div className="ai-chat-meta mt-1 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1 w-full text-[10.5px]">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400">
              {isUser ? <span className="font-bold text-slate-700 dark:text-slate-200">{authorName}</span> : null}
              {item.created_at ? <span>• {toFaDateTime(item.created_at)}</span> : null}
              {!isUser && item.model ? <span className="opacity-75 font-mono text-[9.5px]">({getAiModelDisplayLabel(item.model)})</span> : null}
              {!isUser && usageText ? <span className="whitespace-normal opacity-75">• {usageText}</span> : null}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <Actions
                variant="borderless"
                items={[
                  ...(messageText ? [{
                    key: 'copy',
                    label: isUser ? 'کپی پیام' : 'کپی کل پاسخ',
                    icon: (
                      <Tooltip title={isUser ? 'کپی پیام' : 'کپی کل پاسخ'}>
                        <Button
                          type="text"
                          size="small"
                          className="!h-5 !px-1 !text-gray-400 hover:!text-[rgb(var(--brand-700-rgb))]"
                          icon={<CopyOutlined />}
                          aria-label={isUser ? 'کپی پیام' : 'کپی کل پاسخ'}
                        />
                      </Tooltip>
                    ),
                    onItemClick: () => copyText(messageText, isUser ? 'پیام' : 'پاسخ'),
                  }] : []),
                  ...(!isUser && !isStreaming && retryText ? [{
                    key: 'retry',
                    label: 'تولید دوباره پاسخ',
                    icon: (
                      <Tooltip title="تولید دوباره پاسخ">
                        <Button
                          type="text"
                          size="small"
                          className="!h-5 !px-1 !text-gray-400 hover:!text-[rgb(var(--brand-700-rgb))]"
                          icon={<RedoOutlined />}
                          aria-label="تولید دوباره پاسخ"
                        />
                      </Tooltip>
                    ),
                    onItemClick: () => void submitChat(retryText, 'text'),
                  }] : []),
                  ...(!isUser && !isStreaming && messageText ? [
                    {
                      key: 'like',
                      label: 'پاسخ مفید بود',
                      icon: (
                        <Tooltip title="پاسخ مفید بود">
                          <Button
                            type="text"
                            size="small"
                            className={`!h-5 !px-1 ${messageFeedback[item.id] === 'like' ? '!text-emerald-600' : '!text-gray-400 hover:!text-emerald-600'}`}
                            icon={messageFeedback[item.id] === 'like' ? <LikeFilled /> : <LikeOutlined />}
                            aria-label="پاسخ مفید بود"
                          />
                        </Tooltip>
                      ),
                      onItemClick: () => setMessageFeedback((prev) => ({
                        ...prev,
                        [item.id]: prev[item.id] === 'like' ? (undefined as any) : 'like',
                      })),
                    },
                    {
                      key: 'dislike',
                      label: 'نیاز به بهبود',
                      icon: (
                        <Tooltip title="نیاز به بهبود">
                          <Button
                            type="text"
                            size="small"
                            className={`!h-5 !px-1 ${messageFeedback[item.id] === 'dislike' ? '!text-rose-500' : '!text-gray-400 hover:!text-rose-500'}`}
                            icon={messageFeedback[item.id] === 'dislike' ? <DislikeFilled /> : <DislikeOutlined />}
                            aria-label="نیاز به بهبود"
                          />
                        </Tooltip>
                      ),
                      onItemClick: () => setMessageFeedback((prev) => ({
                        ...prev,
                        [item.id]: prev[item.id] === 'dislike' ? (undefined as any) : 'dislike',
                      })),
                    },
                  ] : []),
                  ...(messageText || attachments.length > 0 ? [{
                    key: 'forward',
                    label: 'فوروارد',
                    icon: (
                      <Tooltip title="فوروارد">
                        <Button
                          type="text"
                          size="small"
                          className="!h-5 !px-1 !text-gray-400 hover:!text-[rgb(var(--brand-700-rgb))]"
                          icon={<ForwardOutlined />}
                          aria-label="فوروارد پیام"
                        />
                      </Tooltip>
                    ),
                    onItemClick: () => void forwardMessage({
                      channel: 'assistant',
                      actorName: isUser ? 'شما' : (agentDef?.titleFa || 'دستیار هوشمند'),
                      createdAt: item.created_at || null,
                      createdAtLabel: item.created_at ? toFaDateTime(item.created_at) : '',
                      content: messageText,
                      attachments,
                      relatedModuleId: contextWithSelection.mode === 'record' ? contextWithSelection.moduleId : null,
                      relatedRecordId: contextWithSelection.mode === 'record' ? contextWithSelection.recordId : null,
                    }),
                  }] : []),
                  ...(messageText ? [{
                    key: 'activity',
                    label: 'ایجاد فعالیت',
                    icon: (
                      <Tooltip title="ایجاد فعالیت">
                        <Button
                          type="text"
                          size="small"
                          className="!h-5 !px-1 !text-gray-400 hover:!text-[rgb(var(--brand-700-rgb))]"
                          icon={<UserAddOutlined />}
                          aria-label="ایجاد فعالیت"
                        />
                      </Tooltip>
                    ),
                    onItemClick: () => void createActivityFromMessage({
                      channel: 'assistant',
                      actorName: isUser ? 'شما' : (agentDef?.titleFa || 'دستیار هوشمند'),
                      createdAt: item.created_at || null,
                      createdAtLabel: item.created_at ? toFaDateTime(item.created_at) : '',
                      content: messageText,
                      attachments,
                      relatedModuleId: contextWithSelection.mode === 'record' ? contextWithSelection.moduleId : null,
                      relatedRecordId: contextWithSelection.mode === 'record' ? contextWithSelection.recordId : null,
                    }),
                  }] : []),
                ]}
              />
              {canDeleteThreadMessages && threadId && !isStreaming && !waitingForResponse &&
                /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(item.id) ? (
                <Popconfirm title="پیام حذف شود؟" description="دستیار برای ادامهٔ گفتگو این پیام را نمی‌خواند."
                  okText="حذف پیام" cancelText="انصراف" okButtonProps={{ danger: true }}
                  onConfirm={() => deleteConversationMessage(item)}>
                  <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="حذف این پیام"
                    className="min-h-6 min-w-6 touch-manipulation [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                    disabled={submitting || Boolean(deletingMessageId)} loading={deletingMessageId === item.id} />
                </Popconfirm>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }, [
    animatedReceiptId,
    canDeleteThreadMessages,
    contextWithSelection.mode,
    contextWithSelection.moduleId,
    contextWithSelection.recordId,
    copyText,
    createActivityFromMessage,
    currentUserView.avatarUrl,
    currentUserView.name,
    deleteConversationMessage,
    deletingMessageId,
    forwardMessage,
    handleEditImage,
    messageFeedback,
    messages,
    orgCurrency,
    personalTitle,
    recheckPending,
    recheckingId,
    stopActiveTurn,
    submitChat,
    submitting,
    threadId,
  ]);

  const renderedMessages = useMemo(() => messages.map(renderMessage), [messages, renderMessage]);

  const pendingGenerationKind = String(pendingAiAction?.generationKind || '').trim();
  const pendingRecordMutationType = ['create_record_from_prompt', 'update_record_from_prompt'].includes(String(pendingAiAction?.actionType || ''))
    ? String(pendingAiAction.actionType) as 'create_record_from_prompt' | 'update_record_from_prompt'
    : null;
  const pendingRecordMutationRecords = useMemo<AiRecordMutationDraft[]>(() => {
    if (!pendingRecordMutationType) return [];
    const proposedPayload = pendingAiAction?.proposedPayload || {};
    if (Array.isArray(proposedPayload?.records) && proposedPayload.records.length) {
      return proposedPayload.records.map((record: any) => ({
        record_id: String(record?.record_id || '').trim() || null,
        record_title: String(record?.record_title || '').trim() || null,
        original: record?.original || {},
        selected: record?.selected !== false,
        fields: record?.fields && typeof record.fields === 'object' ? record.fields : {},
        tables: record?.tables && typeof record.tables === 'object' ? record.tables : {},
        editedTableKeys: Array.isArray(record?.editedTableKeys) ? record.editedTableKeys : [],
      }));
    }
    return proposedPayload?.payload && typeof proposedPayload.payload === 'object'
      ? [{ selected: true, fields: proposedPayload.payload }]
      : [];
  }, [pendingAiAction, pendingRecordMutationType]);
  const pendingProcessOperations = useMemo(() => (
    String(pendingAiAction?.actionType || '') === 'process_operation_from_prompt'
      && Array.isArray(pendingAiAction?.operations)
      ? pendingAiAction.operations
      : []
  ), [pendingAiAction]);
  const pendingGenerationCanChooseModel = pendingAiAction?.actionType === 'confirm_generation'
    && ['image_generation', 'video_generation', 'voice_output', 'document_generation', 'deep_reasoning'].includes(pendingGenerationKind);
  const pendingGenerationSourceImageCount = useMemo(() => {
    const body = pendingAiAction?.confirmBody && typeof pendingAiAction.confirmBody === 'object' ? pendingAiAction.confirmBody : {};
    const bodySources = Array.isArray(body?.sourceImages) ? body.sourceImages.length : 0;
    const bodySourceUrls = Array.isArray(body?.sourceImageUrls) ? body.sourceImageUrls.length : 0;
    return bodySources + bodySourceUrls + (bodySources || bodySourceUrls ? 0 : composerImageSources.length + (imageEditSourceUrl ? 1 : 0));
  }, [composerImageSources.length, imageEditSourceUrl, pendingAiAction]);
  const pendingGenerationSettingsRows = useMemo(() => {
    if (!pendingGenerationCanChooseModel) return [];
    const body = pendingAiAction?.confirmBody && typeof pendingAiAction.confirmBody === 'object' ? pendingAiAction.confirmBody : {};
    return buildGenerationSettingsRows(pendingGenerationKind, mediaSettings, {
      format: mediaSettings.format || body?.format,
      sourceImageCount: pendingGenerationSourceImageCount,
      bundleInputCount: Array.isArray(body?.bundle?.inputs) ? body.bundle.inputs.length : 0,
    });
  }, [mediaSettings, pendingAiAction, pendingGenerationCanChooseModel, pendingGenerationKind, pendingGenerationSourceImageCount]);
  const activeModelForContext = useMemo(() => {
    const latestModel = [...messages].reverse().find((item) => item.model)?.model;
    return latestModel || modelOverrideRef.current || null;
  }, [messages]);
  const estimatedContextTokens = useMemo(() => estimateAiMessageTokens(messages), [messages]);
  const estimatedContextLimit = estimateModelContextLimit(activeModelForContext);
  const estimatedContextPercent = Math.max(0, Math.min(100, Math.round((estimatedContextTokens / Math.max(1, estimatedContextLimit)) * 100)));
  const recordThreadScope = useMemo(() => {
    if (selectedCapabilities.includes('free_chat')) return null;
    const moduleId = String(contextWithSelection.moduleId || '').trim();
    const recordId = String(contextWithSelection.recordId || '').trim();
    return showThreadListButton && contextWithSelection.mode === 'record' && moduleId && recordId
      ? { moduleId, recordId }
      : null;
  }, [contextWithSelection.mode, contextWithSelection.moduleId, contextWithSelection.recordId, showThreadListButton,selectedCapabilities]);
  const fetchDrawerThreads = useCallback(async () => {
    const data = await callAssistant({
      action: 'list_threads',
      limit: 80,
      ...(recordThreadScope || {}),
    });
    return Array.isArray(data?.threads) ? data.threads : [];
  }, [callAssistant, recordThreadScope]);
  const loadDrawerThreads = useCallback(async () => {
    if (!showThreadListButton) return;
    setDrawerThreadsLoading(true);
    try {
      setDrawerThreads(await fetchDrawerThreads());
    } catch (error: any) {
      message.error(toFaErrorMessage(error, 'دریافت فهرست گفتگوها ناموفق بود.'));
    } finally {
      setDrawerThreadsLoading(false);
    }
  }, [fetchDrawerThreads, message, showThreadListButton]);

  useEffect(() => {
    if (threadListOpen) void loadDrawerThreads();
  }, [loadDrawerThreads, threadListOpen]);

  useEffect(() => {
    if (!active || !recordThreadScope || threadId || loadingThread) return;
    const scopeKey = `${recordThreadScope.moduleId}:${recordThreadScope.recordId}`;
    if (restoredRecordThreadScopeRef.current === scopeKey) return;
    restoredRecordThreadScopeRef.current = scopeKey;
    void fetchDrawerThreads()
      .then(async (rows) => {
        setDrawerThreads(rows);
        const session = hasAiDraftConversation(contextKey) ? await fetchSessionBootstrap(supabase) : null;
        if (restoredRecordThreadScopeRef.current !== scopeKey || threadIdRef.current) return;
        const scope = getAiDraftScope(session?.user?.id, session?.orgId);
        const preferred = scope ? readAiDraftConversation(scope, contextKey) : null;
        if (preferred === 'new') return;
        const mostRecentThreadId = String(rows.find((row: any) => row.id === preferred)?.id || rows?.[0]?.id || '').trim();
        if (mostRecentThreadId) void loadThread(mostRecentThreadId);
      })
      .catch(() => {
        // The drawer action will show a readable error if the user opens it.
      });
  }, [active, contextKey, fetchDrawerThreads, loadThread, loadingThread, recordThreadScope, threadId]);

  return (
    <XProvider direction="rtl">
    <div className="ai-chat-theme ai-chat-panel flex h-full min-h-0 flex-col">
      <div data-testid="ai-conversation-header" className="ai-chat-surface-header border-b border-slate-200/65 bg-white/92 px-3 py-2.5 backdrop-blur dark:border-white/[0.07] dark:bg-[#1c1c1f]/95">
        <div className="ai-chat-header-row flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {editingThreadTitle ? (
              <div className="flex min-w-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
                <Input
                  size="small"
                  value={draftThreadTitle}
                  autoFocus
                  maxLength={120}
                  disabled={renamingThread}
                  onChange={(event) => setDraftThreadTitle(event.target.value)}
                  onPressEnter={() => void saveThreadTitle()}
                  onBlur={() => {
                    if (!renamingThread) void saveThreadTitle();
                  }}
                  aria-label="ویرایش عنوان گفتگو"
                  className="max-w-[320px]"
                />
                <Button
                  type="text"
                  size="small"
                  icon={<CheckOutlined />}
                  loading={renamingThread}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void saveThreadTitle()}
                  aria-label="ذخیره عنوان گفتگو"
                />
                <Button
                  type="text"
                  size="small"
                  icon={<CloseOutlined />}
                  disabled={renamingThread}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={cancelThreadTitleEdit}
                  aria-label="لغو ویرایش عنوان گفتگو"
                />
              </div>
            ) : (
              <button
                type="button"
                className="group flex max-w-full items-center gap-1 rounded-md px-0.5 text-right text-[13px] font-bold text-slate-800 hover:text-[rgb(var(--brand-700-rgb))] dark:text-slate-100"
                onClick={() => {
                  setDraftThreadTitle(threadTitle || 'گفتگوی هوش مصنوعی');
                  setEditingThreadTitle(true);
                }}
                title="ویرایش عنوان گفتگو"
              >
                <span className="truncate">{threadTitle || 'گفتگوی هوش مصنوعی'}</span>
                {threadIsShared ? <ShareAltOutlined className="shrink-0 text-[11px] text-[rgb(var(--brand-600-rgb))]" aria-label="گفتگوی اشتراک‌گذاری‌شده" /> : null}
                <EditOutlined className="shrink-0 text-[11px] text-slate-400 opacity-0 transition group-hover:opacity-100" />
              </button>
            )}
            <div className="truncate text-[10px] font-normal text-gray-500 dark:text-gray-400">
              {conversationContext.moduleId ? (
                <>
                  گفتگو در خصوص{' '}
                  <Link
                    to={conversationContext.mode === 'record' && conversationContext.recordId ? `/${conversationContext.moduleId}/${conversationContext.recordId}` : `/${conversationContext.moduleId}`}
                    className="font-semibold text-[rgb(var(--brand-700-rgb))] underline decoration-dotted underline-offset-2"
                  >
                    {contextLabel}
                  </Link>
                </>
              ) : (
                <span className="font-semibold">گفتگوی آزاد در داشبورد</span>
              )}
              {conversationContext.mode === 'list' && (conversationContext.selectedRecordIds?.length || 0) > 0 ? <Tag color="blue">{(conversationContext.selectedRecordIds?.length || 0).toLocaleString('fa-IR')} انتخاب‌شده</Tag> : null}
            </div>
          </div>
          <div className="ai-chat-header-actions flex shrink-0 items-center gap-1">
            {!checkingAiKnowledge && !aiKnowledgeConfigured ? (
              <Popover
                trigger="click"
                placement="bottomRight"
                getPopupContainer={() => document.body}
                content={(
                  <div style={{ width: 'min(88vw, 280px)' }} className="text-xs leading-6 text-gray-600 dark:text-gray-300">
                    برای بازخورد موثرتر در استفاده هوش مصنوعی، ابتدا{' '}
                    <Link to="/org-knowledge" className="font-semibold text-[rgb(var(--brand-700-rgb))] underline decoration-dotted underline-offset-2">
                      دانش سازمان
                    </Link>{' '}
                    را تکمیل کنید
                  </div>
                )}
              >
                <Button type="text" size="small" danger icon={<WarningOutlined />} aria-label="هشدار تکمیل دانش سازمان" />
              </Popover>
            ) : null}
            <Tooltip title={`زمینه گفتگو: حدود ${estimatedContextTokens.toLocaleString('fa-IR')} توکن`}>
              <span className="inline-flex h-6 w-6 items-center justify-center">
                <Progress
                  type="circle"
                  percent={estimatedContextPercent}
                  size={22}
                  strokeWidth={12}
                  showInfo={false}
                  strokeColor={estimatedContextPercent > 85 ? '#dc2626' : estimatedContextPercent > 65 ? '#d97706' : '#2563eb'}
                />
              </span>
            </Tooltip>
            <Tooltip title="گفتگوی جدید">
              <Button
                type="text"
                size="small"
                icon={<PlusOutlined />}
                disabled={submitting || loadingThread}
                onClick={startFreshConversation}
                aria-label="شروع گفتگوی جدید"
              />
            </Tooltip>
            <Tooltip title="اشتراک‌گذاری گفتگو">
              <Button
                type="text"
                size="small"
                icon={<ShareAltOutlined />}
                disabled={!threadId}
                onClick={() => setShareOpen(true)}
                aria-label="اشتراک‌گذاری گفتگوی هوش مصنوعی"
              />
            </Tooltip>
            <Popconfirm
              title="این گفتگوی هوش مصنوعی حذف شود؟"
              description="این گفتگو از فهرست گفتگوهای شما حذف می‌شود."
              okText="حذف گفتگو"
              cancelText="انصراف"
              onConfirm={() => void clearThread()}
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} loading={deletingThread} disabled={messages.length === 0 && !threadId} aria-label="حذف گفتگوی هوش مصنوعی" />
            </Popconfirm>
            {showThreadListButton ? <Tooltip title="فهرست گفتگوها">
              <Button className={onOpenThreadList ? 'ai-chat-thread-toggle' : undefined} type="text" size="small" icon={<MenuOutlined />} onClick={() => onOpenThreadList ? onOpenThreadList() : setThreadListOpen(true)} aria-label="فهرست گفتگوهای هوش مصنوعی" aria-expanded={onOpenThreadList ? threadListExpanded : threadListOpen} />
            </Tooltip> : null}
          </div>
        </div>
      </div>

      <div ref={scrollRef} onScroll={handleMessageScroll} className="ai-chat-message-list min-h-0 flex-1 overflow-y-auto px-3 py-3" style={{ scrollBehavior: 'auto' }}>
        {loadingThread && messages.length === 0 ? (
          <div className="flex justify-center py-10">
            <Spin />
          </div>
        ) : messages.length === 0 ? (
          <AiWelcomeState
            personalTitle={personalTitle}
            selectedAgents={effectiveAgents}
            contextMode={contextWithSelection.mode}
            moduleId={contextWithSelection.moduleId}
            recordLabel={contextRecordLabel}
            selectedRecordCount={contextWithSelection.selectedRecordIds?.length || 0}
            freeChat={selectedCapabilities.includes('free_chat')}
            onSelectPrompt={handleWelcomePromptSelect}
          />
        ) : (
          <div ref={messageContentRef} className="space-y-3">
            {renderedMessages}
          </div>
        )}
      </div>

      <div className="ai-assistant-composer-region">
        <div className={showAgentInboxBox ? 'flex flex-col gap-2.5 lg:grid lg:grid-cols-[minmax(0,1fr)_272px] lg:items-start' : 'block'}>
          <div className="min-w-0">
        {pendingAiAction ? (
          <div className="ai-approval-card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-bold">
                  {String(pendingAiAction?.actionType || '') === 'confirm_generation'
                    ? String(pendingAiAction?.title || 'تایید ساخت خروجی')
                    : pendingRecordMutationType
                    ? `پیش‌نویس ${pendingRecordMutationType === 'update_record_from_prompt' ? 'ویرایش' : 'ساخت'} ${String(pendingAiAction?.title || 'رکورد').trim()}`
                    : String(pendingAiAction?.summaryFa || 'هوش مصنوعی یک اقدام قابل اجرا پیشنهاد داده است.')}
                </div>
                <div className="mt-1 ai-approval-description">
                  {String(pendingAiAction?.actionType || '') === 'confirm_generation'
                    ? 'قبل از ساخت، دستور و تنظیمات را بررسی کنید؛ اجرا فقط بعد از تایید شما انجام می‌شود.'
                    : 'اطلاعات فهمیده‌شده را بررسی کنید؛ می‌توانید تایید کنید، رد کنید یا با پیام یا فایل صوتی توضیح تکمیلی بدهید.'}
                </div>
              </div>
            </div>
            {String(pendingAiAction?.actionType || '') === 'confirm_generation' ? (
              <div className="ai-approval-section space-y-3">
                <div>
                  <div className="font-semibold ">دستور ساخت</div>
                  <div className="ai-approval-prompt">
                    {String(pendingAiAction?.prompt || pendingAiAction?.confirmBody?.prompt || pendingAiAction?.confirmBody?.message || '').trim() || 'درخواست کاربر'}
                  </div>
                </div>
                {pendingGenerationCanChooseModel ? (
                  <div className="rounded-lg border border-[var(--ai-chat-line)] bg-white/60 p-2 dark:border-white/10 dark:bg-white/[0.035]">
                    <div className="mb-1 font-semibold ">موتور هوش مصنوعی</div>
                    <AiComposeModelBar
                      agents={effectiveAgents}
                      reasoningOverrides={reasoningOverrides} onReasoningChange={changeReasoning}
                      selectedCapabilities={[pendingGenerationKind]}
                      fallbackCapability={contextWithSelection.mode === 'record' ? 'record_chat' : 'dashboard_chat'}
                      persistedOverrides={modelOverrides}
                      onModelOverrideChange={(model, capability) => {
                        modelOverrideRef.current = model;
                        const key = String(capability || pendingGenerationKind || '').trim();
                        if (!key) return;
                        setModelOverrides((prev) => {
                          if (model) return { ...prev, [key]: model };
                          const next = { ...prev };
                          delete next[key];
                          return next;
                        });
                        setPendingAiAction((prev: any) => prev?.actionType === 'confirm_generation'
                          ? {
                            ...prev,
                            confirmBody: {
                              ...(prev.confirmBody || {}),
                              modelOverride: model || null,
                            },
                          }
                          : prev);
                      }}
                    />
                  </div>
                ) : null}
                {pendingGenerationCanChooseModel && ['image_generation', 'video_generation', 'voice_output', 'document_generation'].includes(pendingGenerationKind) ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ai-chat-line)] bg-white/60 p-2 dark:border-white/10 dark:bg-white/[0.035]">
                    <span className="font-semibold ">تنظیمات خاص خروجی</span>
                    <AiMediaSettingsPopover
                      capability={pendingGenerationKind as 'image_generation' | 'voice_output' | 'video_generation' | 'document_generation'}
                      settings={mediaSettings}
                      onSettingsChange={setMediaSettings}
                      size="small"
                      modelId={String(pendingAiAction?.confirmBody?.modelOverride || activeMediaModelId || '').trim() || null}
                    />
                  </div>
                ) : null}
                {pendingGenerationSettingsRows.length > 0 ? (
                  <div>
                    <div className="font-semibold ">تنظیمات</div>
                    <div className="mt-1 space-y-1">
                      {pendingGenerationSettingsRows.map((row: any, rowIndex: number) => (
                        <div key={`${String(row?.label || 'setting')}-${rowIndex}`} className="flex items-start justify-between gap-3 border-b border-[var(--ai-chat-line)] py-1 last:border-b-0 dark:border-white/10">
                          <span className="shrink-0 font-semibold ">{String(row?.label || 'تنظیم')}</span>
                          <span className="min-w-0 text-left ai-approval-description">{String(row?.value || 'پیش‌فرض')}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="font-semibold ">آیا تایید می‌کنید؟</div>
                <Checkbox
                  checked={rememberGenerationPreference}
                  onChange={(event) => setRememberGenerationPreference(event.target.checked)}
                  className="text-xs "
                >
                  این اطلاعات را برای این عملکرد ({getAiAgentLabel(pendingGenerationKind)}) در این گفتگو ذخیره کن و دیگر نپرس.
                </Checkbox>
              </div>
            ) : null}
            {pendingRecordMutationType && pendingAiAction ? (
              <AiRecordMutationApprovalCard
                actionType={pendingRecordMutationType}
                moduleId={String(pendingAiAction.targetModuleId || pendingAiAction.proposedPayload?.target_module_id || '').trim()}
                schema={pendingAiAction.schema}
                records={pendingRecordMutationRecords}
                disabled={confirmingAiAction}
                onChange={records => setPendingAiAction((current: any) => current ? { ...current,
                  proposedPayload: { ...(current.proposedPayload || {}), records, payload: records[0]?.fields || {} },
                } : current)}
              />
            ) : null}
            {pendingAiAction?.actionType === 'manage_agent_task' ? (
              <AiAgentTaskApprovalCard change={pendingAiAction.payload} disabled={confirmingAiAction}
                onChange={payload => setPendingAiAction((current: any) => current ? { ...current, payload } : current)} />
            ) : null}
            {pendingAiAction?.actionType === 'manage_report_definition' ? (
              <AiReportDefinitionApprovalCard
                proposal={pendingAiAction.payload}
                disabled={confirmingAiAction}
                onChange={(payload) => setPendingAiAction((current: any) => (current ? { ...current, payload } : current))}
              />
            ) : null}
            {pendingAiAction?.actionType === 'manage_workflow' ? (
              <AiWorkflowApprovalCard
                proposal={pendingAiAction.payload}
                disabled={confirmingAiAction}
                onChange={(payload) => setPendingAiAction((current: any) => (current ? { ...current, payload } : current))}
              />
            ) : null}
            {pendingAiAction?.actionType === 'agent_task_batch' ? pendingAiAction.actions.map((item: any, index: number) => (
              <div key={item.id} className="ai-approval-section">
                <Checkbox checked={item.selected !== false} disabled={confirmingAiAction} onChange={event => setPendingAiAction((current: any) => ({ ...current,
                  actions: current.actions.map((action: any, itemIndex: number) => itemIndex === index ? { ...action, selected: event.target.checked } : action),
                }))}>انتخاب این کار</Checkbox>
                <AiAgentTaskApprovalCard change={item.payload} disabled={confirmingAiAction || item.selected === false}
                  onChange={payload => setPendingAiAction((current: any) => ({ ...current, actions: current.actions.map((action: any, itemIndex: number) => itemIndex === index ? { ...action, payload } : action) }))} />
              </div>
            )) : null}
            {pendingProcessOperations.length > 0 ? (
              <AiProcessOperationApprovalCard
                key={pendingAiAction.id}
                actionId={pendingAiAction.id}
                operations={pendingProcessOperations}
                disabled={confirmingAiAction}
                edits={pendingAiAction.operationEdits || {}}
                onEdit={(index, values) => setPendingAiAction((current: any) => current ? {
                  ...current,
                  operationEdits: { ...current.operationEdits, [index]: { ...current.operationEdits?.[index], ...values } },
                } : current)}
                loadTemplateOptions={async (operationIndex, templateId) => {
                  const data = await callAssistant({ action: 'process_approval_template_options', actionLogId: pendingAiAction.id,
                    operationIndex, templateId });
                  return Array.isArray(data.options) ? data.options : [];
                }}
                selectedIndexes={Array.isArray(pendingAiAction?.selectedOperationIndexes)
                  ? pendingAiAction.selectedOperationIndexes
                  : pendingProcessOperations.map((_operation: any, index: number) => index)}
                onChange={(selectedOperationIndexes) => setPendingAiAction((current: any) => current ? {
                  ...current,
                  selectedOperationIndexes,
                } : current)}
              />
            ) : null}
            <div className="mt-2">
              {String(pendingAiAction?.actionType || '') === 'confirm_generation'
                ? 'برای تغییر دستور، درخواست اصلاح‌شده را در کادر پیام بنویسید.'
                : pendingProcessOperations.length > 0
                ? 'با «ویرایش» می‌توانید فیلدهای هر اقدام را پیش از تأیید تغییر دهید.'
                : 'برای اصلاح، توضیح جدید را در کادر پیام بنویسید یا فایل صوتی بفرستید؛ دستیار آن را به همین پیش‌نویس اضافه می‌کند.'}
            </div>
            <Space size={6} className="mt-2">
              <Button type="primary" size="small" loading={confirmingAiAction}
                disabled={Boolean((pendingRecordMutationType && pendingRecordMutationRecords.every(record => record.selected === false))
                  || (pendingProcessOperations.length && pendingAiAction.selectedOperationIndexes?.length === 0)
                  || (pendingAiAction.actionType === 'agent_task_batch' && pendingAiAction.actions.every((item: any) => item.selected === false)))}
                onClick={() => void confirmPendingAiAction()}>
                {pendingRecordMutationType
                  ? `تأیید و ${pendingRecordMutationType === 'update_record_from_prompt' ? 'ویرایش' : 'ثبت'} ${pendingRecordMutationRecords.filter(record => record.selected !== false).length.toLocaleString('fa-IR')} مورد`
                  : pendingAiAction.actionType === 'manage_agent_task' ? 'تأیید و اعمال کار'
                  : pendingAiAction.actionType === 'manage_report_definition' ? 'تأیید و ذخیره گزارش'
                  : pendingAiAction.actionType === 'manage_workflow' ? 'تأیید و ذخیره گردش‌کار'
                  : 'تایید و اجرا'}
              </Button>
              <Button size="small" onClick={() => setInput((prev) => String(prev || '').trim() ? prev : String(pendingAiAction?.actionType || '') === 'confirm_generation' ? 'دستور ساخت را این‌طور اصلاح کن: ' : 'این پیش‌نویس را این‌طور اصلاح کن: ')} disabled={confirmingAiAction}>
                ویرایش با پیام
              </Button>
              <Button
                size="small"
                danger
                onClick={() => {
                  const currentId = String(pendingAiAction?.id || '').trim();
                  setPendingAiAction(null);
                  if (currentId && !currentId.startsWith('local-generation-')) {
                    void Promise.all((pendingAiAction.actionType === 'agent_task_batch' ? pendingAiAction.actions.map((item: any) => item.id) : [currentId]).map((id: string) => callAssistant({
                      action: 'resolve_waiting_approval', actionLogId: id, decision: 'reject',
                    }))).catch(() => undefined);
                  }
                }}
                disabled={confirmingAiAction}
              >
                رد پیشنهاد
              </Button>
            </Space>
          </div>
        ) : null}
        {remoteThreadGenerating && !submitting ? (
          <div
            role="status"
            data-testid="ai-remote-generating-banner"
            className="mb-2 flex items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/75 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <LoadingOutlined spin className="shrink-0 text-amber-600 dark:text-amber-300" />
            <span>درخواست قبلی این گفتگو همچنان در حال پردازش روی سرور است؛ پاسخ به‌محض آماده شدن نمایش داده می‌شود.</span>
          </div>
        ) : null}
        <AiMessageComposer value={input} onChange={setInput}
          disabled={Boolean(deletingMessageId)}
          onSubmit={() => {
            if (submitting) {
              const text = input.trim();
              if (!text || queuedFollowUp !== null || followUpToSend || stoppingTurn) return;
              setQueuedFollowUp(text);
              setInput('');
              return;
            }
            void (shouldUseTaskBundle ? submitTaskBundle() : documentMode ? submitDocumentPrompt() : videoMode ? submitVideoPrompt() : voiceOutputMode ? submitVoiceOutputPrompt() : imageMode ? submitImagePrompt() : submitChat());
          }}
          onStop={submitting && !stoppingTurn ? stopActiveTurn : undefined}
          canSubmitWhileBusy={submitting && !stoppingTurn && queuedFollowUp === null && !followUpToSend && Boolean(input.trim())}
          canSubmit={Boolean(input.trim() || (!submitting && bundleInputs.length))}
          busy={submitting || generatingImage || generatingVoiceOutput || generatingVideo || generatingDocument}
          queuedFollowUp={queuedFollowUp !== null ? {
            text: queuedFollowUp,
            onChange: setQueuedFollowUp,
            onCancel: () => setQueuedFollowUp(null),
            onSend: () => {
              const interruptedText = activeTurnRef.current?.text;
              setFollowUpToSend({ text: queuedFollowUp.trim(), interruptedText, scope: followUpScope });
              setQueuedFollowUp(null);
              stopActiveTurn();
            },
          } : null}
          placeholder="سوال خود را بنویسید..."
          suggestions={composerSuggestions}
          onSelectSuggestion={handleSelectSuggestion}
          sendLabel={submitting ? 'آماده‌کردن پیام بعدی' : shouldUseTaskBundle ? 'ارسال' : documentMode ? 'ساخت فایل' : videoMode ? 'ساخت ویدیو' : voiceOutputMode ? 'تولید صدا' : imageMode ? 'ساخت تصویر' : processOperationMode ? 'پیشنهاد اقدام' : activeRecordCreationSchema ? 'آماده‌سازی پیش‌نویس' : 'ارسال'}
          tools={<AiCapabilityComposerActions
            selected={selectedCapabilities}
            autoSuggested={autoSuggestedCapabilities}
            onChange={handleComposerCapabilitiesChange}
            capabilityAvailability={capabilityAvailability}
            selectedAgents={effectiveAgents}
            onAgentsChange={(next) => setSelectedAgents(normalizeSelectedAgents(next))}
            agentAccessMap={agentAccessMap}
            loading={submitting || generatingImage || generatingVoiceOutput || generatingVideo || generatingDocument}
            moduleId={fileRecordScope.moduleId}
            recordId={fileRecordScope.recordId}
            onVoiceSend={queueVoiceInput}
            livePersianVoice={!modelOverrides.voice_input}
            onVoiceTranscribe={async (voice) => {
              const result = await callAssistant({
                action: 'transcribe_voice',
                context: contextWithSelection,
                modelOverride: modelOverrides.voice_input || undefined,
                audio: {
                  data: await blobToBase64(voice.blob),
                  mimeType: voice.mimeType,
                  filename: voice.filename,
                  durationMs: voice.durationMs,
                },
              });
              return String(result.transcript || '');
            }}
            onMoveTranscriptToComposer={(transcript) => {
              const clean = String(transcript || '').trim();
              if (!clean) return;
              setInput((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
            }}
            onFilePrepared={queueUploadedFile}
            onFilesPrepared={queueUploadedFiles}
            voiceLoading={submitting}
            fileLoading={submitting}
            allowMultipleFiles
            size="small"
            recordCreationModuleOptions={recordCreationModuleOptions}
            recordCreationTargetModuleId={recordCreationTargetModuleId}
            onRecordCreationTargetModuleChange={setRecordCreationTargetModuleId}
            mediaSettings={mediaSettings}
            onMediaSettingsChange={setMediaSettings}
            mediaModelId={activeMediaModelId}
            onApplyPrompt={(text) => setInput((prev) => (String(prev || '').trim() ? `${prev}\n${text}` : text))}
          />} model={<AiComposeModelBar compact
            agents={effectiveAgents}
            reasoningOverrides={reasoningOverrides} onReasoningChange={changeReasoning}
            selectedCapabilities={selectedCapabilities}
            fallbackCapability={contextWithSelection.mode === 'record' ? 'record_chat' : 'dashboard_chat'}
            persistedOverrides={modelOverrides}
            onModelOverrideChange={(model, capability) => {
              modelOverrideRef.current = model;
              const key = String(capability || '').trim();
              if (key) {
                setModelOverrides((prev) => {
                  if (model) return { ...prev, [key]: model };
                  const next = { ...prev };
                  delete next[key];
                  return next;
                });
              }
            }}
          />}>
        {imageEditSourceUrl ? (
          <div className="mb-2 flex items-center gap-2 rounded-lg border border-[rgba(var(--brand-200-rgb),0.7)] bg-[rgba(var(--brand-50-rgb),0.7)] p-1.5 ps-2 text-[11px] text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300">
            <img src={imageEditSourceUrl} alt="مبنای اصلاح" className="h-8 w-8 rounded object-cover" />
            <span className="flex-1">در حال اصلاح روی این تصویر</span>
            <Button type="text" size="small" onClick={() => setImageEditSourceUrl(null)}>شروع از نو</Button>
          </div>
        ) : null}
        {bundlePreviewItems.length > 0 ? (
          <div className="mb-2 space-y-2">
            <ComposerAttachmentChips items={bundlePreviewItems} />
            {bundleInputs
              .filter((item) => item.type === 'voice' && item.voice.previewUrl)
              .map((item) => item.type === 'voice' ? (
                <AiAudioPlayer
                  key={`player-${item.id}`}
                  src={item.voice.previewUrl}
                  title={item.label || 'فایل صوتی آماده ارسال'}
                  subtitle={item.voice.filename}
                  downloadName={item.voice.filename}
                  compact
                />
              ) : null)}
          </div>
        ) : null}
        </AiMessageComposer>
          </div>

        </div>
      </div>
      <Modal
        open={shareOpen}
        title="اشتراک‌گذاری گفتگو"
        okText="ذخیره دسترسی"
        cancelText="انصراف"
        confirmLoading={sharingThread}
        onCancel={() => setShareOpen(false)}
        onOk={() => void saveThreadSharing()}
        destroyOnHidden
      >
        <p className="mb-3 text-xs leading-6 text-slate-600 dark:text-slate-300">
          افراد یا نقش‌های سازمان را انتخاب کنید. اعضای انتخاب‌شده تاریخچهٔ گفتگو را می‌بینند و می‌توانند در همان گفتگو پیام بفرستند.
        </p>
        <AdaptiveIdentityPicker
          mode="multiple"
          scopes={['user', 'role']}
          value={sharedIdentityTokens}
          onChange={(value: string | string[] | undefined, _options: IdentityOption[]) => {
            setSharedIdentityTokens(Array.isArray(value) ? value : value ? [value] : []);
          }}
          placeholder="انتخاب کاربران یا نقش‌ها"
          pickerTitle="اشتراک‌گذاری با اعضای سازمان"
          className="w-full"
          getPopupContainer={resolveModalPopupContainer}
          modalContainer={resolveModalPopupContainer}
          preferLocalPopupContainer
          overlayZIndexBase={1100}
        />
      </Modal>
      <Drawer
        open={threadListOpen}
        onClose={() => setThreadListOpen(false)}
        placement="right"
        width="min(92vw, 360px)"
        title={recordThreadScope ? 'گفتگوهای این رکورد' : 'گفتگوهای هوش مصنوعی'}
        footer={<Button block type="primary" icon={<PlusOutlined />} disabled={submitting || loadingThread} onClick={startFreshConversation}>گفتگوی جدید</Button>}
        classNames={{ body: '!p-0' }}
        destroyOnHidden
        getContainer={typeof document === 'undefined' ? undefined : () => document.body}
      >
        <div className="h-full overflow-y-auto bg-slate-50 p-2 dark:bg-[#181818]">
          {drawerThreadsLoading ? (
            <div className="flex justify-center py-10"><Spin /></div>
          ) : drawerThreads.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="گفتگویی پیدا نشد." />
          ) : drawerThreads.map((thread) => {
            const nextThreadId = String(thread?.id || '').trim();
            const activeThread = nextThreadId && nextThreadId === threadId;
            const threadRunning = thread?.is_generating === true || thread?.active_request_status === 'running';
            return (
              <button
                key={nextThreadId}
                type="button"
                className={`mb-1.5 flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-right transition ${activeThread ? 'border-slate-300 bg-white dark:border-white/15 dark:bg-white/10' : 'border-transparent bg-white/70 hover:bg-white dark:bg-white/[0.035] dark:hover:bg-white/[0.07]'}`}
                onClick={() => {
                  setThreadListOpen(false);
                  void loadThread(nextThreadId);
                }}
              >
                <div className="relative shrink-0">
                  <Avatar size={30} className="!bg-[rgba(var(--brand-100-rgb),0.88)] !text-[rgb(var(--brand-700-rgb))] dark:!bg-[rgba(var(--brand-600-rgb),0.18)] dark:!text-[rgb(var(--brand-200-rgb))]">
                    <AiSparkleIcon className="h-3.5 w-3.5" />
                  </Avatar>
                  {threadRunning ? (
                    <span className="absolute -bottom-0.5 -left-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-500 text-[8px] text-white shadow">
                      <LoadingOutlined spin />
                    </span>
                  ) : null}
                </div>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1"><span className="line-clamp-2 text-[12px] font-bold text-slate-800 dark:text-slate-100">{String(thread?.title || 'گفتگوی هوش مصنوعی')}</span>{thread?.is_shared ? <ShareAltOutlined className="shrink-0 text-[10px] text-[rgb(var(--brand-600-rgb))]" /> : null}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-300">
                    {threadRunning ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/90 px-1.5 py-0 font-semibold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                        <LoadingOutlined spin className="text-[9px]" />
                        در حال پاسخ...
                      </span>
                    ) : null}
                    <span>{thread?.updated_at ? new Intl.DateTimeFormat('fa-IR', { month: 'short', day: 'numeric' }).format(new Date(thread.updated_at)) : ''}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </Drawer>
    </div>
    </XProvider>
  );
};

export default AssistantPanel;
