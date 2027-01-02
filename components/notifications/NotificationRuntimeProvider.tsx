import { useOrgPlanFeature } from '../../hooks/useOrgPlanFeature';
import EmailNotificationRuntime from '../email/EmailNotificationRuntime';
import ApprovalNotificationRuntime from '../recordApprovals/ApprovalNotificationRuntime';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import {EMPTY_AI_NOTIFICATIONS,normalizeAiNotifications,aiNotificationHref,aiNotificationTitle,isCompletedAiResponse,type AiNotificationSnapshot} from '../../utils/aiNotifications';
import { MODULES } from '../../moduleRegistry';
import { AI_OPEN_EVENT, type AssistantContext } from '../../utils/aiAssistantEvents';
import { openTaskProcessModal } from '../../utils/taskProcessModalEvents';
import { sendBotMessageViaGateway } from '../../utils/botGateway';
import { fetchSessionBootstrap } from '../../utils/sessionCache';
import { isMissingRpcError } from '../../utils/notificationConversationRpc';
import {
  canQuickReplyNotification,
  resolveDirectQuickReplyRecipient,
} from '../../utils/notificationQuickReply';
import {
  areNotificationUnreadSummariesEqual,
  EMPTY_NOTIFICATION_UNREAD_SUMMARY,
  normalizeNotificationUnreadSummary,
  sumNotificationUnread,
  type NotificationUnreadSection,
  type NotificationUnreadSummaryMap,
} from '../../utils/notificationUnreadSummary';
import {
  setUiNotificationOverlayItems,
  setUiNotificationOverlayViewer,
  setUiNotificationOverlayPagination,
  setUiNotificationOverlayUnreadSummary,
} from '../../utils/uiNotificationOverlayStore';
import {
  botMessageInsertBus,
  noteInsertBus, inboxMessageBus,
  smsMessageInsertBus,
  voipCallInsertBus,
  aiMessageUpdateBus,
} from '../../utils/communicationRealtimeBus';
import { dedupeAttachments, extractBotMessageAttachments } from '../../utils/messageAttachments';
import { getSmsThreadKey, getVoipThreadKey } from '../../utils/notificationViewModels';
import { getAttachmentsPreviewLabel } from '../../utils/messagePreview';
import { parseNoteContent, type NoteAttachment } from '../../utils/noteContent';
import { canCurrentUserAccessInternalSystemNote, isInternalSystemNoteRow } from '../../utils/internalNoteAccess';
import { canAccessChannelMessage, filterNotificationUnreadSummaryByPermissions, type MessagingChannelKey } from '../../utils/channelPermissions';
import { notificationActions, notificationThread, shouldAlert } from '../../supabase/functions/web-push/messagePolicy';
import { extractNotificationLinkTarget, inboxPresentation } from '../../supabase/functions/web-push/nativePayload';
import { createInboxReadState } from '../../utils/inboxReadState';
import { loadInboxDetails } from '../../utils/nativeInboxPresentation';
import { startInboxRecovery } from '../../utils/nativeInboxRecovery';
import { listenForNativeActions, nativeAlerts } from '../../utils/nativeAlertActions';
import { isNativeCapacitorApp } from '../../utils/nativeBridge';
import {
  hasCachedNativeFcmToken,
  registerNativeNotificationTapListener,
  scheduleNativeOverlayNotification,
  syncNativeFcmTokenToServer,
  type NativeNotificationChannelKey,
} from '../../utils/nativeNotifications';
import type { PermissionMap } from '../../utils/permissions';
import {
  AGENT_CONVERSATION_PREFIX,
  extractAgentKeyFromRow,
  getAgentTitleFa,
  isAgentConversationKey,
  isAgentNoteRow,
} from '../../utils/aiAgentCatalog';

type RuntimeSection = NotificationUnreadSection | 'bot_direct_messages';
type RuntimeRevisions = Record<RuntimeSection, number>;

type NotificationRuntimeValue = {
  ai: AiNotificationSnapshot;
  markAiRead: (conversationKey:string,sourceType:'ai_message'|'note',sourceId:string)=>Promise<boolean>;
  ready: boolean;
  summary: NotificationUnreadSummaryMap;
  communicationUnread: number;
  alertsUnread: number;
  revisions: RuntimeRevisions;
  refreshSummary: () => Promise<void>;
  refreshOverlay: () => Promise<void>;
  markEntriesRead: (entries: Array<{ section: RuntimeSection; sourceType: string; sourceId: string }>) => Promise<void>;
  markCommunicationRead: (
    channel: 'internal' | 'bot' | 'instagram',
    conversationKey: string,
    rows: Array<{ id?: unknown; created_at?: unknown }>,
  ) => Promise<boolean>;
};

type OverlayFeedRow = {
  section: RuntimeSection;
  source_type: string;
  source_id: string;
  title: string | null;
  body: string | null;
  created_at: string | null;
  module_id: string | null;
  record_id: string | null;
  conversation_key: string | null;
  payload: Record<string, any> | null;
  priority?: number | null;
  last_event_at?: string | null;
  feed_cursor?: string | null;
  has_more?: boolean | null;
};

const COMMUNICATION_SECTIONS = [
  'instagram_messages',
  'notes',
  'bot_messages',
  'bot_group_messages',
  'bot_direct_messages',
  'sms_messages',
] as const;
const ALERT_SECTIONS = ['tasks', 'responsibilities', 'system_messages'] as const;
const OVERLAY_SOURCE = 'notification-runtime';
const isAbortRequestError = (error: any) => {
  const text = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  return error?.name === 'AbortError' || text.includes('aborterror') || text.includes('request was aborted');
};
const isTransientOverlayFeedError = (error: any) => {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].map((value) => String(value || '').toLowerCase()).join(' ');
  return isAbortRequestError(error)
    || text.includes('failed to fetch')
    || text.includes('networkerror')
    || text.includes('network request failed')
    || text.includes('http2')
    || text.includes('connection reset')
    || text.includes('err_failed');
};
const isOverlayFeedTimeoutError = (error: any) => {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].map((value) => String(value || '').toLowerCase()).join(' ');
  return error?.code === '57014' || text.includes('statement timeout') || text.includes('canceling statement due to statement timeout');
};
const wait = (delayMs: number) => new Promise<void>((resolve) => {
  window.setTimeout(resolve, delayMs);
});
const chunkArray = <T,>(items: T[], size: number) => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
};
const EMPTY_REVISIONS: RuntimeRevisions = {
  instagram_messages: 0,
  notes: 0,
  bot_messages: 0,
  bot_group_messages: 0,
  bot_direct_messages: 0,
  system_messages: 0,
  sms_messages: 0,
  voip_calls: 0,
  tasks: 0,
  responsibilities: 0,
};

const toReadStateSection = (section: RuntimeSection) => (
  section === 'bot_group_messages' ? 'bot_messages' : section
);

const toSummarySection = (section: RuntimeSection): NotificationUnreadSection | null => {
  if (
    section === 'instagram_messages'
    || section === 'notes'
    || section === 'bot_messages'
    || section === 'bot_direct_messages'
    || section === 'system_messages'
    || section === 'sms_messages'
    || section === 'voip_calls'
    || section === 'tasks'
    || section === 'responsibilities'
  ) return section;
  return null;
};

const isBotOverlaySection = (section: RuntimeSection | string) => (
  section === 'bot_messages' || section === 'bot_group_messages' || section === 'bot_direct_messages'
);

const resolveOverlayGroupKey = (row: OverlayFeedRow): string | null => {
  const conversationKey = String(row.conversation_key || row.payload?.conversation_key || '').trim();
  if (row.section === 'bot_messages') {
    const target = String(row.payload?.bot_group_id || conversationKey || row.source_id).trim();
    return target ? `bot_group:${target}` : null;
  }
  if (row.section === 'bot_direct_messages') {
    const target = String(row.payload?.direct_thread_id || conversationKey || row.source_id).trim();
    return target ? `bot_direct:${target}` : null;
  }
  if (row.section === 'notes') {
    const category = String(row.payload?.category || '').trim().toLowerCase();
    if (category === 'agent' || isAgentNoteRow(row)) {
      const target = conversationKey || extractAgentKeyFromRow(row) || row.source_id;
      return target ? `agent:${target}` : null;
    }
    if (category === 'system' || category === 'assistant') return null;
    if (isGroupNoteOverlayRow(row)) {
      const target = String(row.payload?.chat_group_id || conversationKey || row.source_id).trim();
      return target ? `internal_group:${target}` : null;
    }
    const target = conversationKey || String(row.payload?.author_id || row.source_id).trim();
    return target ? `internal_direct:${target}` : null;
  }
  if (row.section === 'sms_messages') {
    return `sms:${getSmsThreadKey(row.payload || row)}`;
  }
  if (row.section === 'voip_calls') {
    return `voip:${getVoipThreadKey(row.payload || row)}`;
  }
  return null;
};

const NotificationRuntimeContext = createContext<NotificationRuntimeValue | null>(null);
const NOOP_NOTIFICATION_RUNTIME: NotificationRuntimeValue = {
  ai: EMPTY_AI_NOTIFICATIONS,
  markAiRead: async()=>false,
  ready: false,
  summary: EMPTY_NOTIFICATION_UNREAD_SUMMARY,
  communicationUnread: 0,
  alertsUnread: 0,
  revisions: EMPTY_REVISIONS,
  refreshSummary: async () => undefined,
  refreshOverlay: async () => undefined,
  markEntriesRead: async () => undefined,
  markCommunicationRead: async () => false,
};

const mapRealtimeSection = (table: string, row: Record<string, any>): RuntimeSection | null => {
  if (table === 'notes') return 'notes';
  if (table === 'counterparty_bot_groups' || table === 'counterparty_bot_messages') return 'bot_messages';
  if (table === 'counterparty_bot_direct_threads' || table === 'counterparty_bot_direct_messages') return 'bot_direct_messages';
  if (table === 'outbound_messages' && String(row?.channel_type || '').trim() === 'sms') return 'sms_messages';
  if (table === 'voip_call_logs') return 'voip_calls';
  if (table === 'tasks') return 'tasks';
  if (table === 'notification_inbox_items') {
    const section = String(row?.section || '').trim();
    if (section === 'bot_group_messages') return 'bot_messages';
    if (Object.prototype.hasOwnProperty.call(EMPTY_REVISIONS, section)) return section as RuntimeSection;
  }
  if (table === 'notification_read_states') {
    const section = String(row?.section || '').trim();
    if (section === 'sms') return 'sms_messages';
    if (section in EMPTY_REVISIONS) return section as RuntimeSection;
  }
  if (table === 'instagram_conversations') return 'instagram_messages';
  if (table === 'communication_read_cursors') {
    if(row.channel==='instagram')return 'instagram_messages';
    return String(row?.channel || '').trim() === 'bot' ? 'bot_messages' : 'notes';
  }
  return null;
};

const getOverlayKind = (row: OverlayFeedRow) => {
  if (row.section === 'notes') {
    const category = String(row.payload?.category || '').trim().toLowerCase();
    if (category === 'agent' || isAgentNoteRow(row)) return 'agent';
    return category === 'assistant' ? 'assistant' : 'note';
  }
  if (isBotOverlaySection(row.section)) return 'bot';
  if (row.section === 'sms_messages') return 'sms';
  if (row.section === 'voip_calls') return 'voip_call';
  if (row.section === 'tasks') return 'task';
  return 'responsibility';
};

const isGroupNoteOverlayRow = (row: OverlayFeedRow) => {
  if (row.section !== 'notes') return false;
  const category = String(row.payload?.category || '').trim().toLowerCase();
  if (category === 'agent' || category === 'system' || category === 'assistant' || isAgentNoteRow(row)) return false;
  const key = String(row.conversation_key || row.payload?.conversation_key || '').trim();
  const groupId = String(row.payload?.chat_group_id || '').trim();
  return category === 'group' || key.startsWith('group:') || Boolean(groupId);
};

const isWhatsAppOverlayRow = (row: OverlayFeedRow) => {
  if (!isBotOverlaySection(row.section)) return false;
  const channelType = String(row.payload?.channel_type || row.payload?.platform || '').trim().toLowerCase();
  return channelType === 'whatsapp';
};

const getOverlayChannel = (row: OverlayFeedRow) => {
  if (row.section === 'notes') {
    const category = String(row.payload?.category || '').trim().toLowerCase();
    if (category === 'agent' || isAgentNoteRow(row)) return 'agent';
    if (category === 'system' || category === 'assistant') return 'system';
    return isGroupNoteOverlayRow(row) ? 'groups' : 'internal';
  }
  if (isWhatsAppOverlayRow(row)) return 'whatsapp';
  if (isBotOverlaySection(row.section)) return 'bot';
  if (row.section === 'sms_messages') return 'sms';
  if (row.section === 'voip_calls') return 'voip';
  if (row.section === 'tasks' || row.section === 'responsibilities') return 'system';
  return 'generic';
};

const getPayloadText = (payload: Record<string, any> | null | undefined, keys: string[]) => {
  for (const key of keys) {
    const value = String(payload?.[key] || '').trim();
    if (value) return value;
  }
  return '';
};

const normalizeOverlayAttachment = (value: any): NoteAttachment | null => {
  const url = String(value?.url || value?.file_url || value?.download_url || '').trim();
  if (!url) return null;
  const fallbackName = String(url.split('?')[0].split('#')[0].split('/').pop() || 'فایل').trim() || 'فایل';
  return {
    name: String(value?.name || value?.file_name || value?.fileName || fallbackName).trim() || fallbackName,
    url,
    mimeType: String(value?.mimeType || value?.mime_type || '').trim() || null,
    fileType: String(value?.fileType || value?.file_type || value?.message_type || '').trim() || null,
  };
};

const resolveOverlayAttachments = (row: OverlayFeedRow): NoteAttachment[] => {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const previewItems = Array.isArray((payload as any).attachment_previews)
    ? (payload as any).attachment_previews
    : [];
  const metaAttachments = Array.isArray((payload as any).attachments)
    ? (payload as any).attachments
    : [];
  const directItems = [...previewItems, ...metaAttachments].map(normalizeOverlayAttachment);
  if (isBotOverlaySection(row.section)) {
    const botItems = extractBotMessageAttachments({
      file_url: (payload as any).file_url || null,
      file_name: (payload as any).file_name || null,
      mime_type: (payload as any).mime_type || null,
      payload,
    });
    return dedupeAttachments([...directItems, ...botItems]);
  }
  return dedupeAttachments(directItems);
};

const getOverlayModuleSingularTitle = (moduleId?: string | null) => {
  const normalizedModuleId = String(moduleId || '').trim();
  const moduleConfig = normalizedModuleId ? MODULES[normalizedModuleId] : null;
  return String(moduleConfig?.titles?.faSingular || moduleConfig?.titles?.fa || normalizedModuleId || 'رکورد').trim();
};

const resolveResponsibilityOverlayBody = (row: OverlayFeedRow) => {
  const moduleTitle = getOverlayModuleSingularTitle(row.module_id || row.payload?.module_id || row.source_type);
  const action = String(row.payload?.action || '').trim().toLowerCase();
  if (action === 'insert') {
    return `یک ${moduleTitle} جدید ایجاد شد.`;
  }
  return `یک ${moduleTitle} به شما ارجاع داده شد.`;
};

const resolveInternalOverlayKindLabel = (row: OverlayFeedRow) => {
  const category = String(row.payload?.category || '').trim().toLowerCase();
  if (category === 'agent' || isAgentNoteRow(row)) {
    return row.payload?.waiting_approval_id ? 'در انتظار تأیید ایجنت' : 'پیام ایجنت هوشمند';
  }
  if (category === 'assistant') return 'هوش مصنوعی';
  if (category === 'system') return 'پیام سیستم';
  return 'پیام داخلی';
};

const resolveInternalOverlayConversationTitle = (row: OverlayFeedRow) => {
  const payload = row.payload || {};
  const category = String(payload.category || '').trim().toLowerCase();
  if (category === 'agent' || isAgentNoteRow(row)) {
    const agentKey = extractAgentKeyFromRow(row);
    return agentKey ? getAgentTitleFa(agentKey) : (String(row.title || '').trim() || 'ایجنت هوشمند');
  }
  if (category === 'system' || category === 'assistant') {
    return String(row.title || '').trim() || 'پیام سیستم';
  }
  if (isGroupNoteOverlayRow(row)) {
    return getPayloadText(payload, ['chat_group_name', 'group_title', 'conversation_title'])
      || String(row.title || '').trim()
      || 'گروه داخلی';
  }
  return getPayloadText(payload, [
    'sender_display_name',
    'author_name',
    'display_name',
    'conversation_title',
    'group_title',
    'chat_group_name',
  ]) || String(row.title || '').trim() || 'پیام داخلی';
};

const resolveOverlayTitle = (row: OverlayFeedRow) => {
  if (row.section === 'notes') return resolveInternalOverlayConversationTitle(row);
  if (isBotOverlaySection(row.section)) {
    return inboxPresentation(row).title;
  }
  return String(row.title || '').trim() || 'اعلان جدید';
};

const resolveOverlayBody = (row: OverlayFeedRow) => {
  if (row.section === 'responsibilities') return resolveResponsibilityOverlayBody(row);
  const attachments = resolveOverlayAttachments(row);
  const rawBody = String(row.body || '').trim();
  const parsed = parseNoteContent(rawBody);
  const combinedAttachments = dedupeAttachments([...attachments, ...parsed.attachments]);
  const text = String(parsed.text || '').replace(/\s+/g, ' ').trim();
  const isJsonText = /^\s*(\{|\[).*("attachments"|"file_url"|"url"|"mime_type"|"name":)/i.test(text);
  const cleanText = isJsonText ? '' : text;

  if (cleanText && !/^لینک$/i.test(cleanText)) {
    if (combinedAttachments.length > 0) {
      return `${cleanText} · ${getAttachmentsPreviewLabel(combinedAttachments)}`;
    }
    return cleanText;
  }
  if (combinedAttachments.length > 0) {
    return getAttachmentsPreviewLabel(combinedAttachments);
  }
  return 'برای مشاهده جزئیات کلیک کنید.';
};

const resolveOverlayAvatarUrl = (row: OverlayFeedRow) => {
  if (isBotOverlaySection(row.section)) {
    return getPayloadText(row.payload, ['group_avatar_url', 'counterparty_image_url', 'avatar_url']) || null;
  }
  if (row.section === 'notes') {
    return getPayloadText(row.payload, ['author_avatar_url', 'sender_avatar_url', 'conversation_avatar_url', 'avatar_url']) || null;
  }
  return getPayloadText(row.payload, ['conversation_avatar_url', 'sender_avatar_url', 'author_avatar_url', 'avatar_url']) || null;
};

const resolveOverlayAvatarName = (row: OverlayFeedRow) => {
  if (isBotOverlaySection(row.section)) {
    return getPayloadText(row.payload, ['group_title', 'conversation_title'])
      || String(row.title || '').trim()
      || null;
  }
  return resolveOverlayTitle(row);
};

const resolveBotOverlaySenderName = (row: OverlayFeedRow) => {
  const payload = row.payload || {};
  const username = String(payload.username || '').trim().replace(/^@+/, '');
  return getPayloadText(payload, ['sender_display_name', 'sender_name'])
    || (username ? `@${username}` : '')
    || String(payload.sender_id || payload.user_id || payload.object_guid || '').trim()
    || '';
};

const buildBotDirectConversationKey = (channel: string, chatId: string) =>
  `bot:direct:${String(channel || '').trim()}:${String(chatId || '').trim()}`;

const normalizeRealtimeIdArray = (value: unknown) => (
  Array.isArray(value)
    ? value.map((item) => String(item || '').trim()).filter(Boolean)
    : [] as string[]
);

const buildRealtimeInternalOverlayRow = (
  row: Record<string, any>,
  identity: { userId: string; roleId: string },
): OverlayFeedRow | null => {
  const userId = String(identity.userId || '').trim();
  if (!userId) return null;
  const authorId = String(row?.author_id || row?.metadata?.author_id || '').trim();
  const mentionedUsers = normalizeRealtimeIdArray(row?.mention_user_ids);
  const mentionedRoles = normalizeRealtimeIdArray(row?.mention_role_ids);
  const isAgent = isAgentNoteRow(row);
  if (isAgent && authorId === userId) return null;
  const isSystem = isInternalSystemNoteRow(row);
  const allowed = isSystem
    ? canCurrentUserAccessInternalSystemNote(row, userId, identity.roleId)
    : authorId !== userId && (
      mentionedUsers.includes(userId)
      || (Boolean(identity.roleId) && mentionedRoles.includes(String(identity.roleId).trim()))
    );
  if (!allowed) return null;

  const metadata = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const agentKey = isAgent ? extractAgentKeyFromRow(row) : null;
  const groupId = String(metadata?.chat_group_id || '').trim();
  const directConversationKey = authorId && mentionedUsers.includes(userId)
    ? `direct:${[authorId, userId].sort().join(':')}`
    : '';
  const conversationKey = isAgent
    ? (String(metadata?.conversation_key || '').trim() || `${AGENT_CONVERSATION_PREFIX}${agentKey || 'lead_orchestrator'}`)
    : isSystem
      ? 'system'
      : String(metadata?.conversation_key || '').trim() || (groupId ? `group:${groupId}` : directConversationKey);
  const parsed = parseNoteContent(String(row?.content || ''));
  const metaAttachments = (Array.isArray(metadata?.attachments) ? metadata.attachments : [])
    .map(normalizeOverlayAttachment)
    .filter((item: NoteAttachment | null): item is NoteAttachment => Boolean(item));
  const combinedAttachments = dedupeAttachments([...parsed.attachments, ...metaAttachments]);
  const category = isAgent
    ? 'agent'
    : isSystem
      ? (String(row?.source_type || metadata?.source_type || '').trim().toLowerCase() === 'ai' ? 'assistant' : 'system')
      : (groupId ? 'group' : 'internal');
  const resolvedPriority = isAgent
    ? Math.max(Number(metadata?.priority || 0), metadata?.waiting_approval_id ? 15 : 10)
    : Number(metadata?.priority || 0);
  return {
    section: 'notes',
    source_type: 'note',
    source_id: String(row?.id || '').trim(),
    title: isAgent
      ? getAgentTitleFa(agentKey)
      : isSystem
        ? 'پیام سیستم'
        : (String(row?.author_name || metadata?.author_name || '').trim() || 'پیام داخلی'),
    body: parsed.text || (combinedAttachments.length > 0 ? 'فایل ارسال شد.' : 'پیام جدید'),
    created_at: String(row?.created_at || row?.updated_at || '').trim() || null,
    module_id: String(row?.module_id || '').trim() || null,
    record_id: String(row?.record_id || '').trim() || null,
    conversation_key: conversationKey || null,
    priority: resolvedPriority,
    payload: {
      ...metadata,
      author_id: authorId,
      category,
      agent_key: agentKey || metadata?.agent_key || null,
      conversation_key: conversationKey || null,
      priority: resolvedPriority,
      author_name: String(row?.author_name || metadata?.author_name || '').trim() || (isAgent ? getAgentTitleFa(agentKey) : null),
      attachment_previews: combinedAttachments,
    },
  };
};

export const NotificationRuntimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [identity, setIdentity] = useState({ userId: '', roleId: '', orgId: '', fullName: '' });
  const permissionsRef = useRef<PermissionMap | null>(null);
  const [permissionsState, setPermissionsState] = useState<PermissionMap | null>(null);
  const [visibleOverlayCounts, setVisibleOverlayCounts] = useState<Partial<Record<NotificationUnreadSection, number>>>({});
  const realtimeAllowed = useOrgPlanFeature('internal_realtime_notifications', identity.orgId, true);
  const viewerRef = useRef(identity);
  viewerRef.current = identity;
  const [ready, setReady] = useState(false);
  const [summary, setSummary] = useState<NotificationUnreadSummaryMap>(EMPTY_NOTIFICATION_UNREAD_SUMMARY);
  const [ai,setAi]=useState<AiNotificationSnapshot>(EMPTY_AI_NOTIFICATIONS);
  const [revisions, setRevisions] = useState<RuntimeRevisions>(EMPTY_REVISIONS);
  const refreshTimerRef = useRef<number | null>(null);
  const realtimeConnectedRef = useRef(false);
  const reads = useMemo(createInboxReadState, [identity.orgId, identity.userId]);
  const republish = useRef<() => void>(() => {});
  const overlayRowsRef = useRef<OverlayFeedRow[]>([]);
  const overlayLoadMoreInFlightRef = useRef(false);
  const summaryRefreshInFlightRef = useRef<Promise<void> | null>(null);
  const overlayRefreshInFlightRef = useRef<Promise<void> | null>(null);
  const [overlayLoadingMore, setOverlayLoadingMore] = useState(false);
  const loadOverlayPageRef = useRef<(beforeCursor: string | null, append: boolean) => Promise<void>>(async () => {});

  useLayoutEffect(() => {
    setUiNotificationOverlayViewer(identity.orgId, identity.userId);
  }, [identity.orgId, identity.userId]);

  useEffect(() => {
    let cancelled = false;
    void fetchSessionBootstrap(supabase).then((snapshot) => {
      if (cancelled) return;
      const nextPerms = (snapshot.permissions || null) as PermissionMap | null;
      permissionsRef.current = nextPerms;
      setPermissionsState(nextPerms);
      setIdentity({
        userId: String(snapshot.user?.id || '').trim(),
        roleId: String(snapshot.roleId || '').trim(),
        orgId: String(snapshot.orgId || snapshot.profile?.org_id || '').trim(),
        fullName: String(snapshot.profile?.full_name || '').trim(),
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSummary = useCallback(async () => {
    if (!identity.userId || !identity.orgId) return;
    if (summaryRefreshInFlightRef.current) {
      await summaryRefreshInFlightRef.current;
      if (viewerRef.current.orgId !== identity.orgId || viewerRef.current.userId !== identity.userId) return;
      if (summaryRefreshInFlightRef.current) return summaryRefreshInFlightRef.current;
    }

    const request = (async () => {
      let response = await supabase.rpc('get_notification_unread_summary_v2', { p_variant: null });
      if (isMissingRpcError(response.error)) {
        response = await supabase.rpc('get_notification_unread_summary_v1', { p_variant: null });
      }
      if (response.error) {
        if (!isMissingRpcError(response.error) && !isAbortRequestError(response.error)) {
          console.warn('Could not refresh central notification summary', response.error);
        }
        return;
      }
      const nextSummary = normalizeNotificationUnreadSummary(response.data);
      const aiResponse=await supabase.rpc('get_ai_notification_snapshot_v1');
      if(viewerRef.current.orgId!==identity.orgId||viewerRef.current.userId!==identity.userId)return;
      if(aiResponse&&!aiResponse.error){
        const nextAi=normalizeAiNotifications(aiResponse.data);
        setAi(current=>JSON.stringify(current)===JSON.stringify(nextAi)?current:nextAi);
      }
      // V2 is the sole unread source. Older deployments may use V1 only until
      // the messaging migration is applied; they intentionally do not run a
      // second client-side query path.
      setSummary((current) => (
        areNotificationUnreadSummariesEqual(current, nextSummary) ? current : nextSummary
      ));
      setReady(true);
    })();

    summaryRefreshInFlightRef.current = request;
    try {
      await request;
    } finally {
      if (summaryRefreshInFlightRef.current === request) {
        summaryRefreshInFlightRef.current = null;
      }
    }
  }, [identity.orgId, identity.userId]);

  const markAiRead=useCallback(async(conversationKey:string,sourceType:'ai_message'|'note',sourceId:string)=>{
    if(!identity.orgId||!identity.userId||!conversationKey||!sourceId)return false;
    const result=await supabase.rpc('mark_ai_conversation_read_v1',{p_conversation_key:conversationKey,p_source_type:sourceType,p_source_id:sourceId});
    if(result.error||result.data!==true)return false;
    await refreshSummary();return true;
  },[identity.orgId,identity.userId,refreshSummary]);

  useEffect(()=>{
    setAi(EMPTY_AI_NOTIFICATIONS);
    return()=>setUiNotificationOverlayItems([],'ai-notifications');
  },[identity.orgId,identity.userId]);
  useEffect(()=>{
    setUiNotificationOverlayItems(ai.items.map(row=>({
      id:'ai-message:'+row.source_id,groupKey:'agent:'+row.conversation_key,kind:'agent' as const,channel:'agent' as const,
      title:aiNotificationTitle(row),subtitle:row.title,body:row.content,createdAt:row.created_at,
      avatarName:aiNotificationTitle(row),onOpen:()=>{navigate(aiNotificationHref(row));void markAiRead(row.conversation_key,'ai_message',row.source_id);},
      onDismiss:async()=>{await markAiRead(row.conversation_key,'ai_message',row.source_id);},
    })),'ai-notifications');
  },[ai.items,markAiRead,navigate]);

  const markCommunicationRead = useCallback(async (
    channel: 'internal' | 'bot' | 'instagram',
    conversationKey: string,
    rows: Array<{ id?: unknown; created_at?: unknown }>,
  ) => {
    const normalizedConversationKey = String(conversationKey || '').trim();
    if (!normalizedConversationKey || !Array.isArray(rows) || rows.length === 0) return false;
    const latest = rows.reduce<{ id: string; createdAt: string; createdAtMs: number } | null>((result, row) => {
      const id = String(row?.id || '').trim();
      const createdAt = String(row?.created_at || '').trim();
      const createdAtMs = new Date(createdAt).getTime();
      if (!id || !createdAt || !Number.isFinite(createdAtMs)) return result;
      if (!result || createdAtMs > result.createdAtMs || (createdAtMs === result.createdAtMs && id > result.id)) {
        return { id, createdAt, createdAtMs };
      }
      return result;
    }, null);
    if (!latest) return false;
    let response = await supabase.rpc('mark_messaging_read_v2', {
      p_channel: channel,
      p_conversation_key: normalizedConversationKey,
      p_read_through_at: latest.createdAt,
      p_read_through_id: latest.id,
      p_entries: [],
    });
    if (isMissingRpcError(response.error)) {
      response = await supabase.rpc('mark_communication_read', {
        p_channel: channel,
        p_conversation_key: normalizedConversationKey,
        p_read_through_at: latest.createdAt,
        p_read_through_id: latest.id,
      });
    }
    const { data, error } = response;
    if (error) {
      if (!isMissingRpcError(error)) {
        console.warn('Could not persist communication read cursor', error);
      }
      return false;
    }
    if (data !== false) {
      reads.cursor({ channel, conversation_key: normalizedConversationKey, read_through_at: latest.createdAt, read_through_id: latest.id });
      republish.current();
    }
    void refreshSummary();
    return data !== false;
  }, [refreshSummary, reads]);

  const markEntriesRead = useCallback(async (entries: Array<{ section: RuntimeSection; sourceType: string; sourceId: string }>) => {
    if (!identity.orgId || !identity.userId || !Array.isArray(entries) || entries.length === 0) return;
    const readAt = new Date().toISOString();
    const deduped = new Map<string, any>();
    entries.forEach((entry) => {
      const section = String(entry?.section || '').trim() as RuntimeSection;
      const sourceType = String(entry?.sourceType || '').trim();
      const sourceId = String(entry?.sourceId || '').trim();
      if (!section || !sourceType || !sourceId) return;
      deduped.set(`${section}:${sourceType}:${sourceId}`, {
        org_id: identity.orgId,
        user_id: identity.userId,
        section: toReadStateSection(section),
        source_type: sourceType,
        source_id: sourceId,
        read_at: readAt,
        snoozed_until: null,
      });
    });
    if (deduped.size === 0) return;
    const acknowledge = () => {
      deduped.forEach(row => reads.entry(row));
      republish.current();
    };
    setSummary((current) => {
      const next = { ...current };
      deduped.forEach((row) => {
        const summarySection = toSummarySection(row.section);
        if (!summarySection) return;
        next[summarySection] = Math.max(0, Number(next[summarySection] || 0) - 1);
        if (summarySection === 'bot_direct_messages') {
          next.bot_messages = Math.max(0, Number(next.bot_messages || 0) - 1);
        } else if (summarySection === 'bot_messages') {
          next.bot_group_messages = Math.max(0, Number(next.bot_group_messages || 0) - 1);
        }
      });
      return next;
    });
    const rpcEntries = Array.from(deduped.values()).map((row) => ({
      section: row.section,
      source_type: row.source_type,
      source_id: row.source_id,
    }));
    let rpcMissing = false;
    for (const chunk of chunkArray(rpcEntries, 40)) {
      const rpcResult = await supabase.rpc('mark_messaging_read_v2', {
        p_channel: null,
        p_conversation_key: null,
        p_read_through_at: null,
        p_read_through_id: null,
        p_entries: chunk,
      });
      if (!rpcResult.error && rpcResult.data !== false) continue;
      if (rpcResult.data === false || isMissingRpcError(rpcResult.error)) {
        rpcMissing = true;
        break;
      }
      console.warn('Could not persist notification read states through central RPC', rpcResult.error);
      await refreshSummary();
      return;
    }
    if (!rpcMissing) {
      acknowledge();
      void refreshSummary();
      return;
    }
    const { error } = await supabase
      .from('notification_read_states')
      .upsert(Array.from(deduped.values()), { onConflict: 'org_id,user_id,source_type,source_id' });
    if (error) {
      console.warn('Could not persist notification read states', error);
      await refreshSummary();
      return;
    }
    acknowledge();
    void refreshSummary();
  }, [identity.orgId, identity.userId, refreshSummary, reads]);

  const openOverlayRow = useCallback((row: OverlayFeedRow) => {
    if (row.module_id === 'saas_support_tickets' && row.record_id) {
      const isCustomerNotice = row.source_type === 'support_ticket' || row.source_type === 'support_ticket_status';
      navigate(`${isCustomerNotice ? '/support/tickets' : '/taze-system/tickets'}/${row.record_id}`);
      return;
    }
    if (row.section === 'notes') {
      const key = String(row.conversation_key || row.payload?.conversation_key || '').trim();
      const agentKey = extractAgentKeyFromRow(row);
      if (isAgentConversationKey(key) || isAgentNoteRow(row) || agentKey) {
        const targetKey = isAgentConversationKey(key)
          ? key
          : `${AGENT_CONVERSATION_PREFIX}${agentKey || 'lead_orchestrator'}`;
        navigate(`/ai?inbox=1&agent=${encodeURIComponent(targetKey.slice(AGENT_CONVERSATION_PREFIX.length))}`);
        return;
      }
      navigate(key ? `/messages?tab=notes&conversation=${encodeURIComponent(key)}` : '/messages?tab=notes');
      return;
    }
    if (isBotOverlaySection(row.section)) {
      const directThreadId = String(row.payload?.direct_thread_id || '').trim();
      if (directThreadId) {
        navigate(`/messages?tab=bot_direct_messages&botDirectThread=${encodeURIComponent(directThreadId)}`);
        return;
      }
      const groupId = String(row.payload?.bot_group_id || '').trim();
      navigate(groupId ? `/messages?tab=bot_messages&botGroup=${encodeURIComponent(groupId)}` : '/messages?tab=bot_messages');
      return;
    }
    if (row.section === 'sms_messages') {
      navigate('/messages?tab=sms_messages');
      return;
    }
    if (row.section === 'voip_calls') {
      navigate('/contact-center');
      return;
    }
    if (row.section === 'tasks' && (row.record_id || row.source_id)) {
      openTaskProcessModal({ taskId: String(row.record_id || row.source_id) });
      return;
    }
    if (row.module_id && row.record_id) {
      navigate(`/${row.module_id}/${row.record_id}`);
    }
  }, [navigate]);

  const snoozeOverlayRow = useCallback(async (row: OverlayFeedRow, until: string) => {
    const { error } = await supabase.rpc('snooze_notification_overlay_v1', {
      p_section: row.section === 'sms_messages' ? 'sms' : row.section,
      p_source_type: row.source_type,
      p_source_id: row.source_id,
      p_snoozed_until: until,
    });
    if (error && !isMissingRpcError(error)) {
      console.warn('Could not snooze notification', error);
    }
  }, []);

  const markOverlayCommunicationRead = useCallback(async (
    channel: 'internal' | 'bot' | 'instagram',
    conversationKey: string,
    row: OverlayFeedRow,
  ) => {
    if (!row.created_at) return;
    let response = await supabase.rpc('mark_messaging_read_v2', {
      p_channel: channel,
      p_conversation_key: conversationKey,
      p_read_through_at: row.created_at,
      p_read_through_id: row.source_id,
      p_entries: [],
    });
    if (isMissingRpcError(response.error)) {
      response = await supabase.rpc('mark_communication_read', {
        p_channel: channel,
        p_conversation_key: conversationKey,
        p_read_through_at: row.created_at,
        p_read_through_id: row.source_id,
      });
    }
    const { error } = response;
    if (error && !isMissingRpcError(error)) {
      console.warn('Could not mark quick-replied notification as read', error);
    }
  }, []);

  const markOverlayRowRead = useCallback(async (row: OverlayFeedRow) => {
    const stateSection = row.section === 'sms_messages' ? 'sms' : toReadStateSection(row.section);
    let data: unknown = null;
    let error: any = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await supabase.rpc('mark_notification_overlay_read_v1', {
          p_section: stateSection,
          p_source_type: row.source_type,
          p_source_id: row.source_id,
        });
        data = response.data;
        error = response.error;
      } catch (requestError) {
        data = null;
        error = requestError;
      }
      if (!error || isMissingRpcError(error)) break;
      if (attempt < 2 && isTransientOverlayFeedError(error)) {
        await wait(250 * (2 ** attempt));
        continue;
      }
      break;
    }

    const conversationKey = String(row.conversation_key || row.payload?.conversation_key || '').trim();
    const category = String(row.payload?.category || '').trim().toLowerCase();
    const shouldAdvanceConversationCursor = Boolean(
      conversationKey && (
        (row.section === 'notes' && category !== 'system' && category !== 'assistant' && conversationKey !== 'system')
        || isBotOverlaySection(row.section)
      ),
    );

    const acknowledge = () => {
      reads.entry({ ...row, read_at: new Date().toISOString() });
      republish.current();
    };
    if (!error && data === true) {
      acknowledge();
      if (shouldAdvanceConversationCursor) {
        await markOverlayCommunicationRead(isBotOverlaySection(row.section) ? 'bot' : 'internal', conversationKey, row);
      }
      void refreshSummary();
      return;
    }

    if (error && !isMissingRpcError(error)) {
      console.warn('Could not mark overlay notification as read', error);
      return;
    }

    // Compatibility fallback for deployments where the new controlled RPC
    // has not reached the database yet.
    const readAt = new Date().toISOString();
    const { error: fallbackError } = await supabase
      .from('notification_read_states')
      .upsert({
        org_id: identity.orgId,
        user_id: identity.userId,
        section: stateSection,
        source_type: row.source_type,
        source_id: row.source_id,
        read_at: readAt,
        snoozed_until: null,
      }, { onConflict: 'org_id,user_id,source_type,source_id' });
    if (fallbackError) {
      console.warn('Could not persist overlay notification read state', fallbackError);
      return;
    }

    acknowledge();
    if (shouldAdvanceConversationCursor) {
      await markOverlayCommunicationRead(isBotOverlaySection(row.section) ? 'bot' : 'internal', conversationKey, row);
    }
    void refreshSummary();
  }, [identity.orgId, identity.userId, markOverlayCommunicationRead, refreshSummary, reads]);

  const replyToOverlayRow = useCallback(async (row: OverlayFeedRow, text: string) => {
    const replyText = String(text || '').trim();
    if (!replyText) return;

    if (row.section === 'notes') {
      const conversationKey = String(row.conversation_key || row.payload?.conversation_key || '').trim();
      const agentKey = extractAgentKeyFromRow(row);
      if (isAgentConversationKey(conversationKey) || isAgentNoteRow(row)) {
        const targetAgentKey = agentKey || conversationKey.slice(AGENT_CONVERSATION_PREFIX.length).trim() || 'lead_orchestrator';
        const targetConversationKey = isAgentConversationKey(conversationKey)
          ? conversationKey
          : `${AGENT_CONVERSATION_PREFIX}${targetAgentKey}`;
        const { data: replyData, error: replyError } = await supabase.functions.invoke('ai-assistant', {
          body: {
            action: 'reply_agent_message',
            agentKey: targetAgentKey,
            conversationKey: targetConversationKey,
            content: replyText,
            message: replyText,
            replyToId: row.source_id,
            moduleId: row.module_id || null,
            recordId: row.record_id || null,
            triggerAgentReply: true,
          },
        });
        if (replyError) throw replyError;
        if (replyData?.error) throw new Error(String(replyData.error));
        await markOverlayCommunicationRead('internal', targetConversationKey, row);
        return;
      }
      if (!conversationKey.startsWith('direct:') && !conversationKey.startsWith('group:')) {
        throw new Error('این پیام امکان پاسخ سریع ندارد.');
      }

      let mentionUserIds: string[] = [];
      let mentionRoleIds: string[] = [];
      let metadata: Record<string, any> = {};

      if (conversationKey.startsWith('direct:')) {
        const recipientId = resolveDirectQuickReplyRecipient(conversationKey, identity.userId);
        if (!recipientId) {
          throw new Error('گفتگوی مستقیم معتبر نیست.');
        }
        mentionUserIds = [recipientId];
      } else {
        const groupId = conversationKey.slice('group:'.length).trim();
        const { data: group, error } = await supabase
          .from('chat_groups')
          .select('id, user_ids, role_ids')
          .eq('org_id', identity.orgId)
          .eq('id', groupId)
          .maybeSingle();
        if (error) throw error;
        if (!group?.id) throw new Error('گروه گفتگو پیدا نشد.');
        mentionUserIds = (Array.isArray(group.user_ids) ? group.user_ids : [])
          .map((item: unknown) => String(item || '').trim())
          .filter((item: string) => item && item !== identity.userId);
        mentionRoleIds = (Array.isArray(group.role_ids) ? group.role_ids : [])
          .map((item: unknown) => String(item || '').trim())
          .filter(Boolean);
        metadata = { chat_group_id: groupId };
      }

      const [{ insertNotesWithFallback }, { serializeNoteContent }] = await Promise.all([
        import('../../utils/noteDispatch'),
        import('../../utils/noteContent'),
      ]);
      await insertNotesWithFallback([{
        org_id: identity.orgId,
        module_id: row.module_id,
        record_id: row.record_id,
        content: serializeNoteContent(replyText),
        reply_to: row.source_id,
        mention_user_ids: mentionUserIds,
        mention_role_ids: mentionRoleIds,
        author_id: identity.userId,
        author_name: identity.fullName || null,
        metadata,
      }]);
      await markOverlayCommunicationRead('internal', conversationKey, row);
      return;
    }

    if (isBotOverlaySection(row.section)) {
      const directThreadId = String(row.payload?.direct_thread_id || '').trim();
      if (directThreadId) {
        const { data: thread, error: threadError } = await supabase
          .from('counterparty_bot_direct_threads')
          .select('id, channel_type, chat_id, target_module_id, target_record_id, customer_id, supplier_id, employee_id, profile_id')
          .eq('org_id', identity.orgId)
          .eq('id', directThreadId)
          .maybeSingle();
        if (threadError) throw threadError;
        if (!thread?.id) throw new Error('پی‌وی بات پیدا نشد.');
        const textToSend = String(replyText || '').trim();
        if (String(thread.channel_type || '').trim().toLowerCase() === 'whatsapp') {
          const { data: waData, error: waError } = await supabase.functions.invoke('whatsapp-inbox', {
            body: { action: 'send', threadId: thread.id, text: textToSend },
          });
          if (waError || waData?.error || !waData?.accepted) {
            throw waError || new Error(waData?.error || 'ارسال پیام واتساپ ناموفق بود.');
          }
          const conversationKey = buildBotDirectConversationKey('whatsapp', String(thread.chat_id || ''));
          await markOverlayCommunicationRead('bot', conversationKey, row);
          return;
        }
        await sendBotMessageViaGateway({
          channel: String(thread.channel_type || '').trim() as any,
          chatId: String(thread.chat_id || '').trim(),
          text: textToSend,
          moduleId: String(thread.target_module_id || '').trim() || undefined,
          recordId: String(thread.target_record_id || '').trim() || undefined,
        });
        const nowIso = new Date().toISOString();
        const { error: insertError } = await supabase.from('counterparty_bot_direct_messages').insert([{
          org_id: identity.orgId,
          direct_thread_id: thread.id,
          channel_type: String(thread.channel_type || '').trim() || null,
          chat_id: String(thread.chat_id || '').trim() || null,
          target_module_id: String(thread.target_module_id || '').trim() || null,
          target_record_id: String(thread.target_record_id || '').trim() || null,
          customer_id: thread.customer_id || null,
          supplier_id: thread.supplier_id || null,
          employee_id: thread.employee_id || null,
          profile_id: thread.profile_id || null,
          direction: 'outbound',
          message_type: 'text',
          content_text: textToSend,
          created_by: identity.userId,
          payload: {
            sender_user_id: identity.userId,
            sender_profile_id: identity.userId,
            sender_display_name: identity.fullName || null,
          },
        }]);
        if (insertError) throw insertError;
        await supabase
          .from('counterparty_bot_direct_threads')
          .update({
            last_outbound_at: nowIso,
            last_message_at: nowIso,
            last_message_preview: textToSend || null,
          })
          .eq('org_id', identity.orgId)
          .eq('id', directThreadId);
        const conversationKey = buildBotDirectConversationKey(String(thread.channel_type || ''), String(thread.chat_id || ''));
        await markOverlayCommunicationRead('bot', conversationKey, row);
        return;
      }
      const botGroupId = String(row.payload?.bot_group_id || '').trim();
      if (!botGroupId) throw new Error('گروه بات مشخص نیست.');
      const { data: group, error } = await supabase
        .from('counterparty_bot_groups')
        .select('id, customer_id, supplier_id, channel_type, bot_chat_id')
        .eq('org_id', identity.orgId)
        .eq('id', botGroupId)
        .maybeSingle();
      if (error) throw error;
      if (!group?.id) throw new Error('گروه بات پیدا نشد.');
      const { sendCounterpartyBotGroupMessage } = await import('../../utils/botGateway');
      await sendCounterpartyBotGroupMessage({
        group,
        text: replyText,
        payload: { reply_to_message_id: row.source_id },
        messageType: 'text',
      });
      await supabase
        .from('counterparty_bot_groups')
        .update({ status: 'active', last_outbound_at: new Date().toISOString() })
        .eq('org_id', identity.orgId)
        .eq('id', botGroupId);
      await markOverlayCommunicationRead('bot', `bot:${botGroupId}`, row);
      return;
    }

    throw new Error('این اعلان امکان پاسخ سریع ندارد.');
  }, [identity.fullName, identity.orgId, identity.userId, markOverlayCommunicationRead]);

  const publishOverlayRows = useCallback((rows: OverlayFeedRow[]) => {
    const visibleRows = rows.filter((row) => {
      if (reads.has(row) || !shouldAlert(row,identity.userId)) return false;
      const channel = getOverlayChannel(row);
      let policyChannel: MessagingChannelKey | null = null;
      if (channel === 'groups') policyChannel = 'internal_groups';
      else if (channel === 'whatsapp') policyChannel = 'whatsapp';
      else if (channel === 'bot') policyChannel = row.section === 'bot_direct_messages' ? 'bot_direct' : 'bot_group';
      else if (channel === 'sms') policyChannel = 'sms';
      else if (channel === 'voip') policyChannel = 'voip';
      if (!policyChannel) return true;
      return canAccessChannelMessage(permissionsRef.current, policyChannel, {
        direction: String(row.payload?.direction || 'inbound'),
        forNotify: true,
        moduleId: row.module_id || row.payload?.module_id || null,
        recordId: row.record_id || row.payload?.record_id || row.payload?.customer_id || row.payload?.lead_id || null,
        tags: Array.isArray(row.payload?.tags) ? row.payload.tags : null,
        extra: row.payload || null,
        viewer: { userId: identity.userId, roleId: identity.roleId },
      });
    });
    const nextCounts: Partial<Record<NotificationUnreadSection, number>> = {
      notes: 0,
      sms_messages: 0,
      voip_calls: 0,
      bot_messages: 0,
      bot_group_messages: 0,
      bot_direct_messages: 0,
    };
    visibleRows.forEach((row) => {
      if (row.section in nextCounts) {
        nextCounts[row.section as NotificationUnreadSection] = (nextCounts[row.section as NotificationUnreadSection] || 0) + 1;
      }
    });
    setVisibleOverlayCounts((prev) => {
      const keys = Object.keys(nextCounts) as NotificationUnreadSection[];
      const same = keys.every((k) => prev[k] === nextCounts[k]);
      return same ? prev : { ...prev, ...nextCounts };
    });
    setUiNotificationOverlayItems(visibleRows.map((row) => {
      const kind = getOverlayKind(row);
      const conversationKey = String(row.conversation_key || row.payload?.conversation_key || '').trim();
      const attachments = resolveOverlayAttachments(row);
      const priority = Number(
        row.priority
        ?? row.payload?.priority
        ?? (kind === 'agent' ? (row.payload?.waiting_approval_id ? 15 : 10) : 0),
      ) || 0;
      const link = extractNotificationLinkTarget({
        section: row.section, moduleId: row.module_id, recordId: row.record_id,
        cleanText: row.body, payload: row.payload,
      });
      const canQuickReply = canQuickReplyNotification({
        section: row.section,
        category: String(row.payload?.category || (kind === 'agent' ? 'agent' : '')),
        conversationKey,
      });
      return {
        id: `${row.section}:${row.source_type}:${row.source_id}`,
        groupKey: resolveOverlayGroupKey(row),
        kind,
        channel: getOverlayChannel(row),
        kindLabel: row.section === 'notes' ? resolveInternalOverlayKindLabel(row) : undefined,
        priority,
        title: resolveOverlayTitle(row),
        linkAction: link ? {
          label: link.label || 'باز کردن لینک',
          target: link.route || link.url,
          open: () => {
            if (link.route) navigate(link.route);
            else if (link.url) window.open(link.url, '_blank', 'noopener,noreferrer');
            void markOverlayRowRead(row);
          },
        } : undefined,
        subtitle: isBotOverlaySection(row.section)
          ? resolveBotOverlaySenderName(row)
          : isGroupNoteOverlayRow(row)
            ? (getPayloadText(row.payload, ['sender_display_name', 'author_name']) || undefined)
            : undefined,
        body: resolveOverlayBody(row),
        attachments,
        hasAttachments: attachments.length > 0,
        avatarUrl: resolveOverlayAvatarUrl(row),
        avatarName: resolveOverlayAvatarName(row),
        createdAt: row.created_at,
        taskId: row.section === 'tasks' ? (String(row.record_id || row.source_id || '').trim() || null) : null,
        onOpen: () => { openOverlayRow(row); void markOverlayRowRead(row); },
        onCallback: row.section === 'voip_calls' && row.payload?.source_number
          ? () => navigate('/contact-center?callback=' + encodeURIComponent(row.source_id)) : undefined,
        callbackPhone: row.section === 'voip_calls'
          ? (String(row.payload?.callback_phone || row.payload?.source_number || '').replace(/[\s()-]/g, '').trim() || null)
          : null,
        callbackContactName: row.section === 'voip_calls'
          ? (String(row.payload?.callback_contact_name || '').trim() || null)
          : null,
        callbackModuleId: row.section === 'voip_calls'
          ? (String(row.module_id || row.payload?.module_id || '').trim() || null)
          : null,
        callbackRecordId: row.section === 'voip_calls'
          ? (String(row.record_id || row.payload?.record_id || '').trim() || null)
          : null,
        onDismiss: () => markOverlayRowRead(row),
        onSnooze: (until: string) => {
          void snoozeOverlayRow(row, until);
        },
        onReply: canQuickReply
          ? async (text: string) => {
            await replyToOverlayRow(row, text);
            await markOverlayRowRead(row);
          }
          : undefined,
      };
    }), OVERLAY_SOURCE);
  }, [navigate, identity.roleId, identity.userId, markOverlayRowRead, openOverlayRow, replyToOverlayRow, snoozeOverlayRow, reads]);
  republish.current = () => publishOverlayRows(overlayRowsRef.current);

  const loadOverlayPage = useCallback(async (beforeCursor: string | null, append: boolean) => {
    if (!identity.userId || !identity.orgId) return;
    const initialItems = new Set(overlayRowsRef.current.map(row=>row.source_id));
    let data: unknown = null;
    const loadLegacyOverlayFeed = async () => {
      const response = await supabase.rpc('get_notification_overlay_feed_v2', {
        p_before_cursor: beforeCursor,
        p_limit: 50,
      });
      return response;
    };
    let failed = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let response: { data: unknown; error: any };
      try {
        response = await supabase.rpc('get_notification_overlay_feed_v6', {
          p_before_cursor: beforeCursor,
          p_limit: 50,
        });
        if (isMissingRpcError(response.error)) {
          response = await supabase.rpc('get_notification_overlay_feed_v5', {
            p_before_cursor: beforeCursor,
            p_limit: 50,
          });
        }
        if (isMissingRpcError(response.error)) {
          response = await supabase.rpc('get_notification_overlay_feed_v4', {
            p_before_cursor: beforeCursor,
            p_limit: 50,
          });
        }
        if (isMissingRpcError(response.error)) {
          response = await supabase.rpc('get_notification_overlay_feed_v3', {
            p_before_cursor: beforeCursor,
            p_limit: 50,
          });
        }
        if (isMissingRpcError(response.error)) {
          response = await loadLegacyOverlayFeed();
        }
      } catch (error) {
        response = { data: null, error };
      }
      data = response.data;
      if (!response.error) break;
      if (isMissingRpcError(response.error)) {
        failed = true;
        break;
      }
      if (isOverlayFeedTimeoutError(response.error)) {
        failed = true;
        break;
      }
      if (attempt < 2 && isTransientOverlayFeedError(response.error)) {
        await wait(350 * (2 ** attempt));
        continue;
      }
      if (!isAbortRequestError(response.error)) {
        console.warn('Could not refresh notification overlay feed', response.error);
      }
      failed = true;
      break;
    }
    if (viewerRef.current.orgId !== identity.orgId || viewerRef.current.userId !== identity.userId) return;
    if (failed) return; // A timeout is not an empty inbox.
    const rows = Array.isArray(data) ? data as OverlayFeedRow[] : [];
    const calls = rows.filter(row => row.section === 'voip_calls');
    if (calls.length) {
      const result = await supabase.rpc('missed_call_followup', {
        p_org_id: identity.orgId, p_ids: calls.map(row => row.source_id),
      });
      if (viewerRef.current.orgId !== identity.orgId || viewerRef.current.userId !== identity.userId) return;
      for (const call of calls) {
        const detail = result.data?.find((entry:any) => entry.call_log_id === call.source_id);
        if (!detail) continue;
        const contactName = String(detail.contact_name || '').trim();
        const phone = String(detail.phone || call.payload?.source_number || '').trim();
        call.payload = {
          ...(call.payload || {}),
          ...(phone ? { callback_phone: phone } : {}),
          ...(contactName ? { callback_contact_name: contactName } : {}),
        };
        if (contactName) {
          call.title = detail.called_back
            ? `تماس ازدست‌رفته (پیگیری‌شده) · ${contactName}`
            : `تماس ازدست‌رفته · ${contactName}`;
        } else if (detail.called_back) {
          call.title = 'تماس ازدست‌رفته (پیگیری‌شده)';
        }
        if (detail.called_back) {
          call.body = detail.answered_back
            ? 'پس از این تماس ازدست‌رفته، از خط شرکت تماس برقرار و پاسخ داده شد.'
            : 'پس از این تماس ازدست‌رفته، از خط شرکت با این شماره تماس گرفته شد.';
        } else if (contactName && phone) {
          call.body = `${contactName} (${phone}) — هنوز از خط شرکت پیگیری نشده است.`;
        }
      }
    }
    // An older feed response must not erase a note inserted during the fetch.
    const mergedSourceRows = append ? rows : [
      ...overlayRowsRef.current.filter(row => row.section==='notes' && !row.feed_cursor && !initialItems.has(row.source_id)),
      ...rows,
    ];
    const merged = append
      ? Array.from(new Map(
        [...overlayRowsRef.current, ...mergedSourceRows].map((row) => [`${row.section}:${row.source_type}:${row.source_id}`, row]),
      ).values())
      : Array.from(new Map(
        mergedSourceRows.map((row) => [`${row.section}:${row.source_type}:${row.source_id}`, row]),
      ).values());
    overlayRowsRef.current = merged;
    publishOverlayRows(merged);
    const last = rows[rows.length - 1];
    const hasMore = Boolean(last?.has_more);
    const nextCursor = String(last?.feed_cursor || '').trim() || null;
    setUiNotificationOverlayPagination(
      hasMore,
      false,
      hasMore && nextCursor
        ? () => {
          if (overlayLoadMoreInFlightRef.current) return;
          overlayLoadMoreInFlightRef.current = true;
          setOverlayLoadingMore(true);
          void loadOverlayPageRef.current(nextCursor, true).finally(() => {
            overlayLoadMoreInFlightRef.current = false;
            setOverlayLoadingMore(false);
          });
        }
        : null,
    );
  }, [identity.orgId, identity.userId, publishOverlayRows]);
  loadOverlayPageRef.current = loadOverlayPage;

  const refreshOverlay = useCallback(async () => {
    if (overlayRefreshInFlightRef.current) {
      await overlayRefreshInFlightRef.current;
      return;
    }
    const request = loadOverlayPage(null, false);
    overlayRefreshInFlightRef.current = request;
    try {
      await request;
    } finally {
      if (overlayRefreshInFlightRef.current === request) {
        overlayRefreshInFlightRef.current = null;
      }
    }
  }, [loadOverlayPage]);

  useEffect(() => {
    const last = overlayRowsRef.current[overlayRowsRef.current.length - 1];
    if (!last?.has_more || !last.feed_cursor) return;
    setUiNotificationOverlayPagination(true, overlayLoadingMore, () => {
      if (overlayLoadMoreInFlightRef.current) return;
      overlayLoadMoreInFlightRef.current = true;
      setOverlayLoadingMore(true);
      void loadOverlayPageRef.current(String(last.feed_cursor), true).finally(() => {
        overlayLoadMoreInFlightRef.current = false;
        setOverlayLoadingMore(false);
      });
    });
  }, [overlayLoadingMore]);

  const pendingRevisionSectionsRef = useRef<Set<RuntimeSection>>(new Set());
  const scheduleRefresh = useCallback((section?: RuntimeSection) => {
    if (section) pendingRevisionSectionsRef.current.add(section);
    // Leading-edge coalescing: keep the existing timer instead of resetting it
    // per event. Resetting (classic debounce) never fires under a continuous
    // realtime stream, and bumping revisions per event re-renders every
    // consumer (Layout + open pages) on each org event — enough churn to
    // starve router navigation transitions.
    if (refreshTimerRef.current !== null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      const sections = Array.from(pendingRevisionSectionsRef.current);
      pendingRevisionSectionsRef.current.clear();
      if (sections.length > 0) {
        setRevisions((prev) => {
          const next = { ...prev };
          sections.forEach((pendingSection) => {
            next[pendingSection] = prev[pendingSection] + 1;
          });
          return next;
        });
      }
      void Promise.all([refreshSummary(), refreshOverlay()]);
    }, 250);
  }, [refreshOverlay, refreshSummary]);

  useEffect(() => listenForNativeActions(identity.orgId,identity.userId,async event => {
    if (event.action==='open') {
      if (event.route && /^\/(?![\/\\])/.test(event.route)) navigate(event.route);
      return;
    }
    // Resolve the message under the active user's RLS and tenant context.
    const {data:item,error}=await supabase.from('notification_inbox_items')
      .select('section,source_type,source_id,category,conversation_key,payload,created_at,module_id,record_id,title,body')
      .eq('org_id',identity.orgId).eq('id',event.itemId).single();
    if (error || !item || !shouldAlert(item,identity.userId)
        || (event.action !== 'read' && !notificationActions(item).split(',').includes(event.action))) throw new Error('اعلان نامعتبر است.');
    const row:OverlayFeedRow={...item,payload:{...item.payload,category:item.category}};
    if (viewerRef.current.orgId!==identity.orgId || viewerRef.current.userId!==identity.userId) return;
    if (event.action==='reply') {
      if (!event.text?.trim()) throw new Error('متن پاسخ خالی است.');
      await replyToOverlayRow(row,event.text);
    } else if (event.action==='like' && row.section==='notes') {
      const result=await supabase.rpc('kalam_toggle_note_like',{p_note_id:row.source_id,p_liked:true});
      if (result.error) throw result.error;
    }
    await markOverlayRowRead(row);
    scheduleRefresh();
  }),[identity.orgId,identity.userId,markOverlayRowRead,navigate,replyToOverlayRow,scheduleRefresh]);

  useEffect(() => {
    if (!identity.userId || !identity.orgId) return;
    void Promise.all([refreshSummary(), refreshOverlay()]);
  }, [identity.orgId, identity.userId, refreshOverlay, refreshSummary]);

  const reloadPermissions = useCallback(async () => {
    if (!identity.userId || !identity.orgId) return;
    try {
      let nextPerms: PermissionMap | null = null;
      if (identity.roleId) {
        const { data, error } = await supabase
          .from('org_roles')
          .select('permissions')
          .eq('org_id', identity.orgId)
          .eq('id', identity.roleId)
          .maybeSingle();
        if (!error && data) {
          nextPerms = ((data as any).permissions || null) as PermissionMap | null;
        }
      }
      if (nextPerms === null) {
        const snapshot = await fetchSessionBootstrap(supabase, { force: true });
        nextPerms = (snapshot.permissions || null) as PermissionMap | null;
      }
      if (viewerRef.current.orgId !== identity.orgId || viewerRef.current.userId !== identity.userId) return;
      permissionsRef.current = nextPerms;
      setPermissionsState(nextPerms);
      publishOverlayRows(overlayRowsRef.current);
      void refreshSummary();
    } catch {
      // Keep current permissions if refresh fails transiently.
    }
  }, [identity.orgId, identity.roleId, identity.userId, publishOverlayRows, refreshSummary]);

  useEffect(() => {
    if (!identity.userId || !isNativeCapacitorApp()) return undefined;
    void syncNativeFcmTokenToServer();
    return registerNativeNotificationTapListener((route) => {
      if (route) navigate(route);
    });
  }, [identity.orgId, identity.userId, navigate]);

  useEffect(() => {
    if (typeof window === 'undefined' || !identity.userId || !identity.orgId) return undefined;
    const handlePermissionsUpdated = () => {
      void reloadPermissions();
    };
    window.addEventListener('erp:role-permissions-updated', handlePermissionsUpdated);
    return () => window.removeEventListener('erp:role-permissions-updated', handlePermissionsUpdated);
  }, [identity.orgId, identity.userId, reloadPermissions]);

  useEffect(() => {
    if (!identity.userId || !identity.orgId || realtimeAllowed !== true) return undefined;
    const tables = [
      'notes',
      'counterparty_bot_groups',
      'counterparty_bot_messages',
      'counterparty_bot_direct_threads',
      'counterparty_bot_direct_messages',
      'outbound_messages',
      'voip_call_logs',
      'tasks',
      'notification_inbox_items',
      'notification_read_states',
      'communication_read_cursors',
      'instagram_conversations',
      'ai_messages',
      'ai_threads',
      'user_organization_memberships',
      'org_roles',
    ];
    let disposed = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const native = isNativeCapacitorApp();
    const pendingNative = new Set<number>();
    const deliverInbox = async (item: Record<string, any>) => {
      if (disposed || reads.has(item) || !item.id || item.org_id !== identity.orgId || item.action === 'delete') return;
      const targetUsers: string[] = Array.isArray(item.target_user_ids) ? item.target_user_ids.map(String) : [];
      const targetRoles: string[] = Array.isArray(item.target_role_ids) ? item.target_role_ids.map(String) : [];
      const isTargeted = item.is_org_wide === true
        || targetUsers.includes(identity.userId)
        || (Boolean(identity.roleId) && targetRoles.includes(identity.roleId));
      if (isTargeted && shouldAlert(item,identity.userId) && String(item.source_type || '') !== 'note_like') {
        const sec = String(item.section || '').trim().toLowerCase();
        const cat = String(item.category || '').trim().toLowerCase();
        const p = (item.payload && typeof item.payload === 'object') ? item.payload : {};
        const convKey = String(item.conversation_key || p.conversation_key || '').trim();
        let policyChannel: MessagingChannelKey | null = null;
        let nativeChannel: NativeNotificationChannelKey = 'system';
        let route = '/messages';
        if (sec === 'notes') {
          if (cat === 'agent' || convKey.startsWith('agent:')) {
            nativeChannel = 'agents';
            route = convKey.startsWith('agent:')
              ? `/ai?inbox=1&agent=${encodeURIComponent(convKey.slice('agent:'.length))}`
              : '/ai?inbox=1';
          } else if (p.chat_group_id) {
            policyChannel = 'internal_groups';
            nativeChannel = 'messages';
            route = convKey ? `/messages?tab=notes&conversation=${encodeURIComponent(convKey)}` : '/messages?tab=notes';
          } else {
            nativeChannel = cat === 'system' ? 'system' : 'messages';
            route = convKey ? `/messages?tab=notes&conversation=${encodeURIComponent(convKey)}` : '/messages?tab=notes';
          }
        } else if (sec === 'sms' || sec === 'sms_messages') {
          policyChannel = 'sms';
          nativeChannel = 'messages';
          route = '/messages?tab=sms_messages';
        } else if (sec === 'voip_calls') {
          policyChannel = 'voip';
          nativeChannel = 'calls';
          route = '/contact-center';
        } else if (sec === 'instagram_messages') {
          policyChannel = 'instagram';
          nativeChannel = 'messages';
          route = '/instagram';
        } else if (sec === 'bot_group_messages' || sec === 'bot_direct_messages' || sec === 'bot_messages') {
          policyChannel = sec === 'bot_direct_messages' ? 'bot_direct' : 'bot_group';
          nativeChannel = 'messages';
          route = p.direct_thread_id
            ? `/messages?tab=bot_direct_messages&botDirectThread=${encodeURIComponent(String(p.direct_thread_id))}`
            : (p.bot_group_id ? `/messages?tab=bot_messages&botGroup=${encodeURIComponent(String(p.bot_group_id))}` : '/messages?tab=bot_messages');
        } else if (sec === 'tasks') {
          nativeChannel = 'tasks';
          route = (item.record_id || item.source_id) ? `/tasks/${String(item.record_id || item.source_id)}` : '/tasks';
        } else if (sec === 'responsibilities') {
          nativeChannel = 'tasks';
          route = (item.module_id && item.record_id) ? `/${String(item.module_id)}/${String(item.record_id)}` : '/messages';
        }
        const allowedAppNotify = !policyChannel || canAccessChannelMessage(permissionsRef.current, policyChannel, {
          direction: String(p.direction || 'inbound'),
          forAppNotify: true,
          moduleId: item.module_id || p.module_id || null,
          recordId: item.record_id || p.record_id || null,
          tags: Array.isArray(p.tags) ? p.tags : null,
          extra: p,
          viewer: { userId: identity.userId, roleId: identity.roleId },
        });
        if (allowedAppNotify) {
          const groupKey = notificationThread(item,identity.orgId,identity.userId);
          let sourceNote;
          if (sec==='notes' && item.source_type==='note') {
            const {data:note}=await supabase.from('notes').select('author_id,author_name,content,metadata,module_id,record_id').eq('org_id',identity.orgId).eq('id',item.source_id).maybeSingle();
            sourceNote = note;
            if (!note || disposed || !shouldAlert({...item,author_id:note.author_id},identity.userId)) return;
          }
          if (sec==='voip_calls' && cat!=='missed') return;
          if (disposed) return;
          const plugin = nativeAlerts();
          if (plugin?.showInboxItem) {
            try {
              const details = await loadInboxDetails(supabase, item, route, sourceNote);
              if (disposed || reads.has(item)) return;
              await plugin.showInboxItem({
                org: identity.orgId, viewer: identity.userId, itemId: item.id,
                channel: nativeChannel === 'calls' ? 'taze_missed' : 'taze_' + nativeChannel,
                ...details, route, tag: groupKey,
              });
              return;
            } catch { /* Older Android shells may expose a proxy without this method. */ }
          }
          if (hasCachedNativeFcmToken()) return;
          await scheduleNativeOverlayNotification({
            groupKey,
            channelKey: nativeChannel,
            title: String(item.title || 'اعلان جدید در تازه سیستم'),
            body: String(item.body || ''),
            route,
          });
        }
      }
    };
    const recovery = native && nativeAlerts()?.showInboxItem
      ? startInboxRecovery(supabase, identity.orgId, identity.userId, deliverInbox)
      : null;
    const subscribeTimer = window.setTimeout(() => {
      if (disposed) return;
      channel = supabase.channel(`notification-runtime-${identity.orgId}-${identity.userId}`);
      tables.forEach((table) => {
        channel = channel!.on(
          'postgres_changes',
          { event: '*', schema: 'public', table, filter: `org_id=eq.${identity.orgId}` },
          (payload: any) => {
            const row = payload?.new || payload?.old || {};
            if (table === 'org_roles') {
              if (!identity.roleId || String(row?.id || '').trim() === identity.roleId) {
                void reloadPermissions();
              }
              return;
            }
            if (
              (table === 'notification_read_states' || table === 'communication_read_cursors')
              && String(row?.user_id || '').trim() !== identity.userId
              && !(table==='communication_read_cursors'&&row.channel==='instagram'&&row.is_shared===true)
            ) return;
            if (disposed) return;
            if (row.user_id === identity.userId && (table === 'notification_read_states' || table === 'communication_read_cursors')) {
              if (table === 'notification_read_states') reads.entry(row);
              else reads.cursor(row);
              republish.current();
            }
            if (table === 'notification_inbox_items' && row.org_id === identity.orgId && payload.eventType !== 'DELETE') {
              inboxMessageBus.emit(row);
            }
            // Hand the inserted row to any open conversation view so the new
            // message renders instantly without waiting for an RPC refetch.
            if (payload?.eventType === 'INSERT' && payload?.new) {
              if (table === 'notes') {
                noteInsertBus.emit(payload.new);
                const overlayRow = buildRealtimeInternalOverlayRow(payload.new, identity);
                if (overlayRow?.source_id) {
                  overlayRowsRef.current = Array.from(new Map(
                    [overlayRow, ...overlayRowsRef.current].map((item) => [`${item.section}:${item.source_type}:${item.source_id}`, item]),
                  ).values());
                  publishOverlayRows(overlayRowsRef.current);
                }
              }
              else if (table === 'counterparty_bot_messages' || table === 'counterparty_bot_direct_messages') botMessageInsertBus.emit(payload.new);
              else if (table === 'outbound_messages' && String(payload.new?.channel_type || '').trim() === 'sms') smsMessageInsertBus.emit(payload.new);
              else if (table === 'voip_call_logs') voipCallInsertBus.emit(payload.new);
              else if (table === 'notification_inbox_items' && native) {
                // Give rich FCM actions a head start, but never infer delivery from registration.
                const timer = window.setTimeout(() => {
                  pendingNative.delete(timer);
                  void deliverInbox(payload.new).catch(() => undefined);
                }, document.visibilityState === 'visible' && hasCachedNativeFcmToken() ? 2500 : 0);
                pendingNative.add(timer);
              }
            }
            if(table==='ai_messages'){
              if(isCompletedAiResponse(payload?.new)){
                aiMessageUpdateBus.emit(payload.new);scheduleRefresh();
              }else if(payload?.eventType==='DELETE'||isCompletedAiResponse(payload?.old))scheduleRefresh();
              return;
            }
            if(table==='ai_threads'||(table==='user_organization_memberships'&&String(row.user_id||'')===identity.userId)){scheduleRefresh();return;}
            if(table==='communication_read_cursors'&&row.channel==='ai'){scheduleRefresh();return;}
            const section = mapRealtimeSection(table, row);
            if (section) scheduleRefresh(section);
          },
        );
      });
      channel.subscribe((status) => {
        realtimeConnectedRef.current = status === 'SUBSCRIBED';
        recovery?.connection(status === 'SUBSCRIBED');
      });
    }, 0);

    return () => {
      disposed = true;
      pendingNative.forEach(timer => window.clearTimeout(timer));
      recovery?.stop();
      window.clearTimeout(subscribeTimer);
      realtimeConnectedRef.current = false;
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [identity.orgId, identity.roleId, identity.userId, reloadPermissions, scheduleRefresh, realtimeAllowed, reads, publishOverlayRows]);

  useEffect(() => {
    if (!identity.userId) return undefined;
    const interval = window.setInterval(() => {
      if (!realtimeConnectedRef.current && document.visibilityState === 'visible') {
        void Promise.all([refreshSummary(), refreshOverlay()]);
      }
    }, 90_000);
    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        void Promise.all([refreshSummary(), refreshOverlay()]);
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [identity.userId, refreshOverlay, refreshSummary]);

  useEffect(() => {
    const handleAiOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ context?: AssistantContext }>).detail || {};
      navigate('/ai', {
        state: detail.context ? { assistantContext: detail.context } : undefined,
      });
    };
    window.addEventListener(AI_OPEN_EVENT, handleAiOpen as EventListener);
    return () => window.removeEventListener(AI_OPEN_EVENT, handleAiOpen as EventListener);
  }, [navigate]);

  useEffect(() => {
    const instagramUnread = Number(summary.instagram_messages || 0);
    const instagramAllowed = canAccessChannelMessage(permissionsState, 'instagram', {
      direction: 'inbound',
      forNotify: true,
      viewer: { userId: identity.userId, roleId: identity.roleId },
    });
    if (!identity.orgId || !identity.userId || instagramUnread <= 0 || !instagramAllowed) {
      setUiNotificationOverlayItems([], 'instagram-notifications');
      setVisibleOverlayCounts((prev) => (prev.instagram_messages === 0 ? prev : { ...prev, instagram_messages: 0 }));
      return undefined;
    }
    let alive = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('instagram_search_conversations', {
          p_query: '',
          p_account: null,
          p_tags: null,
          p_offset: 0,
          p_limit: 30,
        });
        if (!alive || error || !Array.isArray(data)) {
          if (alive) setUiNotificationOverlayItems([], 'instagram-notifications');
          return;
        }
        const unreadRows = data.filter((row: any) => {
          if (!(Number(row?.unread_count || 0) > 0 && row?.id)) return false;
          const contact = row?.contacts || {};
          return canAccessChannelMessage(permissionsState, 'instagram', {
            direction: 'inbound',
            forNotify: true,
            tags: Array.isArray(row?.tags) ? row.tags : null,
            extra: {
              conversation_tags: Array.isArray(row?.tags) ? row.tags : null,
              username: contact?.username || null,
            },
            viewer: { userId: identity.userId, roleId: identity.roleId },
          });
        });
        const totalPermittedInstagram = unreadRows.reduce((sum: number, row: any) => sum + Math.max(1, Number(row?.unread_count || 1)), 0);
        setVisibleOverlayCounts((prev) => (
          prev.instagram_messages === totalPermittedInstagram
            ? prev
            : { ...prev, instagram_messages: totalPermittedInstagram }
        ));
        setUiNotificationOverlayItems(
          unreadRows.map((row: any) => {
            const contact = row?.contacts || {};
            const displayName = String(contact?.display_name || '').trim()
              || (contact?.username ? `@${String(contact.username).replace(/^@+/, '')}` : '')
              || 'دایرکت اینستاگرام';
            const usernameSubtitle = contact?.display_name && contact?.username
              ? `@${String(contact.username).replace(/^@+/, '')}`
              : undefined;
            const lastMessageAt = String(row?.last_message_at || '').trim() || new Date().toISOString();
            const count = Math.max(1, Number(row?.unread_count || 1));
            return {
              id: `instagram:${row.id}`,
              groupKey: `instagram:${row.id}`,
              groupedCount: count,
              latestSourceId: `instagram:${row.id}:${lastMessageAt}:${count}`,
              kind: 'instagram' as const,
              channel: 'instagram' as const,
              kindLabel: 'اینستاگرام',
              title: displayName,
              subtitle: usernameSubtitle,
              body: String(row?.last_message_preview || '').trim() || 'پیام جدید دایرکت اینستاگرام',
              avatarUrl: String(contact?.profile_photo_url || '').trim() || null,
              avatarName: displayName,
              createdAt: lastMessageAt,
              onOpen: () => {
                navigate('/instagram');
                void markCommunicationRead('instagram', 'instagram:' + row.id, [{ id: row.id, created_at: lastMessageAt }]);
              },
              onDismiss: async () => {
                await markCommunicationRead('instagram', `instagram:${row.id}`, [
                  { id: row.id, created_at: lastMessageAt },
                ]);
              },
            };
          }),
          'instagram-notifications',
        );
      } catch {
        if (alive) setUiNotificationOverlayItems([], 'instagram-notifications');
      }
    })();
    return () => {
      alive = false;
    };
  }, [identity.orgId, identity.roleId, identity.userId, markCommunicationRead, navigate, permissionsState, revisions.instagram_messages, summary.instagram_messages]);

  useEffect(() => () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    setUiNotificationOverlayItems([], OVERLAY_SOURCE);
    setUiNotificationOverlayItems([], 'instagram-notifications');
    setUiNotificationOverlayPagination(false, false, null);
  }, []);

  const filteredSummary = useMemo(
    () => filterNotificationUnreadSummaryByPermissions(summary, permissionsState, {
      forNotify: false,
      visibleCountsBySection: visibleOverlayCounts,
    }),
    [permissionsState, summary, visibleOverlayCounts],
  );
  const notifySummary = useMemo(
    () => filterNotificationUnreadSummaryByPermissions(summary, permissionsState, {
      forNotify: true,
      visibleCountsBySection: visibleOverlayCounts,
    }),
    [permissionsState, summary, visibleOverlayCounts],
  );

  const communicationUnread = Math.max(
    0,
    sumNotificationUnread(filteredSummary, COMMUNICATION_SECTIONS)
      - (filteredSummary.notes > 0 ? Math.min(filteredSummary.notes, ai.communicationAgentNoteTotal) : 0),
  );
  const notifyCommunicationUnread = Math.max(
    0,
    sumNotificationUnread(notifySummary, COMMUNICATION_SECTIONS)
      - (notifySummary.notes > 0 ? Math.min(notifySummary.notes, ai.communicationAgentNoteTotal) : 0),
  );
  const alertsUnread = Math.max(0, sumNotificationUnread(filteredSummary, ALERT_SECTIONS) - ai.alertAgentNoteTotal);

  useEffect(() => {
    setUiNotificationOverlayUnreadSummary({
      ready,
      summary: { ...filteredSummary, ai_messages: ai.total },
      communicationUnread,
      notifyCommunicationUnread,
      alertsUnread,
    });
  }, [alertsUnread, communicationUnread, filteredSummary, notifyCommunicationUnread, ready, ai.total]);

  const value = useMemo<NotificationRuntimeValue>(() => ({
    ai,markAiRead,
    ready,
    summary: filteredSummary,
    communicationUnread,
    alertsUnread,
    revisions,
    refreshSummary,
    refreshOverlay,
    markEntriesRead,
    markCommunicationRead,
  }), [ai, alertsUnread, communicationUnread, filteredSummary, markAiRead, markCommunicationRead, markEntriesRead, ready, refreshOverlay, refreshSummary, revisions]);

  return (
    <NotificationRuntimeContext.Provider value={value}>
      <EmailNotificationRuntime
        orgId={identity.orgId}
        userId={identity.userId}
        roleId={identity.roleId}
        permissions={permissionsState}
      />
      <ApprovalNotificationRuntime orgId={identity.orgId} enabled={Boolean(identity.userId && identity.orgId)} />
      {children}
    </NotificationRuntimeContext.Provider>
  );
};

export const useNotificationRuntime = () => {
  const value = useContext(NotificationRuntimeContext);
  if (!value) throw new Error('useNotificationRuntime must be used inside NotificationRuntimeProvider');
  return value;
};

export const useOptionalNotificationRuntime = () => {
  return useContext(NotificationRuntimeContext) || NOOP_NOTIFICATION_RUNTIME;
};
