import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../../supabaseClient';
import { MODULES } from '../../../moduleRegistry';
import { fetchSessionBootstrap } from '../../../utils/sessionCache';
import { normalizeViewConditionGroup, resolveCommunicationsPermissions, resolveVoipAccessPermissions, type PermissionMap, type ViewConditionGroup } from '../../../utils/permissions';
import { canAccessChannelMessage } from '../../../utils/channelPermissions';
import { canAccessCounterpartyBotGroup } from '../../../utils/botGroupAccess';
import { isMissingTableLikeError } from '../../../utils/notificationAssigneeHelpers';
import { isMissingRpcError } from '../../../utils/notificationConversationRpc';
import {
  buildSmsThreads,
  buildVoipThreads,
  type NotificationReadChecker,
} from '../../../utils/notificationViewModels';
import { buildRecordReferenceKey, fetchRecordReferenceLabels } from '../../../utils/recordReference';
import { safeJalaliFormat, toPersianNumber } from '../../../utils/persianNumberFormatter';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { BOT_CHANNEL_LABELS_FA, BOT_DIRECT_CHANNEL_LABELS_FA, isBotChannel, isBotDirectChannel, type BotDirectChannel, type BotChannel, type BotTargetModuleId } from '../../../utils/botPlatform';
import { collectBotMessageMediaFileRefs, extractBotMessageAttachments } from '../../../utils/messageAttachments';
import { getMessageListPreview } from '../../../utils/messagePreview';
import { getActiveChannelSettings } from '../../../utils/channelSettings';
import { isAbortLikeError } from '../../../utils/requestErrors';
import { createWorkflowEvaluationContext, evaluateWorkflowConditions } from '../../../utils/workflowRuntime';

type ChannelKind = 'internal' | 'bot_group' | 'bot_direct' | 'sms' | 'call';
type AttachmentKind = 'image' | 'file' | 'video' | 'audio' | 'voice';
type ConversationAction =
  | 'search'
  | 'attach'
  | 'mention'
  | 'reply'
  | 'forward'
  | 'ready_text'
  | 'activity'
  | 'bind'
  | 'record'
  | 'receipt'
  | 'recording'
  | 'report'
  | 'call';

export type MessagingOmniConversation = {
  key: string;
  channel: ChannelKind;
  title: string;
  subtitle: string;
  preview: string;
  time: string;
  lastActivityAt?: string | null;
  unread: number;
  tone: string;
  avatarText: string;
  status: string;
  actions: ConversationAction[];
  platform?: BotDirectChannel;
  relatedModuleId?: string;
  relatedRecordId?: string;
  relatedRecordTitle?: string;
  relatedScope?: 'record' | 'module' | 'page';
  relatedLabelPrefix?: string;
  phone?: string;
  phoneNumberId?: string | null;
  phoneMatchStatus?: string | null;
};

export type MessagingOmniTimelineEvent = {
  id: string;
  conversationKey: string;
  sourceRow?: any;
  kind: 'message' | 'sms' | 'call';
  direction: 'inbound' | 'outbound' | 'system';
  author: string;
  text: string;
  time: string;
  status?: string;
  attachments?: Array<{ name: string; kind: AttachmentKind; url?: string | null; mimeType?: string | null }>;
  avatarUrl?: string | null;
  botSenderChannel?: BotDirectChannel | null;
  botSenderChatId?: string | null;
  botSenderDisplayName?: string | null;
  botSenderUsername?: string | null;
  botSenderPhoneNumber?: string | null;
  botSenderBound?: boolean;
  liked?: boolean;
  seenAt?: string;
  replyTo?: string | null;
  replyPreviewAuthor?: string | null;
  replyPreviewText?: string | null;
  replyPreviewAttachments?: Array<{ name: string; kind: AttachmentKind; url?: string | null; mimeType?: string | null }>;
  relatedRecordLabel?: string;
  callDirection?: 'incoming' | 'outgoing';
  caller?: string;
  responder?: string;
  callType?: string;
};

type LiveProfile = {
  avatarUrl?: string | null;
  id: string | null;
  orgId: string | null;
  roleId: string | null;
  voipExtension: string | null;
  voipOperatorCode?: string | null;
  canViewAllCalls: boolean;
  voipRecordScope: 'all' | 'own' | 'team' | 'subtree';
  voipViewConditions: ViewConditionGroup;
  canViewAllSms: boolean;
  canAccessAllBotGroups: boolean;
  canRemoveBotDirect?: boolean;
  canBlockBotDirect?: boolean;
  permissions?: PermissionMap | null;
};

type VoipOperatorIdentity = {
  name: string;
  avatarUrl: string | null;
};

type BotGroupRow = {
  id: string;
  customer_id?: string | null;
  supplier_id?: string | null;
  employee_id?: string | null;
  channel_type?: string | null;
  status?: string | null;
  group_title?: string | null;
  bot_chat_id?: string | null;
  updated_at?: string | null;
  last_inbound_at?: string | null;
  last_outbound_at?: string | null;
  created_by?: string | null;
  metadata?: Record<string, any> | null;
};

type BotMessageRow = {
  id: string;
  bot_group_id?: string | null;
  direct_thread_id?: string | null;
  direction?: string | null;
  message_type?: string | null;
  content_text?: string | null;
  file_url?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  payload?: Record<string, any> | null;
  created_at?: string | null;
  channel_type?: string | null;
};

type BotDirectThreadRow = {
  id: string;
  channel_type?: string | null;
  chat_id?: string | null;
  target_module_id?: string | null;
  target_record_id?: string | null;
  customer_id?: string | null;
  supplier_id?: string | null;
  employee_id?: string | null;
  profile_id?: string | null;
  created_by?: string | null;
  display_name?: string | null;
  username?: string | null;
  phone_number?: string | null;
  last_seen_at?: string | null;
  last_inbound_at?: string | null;
  last_outbound_at?: string | null;
  last_message_at?: string | null;
  last_message_preview?: string | null;
  metadata?: Record<string, any> | null;
};

type BotIdentityBindingRow = {
  channel_type?: BotChannel | string | null;
  chat_id?: string | null;
  target_module_id?: BotTargetModuleId | string | null;
  target_record_id?: string | null;
  display_name?: string | null;
  username?: string | null;
  phone_number?: string | null;
};

const RUBIKA_MEDIA_AUTO_HYDRATION_BATCH_SIZE = 5;
const RUBIKA_MEDIA_HYDRATION_BACKOFF_MS = 5 * 60 * 1000;
const RUBIKA_MEDIA_HYDRATION_MAX_FAILURES = 2;
const MESSAGING_OMNI_CACHE_TTL_MS = 3 * 60 * 1000;
const MESSAGING_OMNI_CACHE_MAX_ENTRIES = 8;

type MessagingOmniCacheSnapshot = {
  fetchedAt: number;
  profile: LiveProfile;
  smsMessages: any[];
  voipCalls: any[];
  botGroups: BotGroupRow[];
  botGroupMessages: BotMessageRow[];
  botDirectThreads: BotDirectThreadRow[];
  botDirectMessages: BotMessageRow[];
  botSenderBindings: BotIdentityBindingRow[];
  recordTitleMap: Record<string, string>;
  readStateKeys: string[];
};

const messagingOmniCache = new Map<string, MessagingOmniCacheSnapshot>();

const buildMessagingOmniCacheKey = (profile: LiveProfile) => [
  String(profile.orgId || '').trim() || 'no-org',
  String(profile.id || '').trim() || 'no-user',
  String(profile.roleId || '').trim() || 'no-role',
  profile.canViewAllCalls ? 'calls-all' : `calls-${String(profile.voipExtension || '').trim() || 'own'}`,
  JSON.stringify(profile.voipViewConditions || {}),
  profile.canViewAllSms ? 'sms-all' : 'sms-own',
].join(':');

const readMessagingOmniCache = (key: string) => {
  const snapshot = messagingOmniCache.get(key);
  if (!snapshot) return null;
  if (Date.now() - snapshot.fetchedAt > MESSAGING_OMNI_CACHE_TTL_MS) {
    messagingOmniCache.delete(key);
    return null;
  }
  return snapshot;
};

const writeMessagingOmniCache = (key: string, snapshot: MessagingOmniCacheSnapshot) => {
  messagingOmniCache.set(key, snapshot);
  if (messagingOmniCache.size <= MESSAGING_OMNI_CACHE_MAX_ENTRIES) return;
  const oldest = Array.from(messagingOmniCache.entries())
    .sort((left, right) => left[1].fetchedAt - right[1].fetchedAt)[0]?.[0];
  if (oldest) messagingOmniCache.delete(oldest);
};

const buildReadStateKey = (section: string, sourceType: string, sourceId: string) =>
  `${String(section || '').trim()}:${String(sourceType || '').trim()}:${String(sourceId || '').trim()}`;

const normalizeReadStateSection = (section: string) => {
  const normalized = String(section || '').trim();
  return normalized;
};

const formatTime = (value: any) => safeJalaliFormat(value, 'MM/DD HH:mm') || '';

const getModuleLabel = (moduleId?: string | null) => {
  const normalized = String(moduleId || '').trim();
  return normalized ? MODULES[normalized]?.titles?.fa || normalized : '';
};

const getModuleFieldOptionLabel = (moduleId: string, fieldKey: string, value: any) => {
  const rawValue = String(value ?? '').trim();
  if (!rawValue) return '';
  const field = (MODULES[moduleId]?.fields || []).find((item: any) => String(item?.key || '') === fieldKey);
  const option = (field?.options || []).find((item: any) => String(item?.value ?? '').trim() === rawValue);
  return String(option?.label || '').trim();
};

const RAW_STATUS_LABELS_FA: Record<string, string> = {
  unknown_delivery: 'وضعیت تحویل نامشخص',
  unknown: 'نامشخص',
  manual: 'ثبت دستی',
  pending: 'در انتظار ارسال',
  queued: 'در صف ارسال',
  sending: 'در حال ارسال',
  sent: 'ارسال شده',
  delivered: 'تحویل شده',
  failed: 'ناموفق',
  error: 'خطا',
  inbound: 'ورودی',
  incoming: 'ورودی',
  outgoing: 'خروجی',
  missed: 'بی‌پاسخ',
  answered: 'پاسخ داده شده',
  completed: 'تکمیل شده',
};

const resolveRawLabelFa = (value: any) => {
  const normalized = String(value || '').trim();
  if (!normalized) return '';
  return RAW_STATUS_LABELS_FA[normalized] || normalized;
};

const resolveSmsStatusLabel = (value: any) =>
  getModuleFieldOptionLabel('sms_delivery_reports', 'status', value) || resolveRawLabelFa(value);

const resolveVoipStatusLabel = (value: any) =>
  getModuleFieldOptionLabel('voip_call_reports', 'status', value) || resolveRawLabelFa(value);

const getRecordLabel = (
  recordTitleMap: Record<string, string>,
  moduleId?: string | null,
  recordId?: string | null,
  fallback?: string | null,
) => {
  const key = buildRecordReferenceKey(moduleId, recordId);
  return (key ? recordTitleMap[key] : '') || String(fallback || '').trim();
};

const getPhoneMatchLabel = (value: any) => {
  const normalized = String(value || '').trim();
  if (!normalized) return '';
  if (['matched', 'bound', 'linked', 'connected', 'verified'].includes(normalized)) return 'مخاطب متصل';
  if (['ambiguous', 'multiple'].includes(normalized)) return 'چند مخاطب پیشنهادی';
  if (['unmatched', 'not_found', 'unknown'].includes(normalized)) return 'نیازمند اتصال مخاطب';
  if (normalized === 'manual') return 'تطبیق دستی';
  return resolveRawLabelFa(normalized);
};

const collectRecordReferences = (rows: any[]) => {
  const references: Array<{ module_id: string; record_id: string }> = [];
  (rows || []).forEach((row) => {
    [
      [row?.module_id, row?.record_id],
      [row?.related_module_id, row?.related_record_id],
    ].forEach(([moduleId, recordId]) => {
      const normalizedModuleId = String(moduleId || '').trim();
      const normalizedRecordId = String(recordId || '').trim();
      if (normalizedModuleId && normalizedRecordId) {
        references.push({ module_id: normalizedModuleId, record_id: normalizedRecordId });
      }
    });
  });
  return references;
};

const resolveBotTarget = (row: any) => {
  const directModuleId = String(row?.target_module_id || '').trim();
  const directRecordId = String(row?.target_record_id || '').trim();
  if (directModuleId && directRecordId) return { moduleId: directModuleId, recordId: directRecordId };
  const customerId = String(row?.customer_id || '').trim();
  if (customerId) return { moduleId: 'customers', recordId: customerId };
  const supplierId = String(row?.supplier_id || '').trim();
  if (supplierId) return { moduleId: 'suppliers', recordId: supplierId };
  const employeeId = String(row?.employee_id || '').trim();
  if (employeeId) return { moduleId: 'employees', recordId: employeeId };
  return { moduleId: '', recordId: '' };
};

const collectBotRecordReferences = (rows: any[]) =>
  (rows || []).map(resolveBotTarget)
    .filter((item) => item.moduleId && item.recordId)
    .map((item) => ({ module_id: item.moduleId, record_id: item.recordId }));

const resolveBotSenderTarget = (row: any) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const moduleId = String(
    payload?.sender_target_module_id
    || payload?.target_module_id
    || row?.target_module_id
    || ''
  ).trim();
  const recordId = String(
    payload?.sender_target_record_id
    || payload?.target_record_id
    || row?.target_record_id
    || ''
  ).trim();
  if (moduleId && recordId) return { moduleId, recordId };
  const customerId = String(row?.customer_id || payload?.customer_id || '').trim();
  if (customerId) return { moduleId: 'customers', recordId: customerId };
  const supplierId = String(row?.supplier_id || payload?.supplier_id || '').trim();
  if (supplierId) return { moduleId: 'suppliers', recordId: supplierId };
  const employeeId = String(row?.employee_id || payload?.employee_id || '').trim();
  if (employeeId) return { moduleId: 'employees', recordId: employeeId };
  return { moduleId: '', recordId: '' };
};

const resolveBotSenderChatId = (row: any) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const update = payload?.update && typeof payload.update === 'object' ? payload.update : {};
  const newMessage = (payload?.new_message && typeof payload.new_message === 'object' ? payload.new_message : null)
    || (update?.new_message && typeof update.new_message === 'object' ? update.new_message : {});
  const inlineMessage = payload?.inline_message && typeof payload.inline_message === 'object' ? payload.inline_message : {};
  const sender = payload?.sender && typeof payload.sender === 'object' ? payload.sender : {};
  const from = payload?.from && typeof payload.from === 'object' ? payload.from : {};
  const user = payload?.user && typeof payload.user === 'object' ? payload.user : {};
  const hasGroupConversation = Boolean(String(row?.bot_group_id || '').trim());
  const hasDirectConversation = Boolean(String(row?.direct_thread_id || '').trim());
  const explicitSenderId = String(
    payload?.sender_id
    || payload?.sender_chat_id
    || payload?.sender_object_guid
    || payload?.sender_guid
    || payload?.user_id
    || payload?.userId
    || payload?.from_id
    || payload?.author_id
    || newMessage?.sender_id
    || newMessage?.senderId
    || newMessage?.sender_chat_id
    || inlineMessage?.sender_id
    || inlineMessage?.senderId
    || inlineMessage?.sender_chat_id
    || sender?.id
    || sender?.chat_id
    || sender?.user_id
    || sender?.object_guid
    || from?.id
    || from?.chat_id
    || from?.user_id
    || from?.object_guid
    || user?.id
    || user?.chat_id
    || user?.user_id
    || ''
  ).trim();
  if (explicitSenderId) return explicitSenderId;
  if (hasGroupConversation) return '';
  if (hasDirectConversation) {
    return String(newMessage?.object_guid || inlineMessage?.chat_id || payload?.object_guid || row?.chat_id || '').trim();
  }
  return '';
};

const collectBotSenderRecordReferences = (rows: any[]) =>
  (rows || []).map(resolveBotSenderTarget)
    .filter((item) => item.moduleId && item.recordId)
    .map((item) => ({ module_id: item.moduleId, record_id: item.recordId }));

const resolveBotSenderLabel = (
  row: any,
  recordTitleMap: Record<string, string>,
  fallback: string,
  binding?: BotIdentityBindingRow | null,
) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  if (binding?.target_module_id && binding?.target_record_id) {
    const bindingTitle = getRecordLabel(recordTitleMap, String(binding.target_module_id), String(binding.target_record_id), binding.display_name);
    if (bindingTitle) return bindingTitle;
  }
  const senderTarget = resolveBotSenderTarget(row);
  const senderTitle = getRecordLabel(recordTitleMap, senderTarget.moduleId, senderTarget.recordId);
  if (senderTitle) return senderTitle;
  const username = String(payload?.username || payload?.sender_username || '').trim();
  const displayName = String(payload?.sender_display_name || payload?.display_name || '').trim();
  const phoneNumber = String(payload?.phone_number || payload?.sender_phone_number || '').trim();
  const senderId = resolveBotSenderChatId(row);
  return displayName || (username ? `@${username.replace(/^@+/, '')}` : '') || phoneNumber || senderId || fallback;
};

const resolveBotSenderUsername = (row: any) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const update = payload?.update && typeof payload.update === 'object' ? payload.update : {};
  const newMessage = (payload?.new_message && typeof payload.new_message === 'object' ? payload.new_message : null)
    || (update?.new_message && typeof update.new_message === 'object' ? update.new_message : {});
  const inlineMessage = payload?.inline_message && typeof payload.inline_message === 'object' ? payload.inline_message : {};
  return String(
    payload?.username
    || payload?.sender_username
    || newMessage?.username
    || newMessage?.sender_username
    || inlineMessage?.username
    || inlineMessage?.sender_username
    || ''
  ).trim().replace(/^@+/, '') || null;
};

const resolveBotSenderDisplayName = (row: any) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const update = payload?.update && typeof payload.update === 'object' ? payload.update : {};
  const newMessage = (payload?.new_message && typeof payload.new_message === 'object' ? payload.new_message : null)
    || (update?.new_message && typeof update.new_message === 'object' ? update.new_message : {});
  const inlineMessage = payload?.inline_message && typeof payload.inline_message === 'object' ? payload.inline_message : {};
  return String(
    payload?.sender_display_name
    || payload?.display_name
    || newMessage?.sender_display_name
    || newMessage?.sender_name
    || inlineMessage?.sender_display_name
    || inlineMessage?.sender_name
    || ''
  ).trim() || null;
};

const resolveBotSenderPhoneNumber = (row: any) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  return String(payload?.phone_number || payload?.sender_phone_number || '').trim() || null;
};

const resolveBotSenderAvatarUrl = (row: any) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  return String(
    payload?.sender_avatar_url
    || payload?.avatar_url
    || payload?.profile_photo_url
    || payload?.photo_url
    || ''
  ).trim() || null;
};

const buildBotIdentityBindingKey = (channel: string | null | undefined, chatId: string | null | undefined) =>
  `${String(channel || '').trim()}:${String(chatId || '').trim()}`;

const buildBotIdentityBindingMap = (rows: BotIdentityBindingRow[]) => {
  const map = new Map<string, BotIdentityBindingRow>();
  (rows || []).forEach((row) => {
    const key = buildBotIdentityBindingKey(row?.channel_type, row?.chat_id);
    if (key !== ':') map.set(key, row);
  });
  return map;
};

const resolveBotSenderBinding = (
  row: BotMessageRow,
  channel: string | null | undefined,
  bindingMap: Map<string, BotIdentityBindingRow>,
) => {
  const chatId = resolveBotSenderChatId(row);
  if (!chatId) return { chatId: '', binding: null as BotIdentityBindingRow | null };
  return {
    chatId,
    binding: bindingMap.get(buildBotIdentityBindingKey(channel, chatId)) || null,
  };
};

const collectBotSenderBindingRequests = (
  rows: BotMessageRow[],
  botGroups: BotGroupRow[],
  botDirectThreads: BotDirectThreadRow[],
) => {
  const requests = new Map<string, { channel: BotDirectChannel; chatId: string }>();
  (rows || []).forEach((row) => {
    const groupId = String(row?.bot_group_id || '').trim();
    const threadId = String(row?.direct_thread_id || '').trim();
    const group = groupId ? botGroups.find((item) => String(item.id) === groupId) : null;
    const thread = threadId ? botDirectThreads.find((item) => String(item.id) === threadId) : null;
    const rawChannel = String(group?.channel_type || thread?.channel_type || '').trim();
    if (!isBotDirectChannel(rawChannel)) return;
    const chatId = resolveBotSenderChatId(row);
    if (!chatId) return;
    requests.set(buildBotIdentityBindingKey(rawChannel, chatId), { channel: rawChannel, chatId });
  });
  return Array.from(requests.values());
};

const fetchBotSenderBindings = async (
  rows: BotMessageRow[],
  botGroups: BotGroupRow[],
  botDirectThreads: BotDirectThreadRow[],
) => {
  const requests = collectBotSenderBindingRequests(rows, botGroups, botDirectThreads);
  const chatIds = Array.from(new Set(requests.map((item) => item.chatId))).filter(Boolean);
  if (!chatIds.length) return [];
  const { data, error } = await supabase
    .from('bot_chat_identity_bindings')
    .select('channel_type,chat_id,target_module_id,target_record_id,display_name,username,phone_number')
    .in('chat_id', chatIds)
    .limit(500);
  if (error) {
    if (isMissingTableLikeError(error)) return [];
    throw error;
  }
  const requestedKeys = new Set(requests.map((item) => buildBotIdentityBindingKey(item.channel, item.chatId)));
  return ((data || []) as BotIdentityBindingRow[]).filter((row) => requestedKeys.has(buildBotIdentityBindingKey(row?.channel_type, row?.chat_id)));
};

const collectBotBindingRecordReferences = (rows: BotIdentityBindingRow[]) =>
  (rows || [])
    .map((row) => ({
      module_id: String(row?.target_module_id || '').trim(),
      record_id: String(row?.target_record_id || '').trim(),
    }))
    .filter((item) => item.module_id && item.record_id);

const canSeeRestrictedBotRow = (row: any, profile: LiveProfile, allowAll = false) =>
  canAccessCounterpartyBotGroup(row, { userId: profile.id, roleId: profile.roleId, canAccessAll: allowAll });

const sortByActivityDesc = <T extends Record<string, any>>(rows: T[]) =>
  rows.slice().sort((left, right) => {
    const leftTime = new Date(left?.last_message_at || left?.last_inbound_at || left?.last_outbound_at || left?.updated_at || left?.created_at || 0).getTime() || 0;
    const rightTime = new Date(right?.last_message_at || right?.last_inbound_at || right?.last_outbound_at || right?.updated_at || right?.created_at || 0).getTime() || 0;
    return rightTime - leftTime;
  });

const createNotificationReadChecker = (readStateKeys: Set<string>): NotificationReadChecker => (section, sourceType, sourceId, fallbackRead) => {
  const normalizedSourceId = String(sourceId || '').trim();
  if (!normalizedSourceId) return true;
  const normalizedSection = normalizeReadStateSection(section);
  if (readStateKeys.has(buildReadStateKey(normalizedSection, sourceType, normalizedSourceId))) return true;
  if (
    section === 'sms_messages'
    && readStateKeys.has(buildReadStateKey('sms', sourceType, normalizedSourceId))
  ) return true;
  if (
    section === 'bot_direct_messages'
    && readStateKeys.has(buildReadStateKey('bot_messages', sourceType, normalizedSourceId))
  ) return true;
  if (fallbackRead) return true;
  return false;
};

const fetchNotificationReadStateKeys = async (profile: LiveProfile) => {
  if (!profile.id || !profile.orgId) return new Set<string>();
  const { data, error } = await supabase
    .from('notification_read_states')
    .select('section,source_type,source_id')
    .eq('org_id', profile.orgId)
    .eq('user_id', profile.id)
    .in('section', ['sms', 'sms_messages', 'voip_calls', 'bot_messages', 'bot_direct_messages'])
    .limit(3000);
  if (error) {
    if (isMissingTableLikeError(error)) return new Set<string>();
    throw error;
  }
  return new Set<string>((data || [])
    .map((row: any) => buildReadStateKey(normalizeReadStateSection(row?.section), row?.source_type, row?.source_id))
    .filter((key) => !key.startsWith('::')));
};

const isRpcSchemaCompatibilityError = (error: any) => {
  const code = String(error?.code || '').toUpperCase();
  const status = Number(error?.status || error?.statusCode || 0);
  const message = String(error?.message || error?.details || error?.hint || '').toLowerCase();
  return (
    isMissingRpcError(error)
    || status >= 500
    || code === '57014'
    || code === '42703'
    || code === 'PGRST204'
    || code === 'PGRST301'
    || code === 'PGRST202'
    || message.includes('schema cache')
    || message.includes('failed to fetch')
    || (message.includes('column') && message.includes('does not exist'))
  );
};

const COMMUNICATION_PAGE_SIZE = 80;
const BOT_DIRECT_TIMELINE_PAGE_SIZE = 40;

type CommunicationPage = {
  rows: any[];
  hasMore: boolean;
};

type CommunicationPageCursor = {
  at: string | null;
  id: string | null;
};

const toCommunicationPage = (rows: any[]): CommunicationPage => ({
  rows: (rows || []).slice(0, COMMUNICATION_PAGE_SIZE),
  hasMore: (rows || []).length > COMMUNICATION_PAGE_SIZE,
});

const getSmsPageCursor = (rows: any[]): CommunicationPageCursor => {
  const last = (rows || [])[rows.length - 1] || {};
  return {
    at: String(last?.message_at || last?.received_at || last?.sent_at || last?.created_at || '').trim() || null,
    id: String(last?.id || '').trim() || null,
  };
};

const getVoipPageCursor = (rows: any[]): CommunicationPageCursor => {
  const last = (rows || [])[rows.length - 1] || {};
  return {
    at: String(last?.started_at || last?.created_at || '').trim() || null,
    id: String(last?.id || '').trim() || null,
  };
};

const appendDistinctRows = (currentRows: any[], nextRows: any[]) => {
  const rowsById = new Map<string, any>();
  [...(currentRows || []), ...(nextRows || [])].forEach((row) => {
    const id = String(row?.id || '').trim();
    if (id) rowsById.set(id, row);
  });
  return Array.from(rowsById.values());
};

const resolveCanViewAllSms = (permissions: any) => {
  const comm = permissions?.__communications || {};
  const smsPolicy = comm?.channel_policies?.sms;
  if (smsPolicy && typeof smsPolicy === 'object') {
    if (smsPolicy.enabled === false) return false;
    return String(smsPolicy.scope || 'all').trim().toLowerCase() === 'all';
  }
  const modulePerm = permissions?.sms_delivery_reports || {};
  if (modulePerm?.view === false) return false;
  const recordScope = String(modulePerm?.record_scope ?? (modulePerm?.view === false ? 'own' : 'all')).trim().toLowerCase();
  return recordScope === 'all';
};

const filterVoipCallsByPermissionConditions = async (rows: any[], profile: LiveProfile) => {
  const normalized = normalizeViewConditionGroup(profile.voipViewConditions);
  const conditionsAll = normalized.conditions_all || [];
  const conditionsAny = normalized.conditions_any || [];
  if (conditionsAll.length === 0 && conditionsAny.length === 0) return rows;

  const context = createWorkflowEvaluationContext('voip_call_reports');
  const allowedRows = await Promise.all((rows || []).map(async (row) => {
    const resolveAssigneeValue = (value: any): any => {
      if (Array.isArray(value)) return value.map(resolveAssigneeValue);
      const normalizedValue = String(value || '').trim();
      if (normalizedValue === '__current_user__') return profile.id || normalizedValue;
      if (normalizedValue === '__current_role__') return profile.roleId || normalizedValue;
      return value;
    };
    const normalizedAll = conditionsAll.map((condition: any) => ({ ...condition, value: resolveAssigneeValue(condition?.value) }));
    const normalizedAny = conditionsAny.map((condition: any) => ({ ...condition, value: resolveAssigneeValue(condition?.value) }));
    try {
      return await evaluateWorkflowConditions({
        conditionsAll: normalizedAll as any,
        conditionsAny: normalizedAny as any,
        currentRecord: row,
        moduleId: 'voip_call_reports',
        context,
      }) ? row : null;
    } catch {
      return null;
    }
  }));
  return allowedRows.filter(Boolean);
};

const safeLiveFetch = async <T,>(label: string, loader: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await loader();
  } catch (error) {
    if (isAbortLikeError(error)) {
      return fallback;
    }
    console.warn(`Messaging v2 live fetch failed: ${label}`, error);
    return fallback;
  }
};

const isBrokenRubikaStorageUrl = (url: string) =>
  /https?:\/\/botapi\.rubika\.ir\/storage\/v1\/object\/public\//i.test(String(url || '').trim());

const isRubikaTemporaryDownloadUrl = (url: string) =>
  /https?:\/\/messenger[^/]*\.rubika\.ir\/download\/?\?/i.test(String(url || '').trim());

const isProviderTemporaryDownloadUrl = (channel: BotChannel, url: string) => {
  const normalizedUrl = String(url || '').trim();
  if (!normalizedUrl) return false;
  if (channel === 'rubika') return isBrokenRubikaStorageUrl(normalizedUrl) || isRubikaTemporaryDownloadUrl(normalizedUrl);
  if (channel === 'telegram' || channel === 'bale') {
    return /\/file\/bot/i.test(normalizedUrl) || /api\.telegram\.org/i.test(normalizedUrl) || /tapi\.bale\.ai/i.test(normalizedUrl);
  }
  return false;
};

const isMissingOrBrokenBotMediaUrl = (channel: BotChannel, url: string | null | undefined) => {
  const normalizedUrl = String(url || '').trim();
  if (!normalizedUrl) return true;
  return isProviderTemporaryDownloadUrl(channel, normalizedUrl);
};

const buildRenderableBotAttachments = (row: BotMessageRow, channel: BotChannel | null) =>
  extractBotMessageAttachments(row)
    .filter((attachment) => !(channel && isMissingOrBrokenBotMediaUrl(channel, attachment.url || null)))
    .map((attachment) => ({
      name: attachment.name || 'فایل',
      kind: toAttachmentKind(attachment),
      url: attachment.url || null,
      mimeType: attachment.mimeType || null,
    }));

const collectBotMediaFileItems = (row: BotMessageRow | null | undefined, channel: BotChannel) => {
  const seen = new Set<string>();
  return collectBotMessageMediaFileRefs(row).filter((item) => {
    if (!item.fileId || seen.has(item.fileId)) return false;
    seen.add(item.fileId);
    return isMissingOrBrokenBotMediaUrl(channel, item.url);
  });
};

const getBotMessageLifecycleState = (row: BotMessageRow | null | undefined) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const status = String((payload as any)?.message_status || (payload as any)?.provider_message_status || '').trim().toLowerCase();
  return {
    deleted: Boolean((payload as any)?.message_deleted || (payload as any)?.deleted_at || status === 'deleted'),
    edited: Boolean((payload as any)?.message_edited || (payload as any)?.edited_at || status === 'edited'),
  };
};

const pickBotPayloadCaption = (row: BotMessageRow | null | undefined) => {
  const payload = row?.payload && typeof row.payload === 'object' ? row.payload : {};
  const candidates = [
    (payload as any)?.caption,
    (payload as any)?.message_text,
    (payload as any)?.text,
    (payload as any)?.body,
    (payload as any)?.new_message?.caption,
    (payload as any)?.new_message?.text,
    (payload as any)?.update?.new_message?.caption,
    (payload as any)?.update?.new_message?.text,
    (payload as any)?.update?.new_message?.aux_data?.caption,
    (payload as any)?.update?.new_message?.aux_data?.text,
    (payload as any)?.message?.caption,
    (payload as any)?.message?.text,
    (payload as any)?.message?.aux_data?.caption,
    (payload as any)?.message?.aux_data?.text,
  ];
  for (const candidate of candidates) {
    const text = String(candidate || '').trim();
    if (text) return text;
  }
  return '';
};

const resolveBotMessageText = (
  row: BotMessageRow,
  attachments: Array<{ name: string; kind: AttachmentKind; url?: string | null; mimeType?: string | null }>,
  channel: BotChannel | null,
) => {
  const lifecycle = getBotMessageLifecycleState(row);
  if (lifecycle.deleted) return 'پیام حذف شده';
  const text = String(row?.content_text || '').trim() || pickBotPayloadCaption(row);
  if (text) return text;
  if (attachments.length) return '';
  if (channel && collectBotMessageMediaFileRefs(row).some((item) => item.fileId && isMissingOrBrokenBotMediaUrl(channel, item.url))) {
    return 'در حال بازیابی پیوست...';
  }
  return 'پیام بات';
};

const shouldHydrateBotMessageMedia = (
  row: BotMessageRow | null | undefined,
  groupById: Map<string, BotGroupRow>,
  failureState?: { attempts: number; lastAttemptAt: number } | null,
) => {
  if (!row || String(row?.direction || '').trim() !== 'inbound') return false;
  const groupId = String(row?.bot_group_id || '').trim();
  const group = groupById.get(groupId);
  const channel = String(group?.channel_type || '').trim();
  if (!isBotChannel(channel)) return false;
  const rowId = String(row?.id || '').trim();
  if (!rowId || collectBotMediaFileItems(row, channel as BotChannel).length === 0) return false;
  if (
    failureState
    && failureState.attempts >= RUBIKA_MEDIA_HYDRATION_MAX_FAILURES
    && Date.now() - failureState.lastAttemptAt < RUBIKA_MEDIA_HYDRATION_BACKOFF_MS
  ) {
    return false;
  }
  return true;
};

const shouldHydrateBotDirectMessageMedia = (
  row: BotMessageRow | null | undefined,
  threadById: Map<string, BotDirectThreadRow>,
  failureState?: { attempts: number; lastAttemptAt: number } | null,
) => {
  if (!row || String(row?.direction || '').trim() !== 'inbound') return false;
  const threadId = String(row?.direct_thread_id || '').trim();
  const thread = threadById.get(threadId);
  const channel = String(thread?.channel_type || '').trim();
  if (!isBotChannel(channel)) return false;
  const rowId = String(row?.id || '').trim();
  if (!rowId || collectBotMediaFileItems(row, channel as BotChannel).length === 0) return false;
  if (
    failureState
    && failureState.attempts >= RUBIKA_MEDIA_HYDRATION_MAX_FAILURES
    && Date.now() - failureState.lastAttemptAt < RUBIKA_MEDIA_HYDRATION_BACKOFF_MS
  ) {
    return false;
  }
  return true;
};

const fetchSmsMessagesFallback = async (profile: LiveProfile, offset = 0): Promise<CommunicationPage> => {
  if (!profile.id || !profile.orgId || !profile.canViewAllSms) return { rows: [], hasMore: false };
  const { data, error } = await supabase
    .from('outbound_messages')
    .select('id,title,module_id,record_id,related_module_id,related_record_id,customer_id,assignee_id,assignee_type,assignee_role_id,direction,provider,provider_message_id,sender,recipient,phone_number_id,phone_match_status,message_text,status,error_message,metadata,sent_at,received_at,created_at,updated_at')
    .eq('org_id', profile.orgId)
    .eq('channel_type', 'sms')
    .order('created_at', { ascending: false })
    .range(offset, offset + COMMUNICATION_PAGE_SIZE);
  if (error) {
    if (isMissingTableLikeError(error) || isRpcSchemaCompatibilityError(error)) return { rows: [], hasMore: false };
    throw error;
  }
  return toCommunicationPage((data || []).map((row: any) => ({
    ...row,
    phone_number: String(row?.direction || '').trim() === 'inbound' ? row?.sender : row?.recipient,
    message_at: row?.received_at || row?.sent_at || row?.created_at || null,
  })));
};

const fetchSmsMessages = async (
  profile: LiveProfile,
  options?: { offset?: number; cursor?: CommunicationPageCursor | null },
): Promise<CommunicationPage> => {
  // Full-scope users are already protected by tenant RLS and the explicit
  // org_id predicate in the fallback query. Avoid the per-record access RPC
  // for them; on large organizations that RPC can exhaust statement_timeout.
  const offset = Math.max(0, Number(options?.offset || 0));
  if (profile.canViewAllSms) return fetchSmsMessagesFallback(profile, offset);
  const cursor = options?.cursor;
  const rpcArgs: Record<string, any> = { p_limit: COMMUNICATION_PAGE_SIZE + 1 };
  if (cursor?.at && cursor?.id) {
    rpcArgs.p_before_at = cursor.at;
    rpcArgs.p_before_id = cursor.id;
  }
  const rpcResult = await supabase.rpc('get_accessible_sms_delivery_reports_page', rpcArgs);
  if (!rpcResult.error) {
    return toCommunicationPage(rpcResult.data || []);
  }
  if (!isRpcSchemaCompatibilityError(rpcResult.error)) throw rpcResult.error;
  if (!cursor?.at || !cursor.id) {
    const legacyResult = await supabase.rpc('get_accessible_sms_delivery_reports', {
      p_limit: COMMUNICATION_PAGE_SIZE + 1,
    });
    if (!legacyResult.error) return toCommunicationPage(legacyResult.data || []);
    if (!isRpcSchemaCompatibilityError(legacyResult.error)) throw legacyResult.error;
  }
  return fetchSmsMessagesFallback(profile, offset);
};

const fetchVoipCalls = async (
  profile: LiveProfile,
  options?: { offset?: number; cursor?: CommunicationPageCursor | null },
): Promise<CommunicationPage> => {
  if (!profile.id) return { rows: [], hasMore: false };
  const offset = Math.max(0, Number(options?.offset || 0));
  const cursor = options?.cursor;
  const rpcArgs: Record<string, any> = { p_limit: COMMUNICATION_PAGE_SIZE + 1 };
  if (cursor?.at && cursor?.id) {
    rpcArgs.p_before_at = cursor.at;
    rpcArgs.p_before_id = cursor.id;
  }
  const rpcResult = await supabase.rpc('get_accessible_voip_call_logs_page', rpcArgs);
  if (!rpcResult.error) return toCommunicationPage(rpcResult.data || []);
  if (!isRpcSchemaCompatibilityError(rpcResult.error)) throw rpcResult.error;

  if (!cursor?.at || !cursor.id) {
    const legacyResult = await supabase.rpc('get_accessible_voip_call_logs', {
      p_limit: COMMUNICATION_PAGE_SIZE + 1,
    });
    if (!legacyResult.error) return toCommunicationPage(legacyResult.data || []);
    if (!isRpcSchemaCompatibilityError(legacyResult.error)) throw legacyResult.error;
  }

  let query = supabase
    .from('voip_call_logs')
    .select('id, title, provider, service_id, direction, status, source_number, destination_number, extension, target_extension, target_endpoint_name, operator_code, module_id, record_id, related_module_id, related_record_id, phone_number_id, phone_match_status, assignee_id, assignee_type, assignee_role_id, started_at, ended_at, created_at, talk_seconds, wait_seconds, call_id, file_id, recording_url, transcript, transcript_status, transcript_error, transcript_at, transcript_model')
    .order('started_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .range(offset, offset + COMMUNICATION_PAGE_SIZE);

  const { data, error } = await query;
  if (error) {
    if (isMissingTableLikeError(error)) return { rows: [], hasMore: false };
    throw error;
  }
  return toCommunicationPage(data || []);
};

const fetchVoipOperatorIdentities = async (orgId: string | null, calls: any[]) => {
  const assigneeIds = Array.from(new Set((calls || [])
    .map((call) => String(call?.assignee_id || '').trim())
    .filter(Boolean)));
  if (!orgId || assigneeIds.length === 0) return {} as Record<string, VoipOperatorIdentity>;
  const { data, error } = await supabase
    .from('profiles')
    .select('id,full_name,avatar_url')
    .eq('org_id', orgId)
    .in('id', assigneeIds);
  if (error) throw error;
  return (data || []).reduce<Record<string, VoipOperatorIdentity>>((result, row: any) => {
    const id = String(row?.id || '').trim();
    if (!id) return result;
    result[id] = {
      name: String(row?.full_name || '').trim() || 'اپراتور',
      avatarUrl: String(row?.avatar_url || '').trim() || null,
    };
    return result;
  }, {});
};

const fetchBotGroups = async (profile: LiveProfile) => {
  const { data, error } = await supabase
    .from('counterparty_bot_groups')
    .select('id,target_type,customer_id,supplier_id,employee_id,channel_type,status,group_title,group_join_link,bot_chat_id,updated_at,last_inbound_at,last_outbound_at,created_by,metadata')
    .eq('status', 'active')
    .order('updated_at', { ascending: false, nullsFirst: false })
    .limit(160);
  if (error) throw error;
  const rows = ((data || []) as BotGroupRow[]).filter((row) => canSeeRestrictedBotRow(row, profile, profile.canAccessAllBotGroups));
  const deduped = rows.reduce<BotGroupRow[]>((acc, row) => {
    const channel = String(row?.channel_type || '').trim();
    const chatId = String(row?.bot_chat_id || '').trim();
    if (!channel || !chatId) {
      acc.push(row);
      return acc;
    }
    const existingIndex = acc.findIndex((item) => String(item?.channel_type || '').trim() === channel && String(item?.bot_chat_id || '').trim() === chatId);
    if (existingIndex < 0) {
      acc.push(row);
      return acc;
    }
    const existingTime = new Date(acc[existingIndex]?.last_inbound_at || acc[existingIndex]?.last_outbound_at || acc[existingIndex]?.updated_at || 0).getTime() || 0;
    const nextTime = new Date(row?.last_inbound_at || row?.last_outbound_at || row?.updated_at || 0).getTime() || 0;
    if (nextTime >= existingTime) acc[existingIndex] = row;
    return acc;
  }, []);
  return sortByActivityDesc(deduped);
};

const fetchBotGroupMessages = async (groups: BotGroupRow[]) => {
  const groupIds = Array.from(new Set((groups || []).map((group) => String(group?.id || '').trim()).filter(Boolean)));
  if (!groupIds.length) return [];
  const { data, error } = await supabase
    .from('counterparty_bot_messages')
    .select('id,bot_group_id,direction,message_type,chat_id,provider_message_id,content_text,file_url,file_name,mime_type,payload,created_by,created_at')
    .in('bot_group_id', groupIds)
    .order('created_at', { ascending: false })
    .limit(260);
  if (error) throw error;
  return ((data || []) as BotMessageRow[]).reverse();
};

const isBlockedBotDirectThread = (row: any) => {
  const metadata = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return Boolean((metadata as any)?.blocked || (metadata as any)?.is_blocked || (metadata as any)?.hidden);
};

const fetchBotDirectThreads = async () => {
  const [{ data, error }, { data: groupData, error: groupError }] = await Promise.all([
    supabase
      .from('counterparty_bot_direct_threads')
      .select('id,binding_id,channel_type,chat_id,target_module_id,target_record_id,customer_id,supplier_id,employee_id,profile_id,display_name,username,phone_number,last_seen_at,last_inbound_at,last_outbound_at,last_message_at,last_message_preview,created_by,metadata')
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .order('last_seen_at', { ascending: false, nullsFirst: false })
      .order('display_name', { ascending: true })
      .limit(220),
    supabase
      .from('counterparty_bot_groups')
      .select('channel_type,bot_chat_id')
      .not('bot_chat_id', 'is', null)
      .limit(300),
  ]);
  if (error) throw error;
  if (groupError) throw groupError;
  const groupIdentityKeys = new Set(
    ((groupData || []) as Array<{ channel_type?: string | null; bot_chat_id?: string | null }>)
      .map((row) => {
        const channel = String(row?.channel_type || '').trim();
        const chatId = String(row?.bot_chat_id || '').trim();
        return channel && chatId ? `${channel}:${chatId}` : '';
      })
      .filter(Boolean),
  );
  const deduped = new Map<string, BotDirectThreadRow>();
  ((data || []) as BotDirectThreadRow[]).forEach((row) => {
    const channel = String(row?.channel_type || '').trim();
    const chatId = String(row?.chat_id || '').trim();
    // The direct-thread RLS policy determines who can read assigned and unassigned conversations.
    const confirmedPrivate = row.metadata?.direct_chat_type === 'private';
    if (!channel || !chatId || (!confirmedPrivate && groupIdentityKeys.has(`${channel}:${chatId}`)) || isBlockedBotDirectThread(row)) return;
    const key = `${channel}:${chatId}`;
    const previous = deduped.get(key);
    const rowTime = new Date(row?.last_message_at || row?.last_inbound_at || row?.last_seen_at || 0).getTime() || 0;
    const previousTime = new Date(previous?.last_message_at || previous?.last_inbound_at || previous?.last_seen_at || 0).getTime() || 0;
    if (!previous || rowTime >= previousTime) deduped.set(key, row);
  });
  return sortByActivityDesc(Array.from(deduped.values()));
};

const fetchBotDirectMessages = async (threads: BotDirectThreadRow[]) => {
  const threadIds = Array.from(new Set((threads || []).map((thread) => String(thread?.id || '').trim()).filter(Boolean)));
  if (!threadIds.length) return [];
  const { data, error } = await supabase
    .from('counterparty_bot_direct_messages')
    .select('id,direct_thread_id,direction,message_type,chat_id,channel_type,content_text,file_url,file_name,mime_type,payload,created_by,created_at')
    .in('direct_thread_id', threadIds)
    .order('created_at', { ascending: false })
    .limit(260);
  if (error) throw error;
  return ((data || []) as BotMessageRow[]).reverse();
};

const buildSmsLiveModels = (smsMessages: any[], recordTitleMap: Record<string, string>, readStateKeys: Set<string>) => {
  const isNotificationRead = createNotificationReadChecker(readStateKeys);
  const smsThreads = buildSmsThreads({
    messages: smsMessages,
    recordTitleMap,
    seenSmsMessageIds: new Set<string>(),
    isNotificationRead,
  });

  const conversations: MessagingOmniConversation[] = smsThreads.map((thread) => {
    const first = thread.messages[thread.messages.length - 1] || {};
    const matchLabel = getPhoneMatchLabel(thread.phoneMatchStatus);
    const hasBoundContact = matchLabel === 'مخاطب متصل';
    const relatedModuleId = String(thread.moduleId || '').trim();
    const relatedRecordId = String(thread.recordId || '').trim();
    return {
      key: `live:${thread.id}`,
      channel: 'sms',
      title: thread.title || thread.phone || 'شماره ناشناس',
      subtitle: thread.phone || matchLabel || 'پیامک',
      preview: thread.preview,
      time: formatTime(first?.message_at || first?.created_at),
      lastActivityAt: String(first?.message_at || first?.created_at || '').trim() || null,
      unread: thread.unreadCount,
      tone: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
      avatarText: String(thread.title || thread.phone || 'پ').trim().slice(0, 1) || 'پ',
      status: hasBoundContact ? 'مخاطب متصل' : matchLabel || 'پیامک',
      actions: ['search', 'reply', 'forward', 'ready_text', 'activity', 'bind', 'receipt'],
      relatedModuleId: relatedModuleId || undefined,
      relatedRecordId: relatedRecordId || undefined,
      relatedRecordTitle: relatedModuleId && relatedRecordId ? getRecordLabel(recordTitleMap, relatedModuleId, relatedRecordId, thread.title) : undefined,
      relatedScope: relatedModuleId && relatedRecordId ? 'record' : undefined,
      relatedLabelPrefix: relatedModuleId && relatedRecordId ? 'مخاطب مرتبط' : undefined,
      phone: thread.phone || '',
      phoneNumberId: thread.phoneNumberId,
      phoneMatchStatus: thread.phoneMatchStatus,
    };
  });

  const events: MessagingOmniTimelineEvent[] = smsThreads.flatMap((thread) =>
    thread.messages.map((row: any) => {
      const direction = String(row?.direction || '').trim().toLowerCase() === 'inbound' ? 'inbound' : 'outbound';
      const recordModuleId = String(row?.related_module_id || row?.module_id || '').trim();
      const recordId = String(row?.related_record_id || row?.record_id || '').trim();
      const relatedRecordLabel = getRecordLabel(recordTitleMap, recordModuleId, recordId, row?.title);
      return {
        id: `live-sms-${String(row?.id || `${thread.id}-${row?.created_at || row?.message_at || Math.random()}`)}`,
        sourceRow: row,
        conversationKey: `live:${thread.id}`,
        kind: 'sms' as const,
        direction,
        author: direction === 'inbound' ? (thread.title || row?.sender || 'مخاطب') : 'سامانه پیامک',
        text: String(row?.message_text || '').trim() || (direction === 'inbound' ? 'پیامک ورودی' : 'پیامک خروجی'),
        time: formatTime(row?.message_at || row?.created_at),
        status: direction === 'outbound' ? resolveSmsStatusLabel(row?.status) || 'ارسال شده' : undefined,
        seenAt: direction === 'outbound' && row?.status ? resolveSmsStatusLabel(row.status) : undefined,
        relatedRecordLabel: relatedRecordLabel || undefined,
      };
    }),
  );

  return { conversations, events };
};

const formatDuration = (row: any) => {
  const seconds = Number(row?.talk_seconds || 0);
  if (!Number.isFinite(seconds) || seconds <= 0) return 'مدت تماس ثبت نشده';
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;
  if (minutes <= 0) return `مدت تماس: ${toPersianNumber(remaining)} ثانیه`;
  return `مدت تماس: ${toPersianNumber(minutes)} دقیقه و ${toPersianNumber(remaining)} ثانیه`;
};

const buildVoipLiveModels = (
  voipCalls: any[],
  recordTitleMap: Record<string, string>,
  readStateKeys: Set<string>,
  operatorIdentities: Record<string, VoipOperatorIdentity>,
) => {
  const isNotificationRead = createNotificationReadChecker(readStateKeys);
  const voipThreads = buildVoipThreads({
    calls: voipCalls,
    recordTitleMap,
    seenVoipCallIds: new Set<string>(),
    isNotificationRead,
  });

  const conversations: MessagingOmniConversation[] = voipThreads.map((thread) => {
    const first = thread.calls[0] || {};
    const matchLabel = getPhoneMatchLabel(thread.phoneMatchStatus);
    const relatedModuleId = String(thread.moduleId || '').trim();
    const relatedRecordId = String(thread.recordId || '').trim();
    return {
      key: `live:${thread.id}`,
      channel: 'call',
      title: thread.title || thread.phone || 'تماس',
      subtitle: thread.phone || matchLabel || 'تماس‌ها',
      preview: `${thread.calls.length ? toPersianNumber(thread.calls.length) : '۰'} تماس اخیر`,
      time: formatTime(first?.started_at || first?.created_at),
      lastActivityAt: String(first?.started_at || first?.created_at || '').trim() || null,
      unread: thread.unreadCount,
      tone: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
      avatarText: String(thread.title || thread.phone || 'ت').trim().slice(0, 1) || 'ت',
      status: matchLabel || 'تماس',
      actions: ['search', 'activity', 'bind', 'call'],
      relatedModuleId: relatedModuleId || undefined,
      relatedRecordId: relatedRecordId || undefined,
      relatedRecordTitle: relatedModuleId && relatedRecordId ? getRecordLabel(recordTitleMap, relatedModuleId, relatedRecordId, thread.title) : undefined,
      relatedScope: relatedModuleId && relatedRecordId ? 'record' : undefined,
      relatedLabelPrefix: relatedModuleId && relatedRecordId ? 'مخاطب مرتبط' : undefined,
      phone: thread.phone || '',
      phoneNumberId: thread.phoneNumberId,
      phoneMatchStatus: thread.phoneMatchStatus,
    };
  });

  const events: MessagingOmniTimelineEvent[] = voipThreads.flatMap((thread) =>
    thread.calls.slice().reverse().map((row: any) => {
      const directionValue = String(row?.direction || '').trim().toLowerCase();
      const outgoing = directionValue === 'outgoing';
      const operator = operatorIdentities[String(row?.assignee_id || '').trim()];
      const extension = String(row?.extension || '').trim();
      const operatorCode = String(row?.operator_code || '').trim();
      const providerOperatorName = String(row?.operator_display_name || '').trim();
      const operatorLabel = operator?.name
        || providerOperatorName
        || (extension ? `داخلی ${toPersianNumber(extension)}` : '')
        || (operatorCode ? `کد اپراتور ${toPersianNumber(operatorCode)}` : '')
        || 'اپراتور نامشخص';
      const relatedRecordLabel = getRecordLabel(
        recordTitleMap,
        row?.related_module_id || row?.module_id,
        row?.related_record_id || row?.record_id,
        row?.title,
      );
      const recordingName = String(row?.recording_url || row?.file_id || '').trim();
      return {
        id: `live-call-${String(row?.id || `${thread.id}-${row?.created_at || row?.started_at || Math.random()}`)}`,
        sourceRow: row,
        conversationKey: `live:${thread.id}`,
        kind: 'call' as const,
        direction: outgoing ? 'outbound' : 'inbound',
        author: outgoing ? operatorLabel : (thread.title || row?.source_number || 'تماس‌گیرنده'),
        text: `${outgoing ? 'تماس خروجی' : 'تماس ورودی'}${row?.status ? ` - ${resolveVoipStatusLabel(row.status)}` : ''}${outgoing ? '' : `\nپاسخ‌دهنده: ${operatorLabel}`}`,
        time: formatTime(row?.started_at || row?.created_at),
        status: formatDuration(row),
        attachments: recordingName ? [{ name: recordingName, kind: 'audio' as const, url: row?.recording_url || null }] : undefined,
        relatedRecordLabel: relatedRecordLabel || undefined,
        callDirection: outgoing ? 'outgoing' : 'incoming',
        caller: outgoing ? operatorLabel : String(row?.source_number || thread.phone || ''),
        responder: outgoing ? String(row?.destination_number || thread.phone || '') : operatorLabel,
        callType: outgoing ? 'خروجی' : 'ورودی',
      };
    }),
  );

  return { conversations, events };
};

const toAttachmentKind = (attachment: any): AttachmentKind => {
  const fileType = String(attachment?.fileType || attachment?.file_type || '').trim().toLowerCase();
  const mimeType = String(attachment?.mimeType || attachment?.mime_type || '').trim().toLowerCase();
  if (fileType === 'voice') return 'voice';
  if (fileType === 'image' || mimeType.startsWith('image/')) return 'image';
  if (fileType === 'video' || mimeType.startsWith('video/')) return 'video';
  if (fileType === 'audio' || mimeType.startsWith('audio/')) return 'audio';
  return 'file';
};

const buildBotGroupLiveModels = (
  botGroups: BotGroupRow[],
  botMessages: BotMessageRow[],
  recordTitleMap: Record<string, string>,
  readStateKeys: Set<string>,
  botSenderBindings: BotIdentityBindingRow[],
) => {
  const isNotificationRead = createNotificationReadChecker(readStateKeys);
  const botSenderBindingMap = buildBotIdentityBindingMap(botSenderBindings);
  const messagesByGroup = new Map<string, BotMessageRow[]>();
  botMessages.forEach((message) => {
    const groupId = String(message?.bot_group_id || '').trim();
    if (!groupId) return;
    const list = messagesByGroup.get(groupId) || [];
    list.push(message);
    messagesByGroup.set(groupId, list);
  });

  const conversations: MessagingOmniConversation[] = botGroups.map((group) => {
    const target = resolveBotTarget(group);
    const relatedTitle = getRecordLabel(recordTitleMap, target.moduleId, target.recordId, group.group_title);
    const platform = isBotChannel(group.channel_type) ? group.channel_type : undefined;
    const channelLabel = platform ? BOT_CHANNEL_LABELS_FA[platform] : String(group.channel_type || 'بات').trim();
    const groupMessages = messagesByGroup.get(String(group.id)) || [];
    const latest = groupMessages[groupMessages.length - 1] || {};
    const unread = groupMessages.filter((row) => (
      String(row?.direction || '').trim() === 'inbound'
      && !isNotificationRead('bot_messages', 'counterparty_bot_message', String(row?.id || '').trim(), false)
    )).length;
    return {
      key: `bot:${group.id}`,
      channel: 'bot_group',
      title: relatedTitle || group.group_title || 'گروه بات',
      subtitle: `${channelLabel} - ${group.group_title || 'گروه بات'}`,
      preview: getMessageListPreview(latest?.content_text, {
        attachments: buildRenderableBotAttachments(latest as BotMessageRow, platform || null),
        fallback: group.group_title || 'گفتگوی بات',
      }),
      time: formatTime(latest?.created_at || group.last_inbound_at || group.last_outbound_at || group.updated_at),
      lastActivityAt: String(latest?.created_at || group.last_inbound_at || group.last_outbound_at || group.updated_at || '').trim() || null,
      unread,
      tone: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200',
      avatarText: String(relatedTitle || group.group_title || 'ب').trim().slice(0, 1) || 'ب',
      status: 'بات فعال',
      platform,
      relatedModuleId: target.moduleId || undefined,
      relatedRecordId: target.recordId || undefined,
      relatedRecordTitle: relatedTitle || undefined,
      relatedScope: target.moduleId && target.recordId ? 'record' : undefined,
      relatedLabelPrefix: target.moduleId && target.recordId ? 'مخاطب مرتبط' : undefined,
      actions: ['search', 'attach', 'reply', 'forward', 'ready_text', 'activity', 'bind', 'record', 'receipt'],
    };
  });

  const events: MessagingOmniTimelineEvent[] = botMessages.map((row) => {
    const groupId = String(row?.bot_group_id || '').trim();
    const group = botGroups.find((item) => String(item.id) === groupId);
    const target = resolveBotTarget(group || {});
    const relatedTitle = getRecordLabel(recordTitleMap, target.moduleId, target.recordId, group?.group_title);
    const channel: BotChannel | null = isBotChannel(group?.channel_type) ? group!.channel_type as BotChannel : null;
    const senderIdentity = resolveBotSenderBinding(row, channel, botSenderBindingMap);
    const senderTitle = resolveBotSenderLabel(row, recordTitleMap, group?.group_title || 'عضو گروه بات', senderIdentity.binding);
    const direction = String(row?.direction || '').trim() === 'outbound' ? 'outbound' : 'inbound';
    const attachments = buildRenderableBotAttachments(row, channel);
    return {
      id: `live-bot-group-${String(row?.id || `${groupId}-${row?.created_at || Math.random()}`)}`,
      sourceRow: row,
      conversationKey: `bot:${groupId}`,
      kind: 'message' as const,
      direction,
      author: direction === 'outbound' ? 'کاربر سازمان' : senderTitle,
      text: resolveBotMessageText(row, attachments, channel),
      time: formatTime(row?.created_at),
      status: getBotMessageLifecycleState(row).edited ? 'ویرایش شده' : (direction === 'outbound' ? 'ارسال شده' : undefined),
      replyTo: String(row?.payload?.reply_to_message_id || row?.payload?.reply_to_id || '').trim() || null,
      attachments: attachments.length ? attachments : undefined,
      avatarUrl: resolveBotSenderAvatarUrl(row),
      botSenderChannel: channel,
      botSenderChatId: direction === 'inbound' ? senderIdentity.chatId || null : null,
      botSenderDisplayName: direction === 'inbound' ? resolveBotSenderDisplayName(row) : null,
      botSenderUsername: direction === 'inbound' ? resolveBotSenderUsername(row) : null,
      botSenderPhoneNumber: direction === 'inbound' ? resolveBotSenderPhoneNumber(row) : null,
      botSenderBound: direction === 'inbound' ? Boolean(senderIdentity.binding?.target_module_id && senderIdentity.binding?.target_record_id) : true,
      relatedRecordLabel: relatedTitle || undefined,
    };
  });

  return { conversations, events };
};

const buildBotDirectLiveModels = (
  botDirectThreads: BotDirectThreadRow[],
  botDirectMessages: BotMessageRow[],
  recordTitleMap: Record<string, string>,
  readStateKeys: Set<string>,
  botSenderBindings: BotIdentityBindingRow[],
) => {
  const isNotificationRead = createNotificationReadChecker(readStateKeys);
  const botSenderBindingMap = buildBotIdentityBindingMap(botSenderBindings);
  const messagesByThread = new Map<string, BotMessageRow[]>();
  botDirectMessages.forEach((message) => {
    const threadId = String(message?.direct_thread_id || '').trim();
    if (!threadId) return;
    const list = messagesByThread.get(threadId) || [];
    list.push(message);
    messagesByThread.set(threadId, list);
  });

  const conversations: MessagingOmniConversation[] = botDirectThreads.map((thread) => {
    const target = resolveBotTarget(thread);
    const isLinked = Boolean(target.moduleId && target.recordId);
    const handle = String(thread.username || '').trim().replace(/^@+/, '');
    const displayName = isLinked ? thread.display_name : (handle ? `@${handle}` : thread.display_name);
    const relatedTitle = getRecordLabel(recordTitleMap, target.moduleId, target.recordId, displayName);
    const platform = isBotDirectChannel(thread.channel_type) ? thread.channel_type : undefined;
    const channelLabel = platform ? BOT_DIRECT_CHANNEL_LABELS_FA[platform] : String(thread.channel_type || 'بات').trim();
    const messages = messagesByThread.get(String(thread.id)) || [];
    const latest = messages[messages.length - 1] || {};
    const unread = messages.filter((row) => (
      String(row?.direction || '').trim() === 'inbound'
      && !isNotificationRead('bot_direct_messages', 'counterparty_bot_direct_message', String(row?.id || '').trim(), false)
    )).length;
    return {
      key: `live:bot_direct:${thread.id}`,
      channel: 'bot_direct',
      title: relatedTitle || thread.display_name || thread.username || thread.phone_number || (platform === 'whatsapp' ? 'مخاطب واتساپ' : 'پیام شخصی بات'),
      subtitle: `${channelLabel} - ${target.moduleId && target.recordId ? 'اتصال‌شده' : 'اتصال‌نشده'}`,
      preview: getMessageListPreview(latest?.content_text || thread.last_message_preview, {
        attachments: buildRenderableBotAttachments(latest as BotMessageRow, isBotChannel(platform) ? platform : null),
        fallback: 'گفتگوی شخصی بات',
      }),
      time: formatTime(latest?.created_at || thread.last_message_at || thread.last_seen_at),
      lastActivityAt: String(latest?.created_at || thread.last_message_at || thread.last_seen_at || '').trim() || null,
      unread,
      tone: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200',
      avatarText: String(relatedTitle || thread.display_name || 'ش').trim().slice(0, 1) || 'ش',
      status: target.moduleId && target.recordId ? 'مخاطب متصل' : 'اتصال‌نشده',
      platform,
      relatedModuleId: target.moduleId || undefined,
      relatedRecordId: target.recordId || undefined,
      relatedRecordTitle: relatedTitle || undefined,
      relatedScope: target.moduleId && target.recordId ? 'record' : undefined,
      relatedLabelPrefix: target.moduleId && target.recordId ? 'مخاطب مرتبط' : undefined,
      actions: ['search', 'attach', 'reply', 'forward', 'ready_text', 'activity', 'bind', 'record', 'receipt'],
    };
  });

  const events: MessagingOmniTimelineEvent[] = botDirectMessages.map((row) => {
    const threadId = String(row?.direct_thread_id || '').trim();
    const thread = botDirectThreads.find((item) => String(item.id) === threadId);
    const target = resolveBotTarget(thread || {});
    const relatedTitle = getRecordLabel(recordTitleMap, target.moduleId, target.recordId, thread?.display_name);
    const channel = isBotDirectChannel(thread?.channel_type) ? thread.channel_type : null;
    const senderIdentity = resolveBotSenderBinding(row, channel, botSenderBindingMap);
    const senderTitle = resolveBotSenderLabel(row, recordTitleMap, thread?.display_name || 'مخاطب بات', senderIdentity.binding);
    const direction = String(row?.direction || '').trim() === 'outbound' ? 'outbound' : 'inbound';
    const attachments = buildRenderableBotAttachments(row, isBotChannel(channel) ? channel : null);
    return {
      id: `live-bot-direct-${String(row?.id || `${threadId}-${row?.created_at || Math.random()}`)}`,
      sourceRow: row,
      conversationKey: `live:bot_direct:${threadId}`,
      kind: 'message' as const,
      direction,
      author: direction === 'outbound' ? 'کاربر سازمان' : senderTitle,
      text: resolveBotMessageText(row, attachments, isBotChannel(channel) ? channel : null),
      liked: channel === 'whatsapp' ? row.payload?.whatsapp_liked === true : undefined,
      time: formatTime(row?.created_at),
      status: getBotMessageLifecycleState(row).edited ? 'ویرایش شده' : (direction === 'outbound' ? 'ارسال شده' : undefined),
      replyTo: String(row?.payload?.reply_to_message_id || row?.payload?.reply_to_id || '').trim() || null,
      attachments: attachments.length ? attachments : undefined,
      avatarUrl: resolveBotSenderAvatarUrl(row),
      botSenderChannel: channel,
      botSenderChatId: direction === 'inbound' ? senderIdentity.chatId || null : null,
      botSenderDisplayName: direction === 'inbound' ? resolveBotSenderDisplayName(row) : null,
      botSenderUsername: direction === 'inbound' ? resolveBotSenderUsername(row) : null,
      botSenderPhoneNumber: direction === 'inbound' ? resolveBotSenderPhoneNumber(row) : null,
      botSenderBound: direction === 'inbound' ? Boolean(senderIdentity.binding?.target_module_id && senderIdentity.binding?.target_record_id) : true,
      relatedRecordLabel: relatedTitle || undefined,
    };
  });

  return { conversations, events };
};

export const useMessagingOmniLiveData = (options?: { enabled?:boolean;realtimeEnabled?: boolean;callsOnly?:boolean;includeCalls?:boolean;internalOnly?:boolean }) => {
  const enabled=options?.enabled!==false;
  const realtimeEnabled = enabled&&options?.realtimeEnabled !== false;
  const callsOnly=options?.callsOnly===true;
  const includeCalls=callsOnly||options?.includeCalls!==false;
  const internalOnly=options?.internalOnly===true;
  const [profile, setProfile] = useState<LiveProfile>({
    id: null,
    orgId: null,
    roleId: null,
    voipExtension: null,
    canViewAllCalls: false,
    voipRecordScope: 'own',
    voipViewConditions: { conditions_all: [], conditions_any: [] },
    canViewAllSms: false,
    canAccessAllBotGroups: false,
  });
  const [smsMessages, setSmsMessages] = useState<any[]>([]);
  const [voipCalls, setVoipCalls] = useState<any[]>([]);
  const [hasMoreSms, setHasMoreSms] = useState(false);
  const [hasMoreCalls, setHasMoreCalls] = useState(false);
  const [loadingMoreSms, setLoadingMoreSms] = useState(false);
  const [loadingMoreCalls, setLoadingMoreCalls] = useState(false);
  const [voipOperatorIdentities, setVoipOperatorIdentities] = useState<Record<string, VoipOperatorIdentity>>({});
  const [botGroups, setBotGroups] = useState<BotGroupRow[]>([]);
  const [botGroupMessages, setBotGroupMessages] = useState<BotMessageRow[]>([]);
  const [botDirectThreads, setBotDirectThreads] = useState<BotDirectThreadRow[]>([]);
  const [botDirectMessages, setBotDirectMessages] = useState<BotMessageRow[]>([]);
  const [botDirectTimelinePaging, setBotDirectTimelinePaging] = useState<Record<string, { hasMore: boolean; loading: boolean; initialized: boolean }>>({});
  const [botSenderBindings, setBotSenderBindings] = useState<BotIdentityBindingRow[]>([]);
  const [recordTitleMap, setRecordTitleMap] = useState<Record<string, string>>({});
  const [readStateKeys, setReadStateKeys] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const refreshInFlightRef = useRef(false);
  const appliedCacheKeyRef = useRef('');
  const recordTitleMapRef = useRef<Record<string, string>>({});
  const hasLoadedSnapshotRef = useRef(false);
  const hydratingRubikaMessageIdsRef = useRef<Set<string>>(new Set());
  const rubikaHydrationFailuresRef = useRef<Map<string, { attempts: number; lastAttemptAt: number }>>(new Map());
  const loggedRubikaHydrationFailuresRef = useRef<Set<string>>(new Set());
  const botDirectTimelinePagingRef = useRef<Record<string, { hasMore: boolean; loading: boolean; initialized: boolean }>>({});
  const smsPageOffsetRef = useRef(0);
  const voipPageOffsetRef = useRef(0);
  const smsPageCursorRef = useRef<CommunicationPageCursor | null>(null);
  const voipPageCursorRef = useRef<CommunicationPageCursor | null>(null);

  useEffect(() => {
    recordTitleMapRef.current = recordTitleMap;
  }, [recordTitleMap]);

  useEffect(() => {
    let disposed = false;
    void fetchSessionBootstrap(supabase).then((snapshot) => {
      if (disposed) return;
      const voipAccess = resolveVoipAccessPermissions(snapshot.permissions || null);
      const communicationsAccess = resolveCommunicationsPermissions(snapshot.permissions || null);
      const canViewAllSms = resolveCanViewAllSms(snapshot.permissions || null);
      setProfile({
        avatarUrl: snapshot.profile?.avatar_url || null,
        id: snapshot.profile?.id ? String(snapshot.profile.id) : null,
        orgId: snapshot.orgId ? String(snapshot.orgId) : null,
        roleId: snapshot.roleId ? String(snapshot.roleId) : null,
        voipExtension: snapshot.profile?.voip_extension ? String(snapshot.profile.voip_extension) : null,
        voipOperatorCode: (snapshot.profile as any)?.voip_operator_code ? String((snapshot.profile as any).voip_operator_code) : null,
        canViewAllCalls: voipAccess.canViewAllCallNotifications,
        voipRecordScope: voipAccess.recordScope,
        voipViewConditions: voipAccess.viewConditions,
        canViewAllSms,
        canAccessAllBotGroups: communicationsAccess.canAccessAllBotGroups,
        canRemoveBotDirect: communicationsAccess.canRemoveBotDirect,
        canBlockBotDirect: communicationsAccess.canBlockBotDirect,
        permissions: (snapshot.permissions || null) as PermissionMap | null,
      });
    }).catch(() => {
      if (!disposed) setLoading(false);
    });
    return () => {
      disposed = true;
    };
  }, []);

  const applyCachedSnapshot = useCallback((snapshot: MessagingOmniCacheSnapshot) => {
    setSmsMessages(snapshot.smsMessages || []);
    setVoipCalls(snapshot.voipCalls || []);
    smsPageOffsetRef.current = (snapshot.smsMessages || []).length;
    voipPageOffsetRef.current = (snapshot.voipCalls || []).length;
    smsPageCursorRef.current = getSmsPageCursor(snapshot.smsMessages || []);
    voipPageCursorRef.current = getVoipPageCursor(snapshot.voipCalls || []);
    setHasMoreSms(false);
    setHasMoreCalls(false);
    setBotGroups(snapshot.botGroups || []);
    setBotGroupMessages(snapshot.botGroupMessages || []);
    setBotDirectThreads(snapshot.botDirectThreads || []);
    setBotDirectMessages(snapshot.botDirectMessages || []);
    setBotSenderBindings(snapshot.botSenderBindings || []);
    setRecordTitleMap(snapshot.recordTitleMap || {});
    recordTitleMapRef.current = snapshot.recordTitleMap || {};
    setReadStateKeys(new Set(snapshot.readStateKeys || []));
    hasLoadedSnapshotRef.current = true;
    setLoading(false);
  }, []);

  const refresh = useCallback(async (options?: { background?: boolean }) => {
    if (!enabled||!profile.id || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const shouldShowInitialLoading = !options?.background && !hasLoadedSnapshotRef.current;
    if (shouldShowInitialLoading) setLoading(true);
    try {
      const readStatePromise = safeLiveFetch('read-states', () => fetchNotificationReadStateKeys(profile), new Set<string>())
        .then((nextReadStateKeys) => {
          setReadStateKeys(nextReadStateKeys || new Set());
          return nextReadStateKeys;
        });
      const smsPromise = ((callsOnly||internalOnly)?Promise.resolve({ rows: [], hasMore: false }):safeLiveFetch('sms', () => fetchSmsMessages(profile), { rows: [], hasMore: false }))
        .then((page) => {
          const rows = (page?.rows || []).filter((row: any) => canAccessChannelMessage(profile.permissions, 'sms', {
            direction: String(row?.direction || 'inbound'),
            moduleId: row?.module_id || null,
            recordId: row?.record_id || row?.customer_id || row?.lead_id || null,
            tags: Array.isArray(row?.tags) ? row.tags : null,
            extra: row || null,
            viewer: { userId: profile.id, roleId: profile.roleId },
          }));
          setSmsMessages(rows);
          setHasMoreSms(Boolean(page?.hasMore));
          smsPageOffsetRef.current = (page?.rows || []).length;
          smsPageCursorRef.current = getSmsPageCursor(page?.rows || []);
          return rows;
        });
      const callPromise = (includeCalls?safeLiveFetch('voip', () => fetchVoipCalls(profile), { rows: [], hasMore: false }):Promise.resolve({rows:[],hasMore:false}))
        .then(async (page) => ({
          rows: await filterVoipCallsByPermissionConditions(page?.rows || [], profile),
          hasMore: Boolean(page?.hasMore),
          sourceRows: page?.rows || [],
        }))
        .then((page) => {
          const rows = page.rows || [];
          setVoipCalls(rows);
          setHasMoreCalls(page.hasMore);
          voipPageOffsetRef.current = (page.sourceRows || []).length;
          voipPageCursorRef.current = getVoipPageCursor(page.sourceRows || []);
          return rows;
        })
      const voipOperatorIdentityPromise = callPromise
        .then((rows) => safeLiveFetch('voip-operators', () => fetchVoipOperatorIdentities(profile.orgId, rows), {} as Record<string, VoipOperatorIdentity>))
        .then((identities) => {
          setVoipOperatorIdentities(identities || {});
          return identities || {};
        });
      const botGroupPromise = ((callsOnly||internalOnly)?Promise.resolve([] as BotGroupRow[]):safeLiveFetch('bot-groups', () => fetchBotGroups(profile), [] as BotGroupRow[]))
        .then((rows) => {
          setBotGroups(rows || []);
          return rows || [];
        });
      const botDirectThreadPromise = ((callsOnly||internalOnly)?Promise.resolve([] as BotDirectThreadRow[]):safeLiveFetch('bot-direct-threads', fetchBotDirectThreads, [] as BotDirectThreadRow[]))
        .then((rows) => {
          setBotDirectThreads(rows || []);
          return rows || [];
        });
      const groupMessages = botGroupPromise.then(groups => safeLiveFetch(
        'bot-group-messages', () => fetchBotGroupMessages(groups), [] as BotMessageRow[],
      ));
      const directMessages = botDirectThreadPromise.then(threads => safeLiveFetch(
        'bot-direct-messages', () => fetchBotDirectMessages(threads), [] as BotMessageRow[],
      ));
      const [smsRows, callRows, botGroupRows, botDirectThreadRows] = await Promise.all([
        smsPromise,
        callPromise,
        botGroupPromise,
        botDirectThreadPromise,
      ]);
      await readStatePromise;
      await voipOperatorIdentityPromise;
      const [botMessageRows, botDirectMessageRows] = await Promise.all([
        groupMessages, directMessages,
      ]);
      const bindingRows = await safeLiveFetch(
        'bot-sender-bindings',
        () => fetchBotSenderBindings([...(botMessageRows || []), ...(botDirectMessageRows || [])], botGroupRows || [], botDirectThreadRows || []),
        [] as BotIdentityBindingRow[],
      );
      const labels = await safeLiveFetch('record-labels', () => fetchRecordReferenceLabels(supabase, [
          ...collectRecordReferences(smsRows || []),
          ...collectRecordReferences(callRows || []),
          ...collectBotRecordReferences(botGroupRows || []),
          ...collectBotRecordReferences(botDirectThreadRows || []),
          ...collectBotSenderRecordReferences(botMessageRows || []),
          ...collectBotSenderRecordReferences(botDirectMessageRows || []),
          ...collectBotBindingRecordReferences(bindingRows || []),
        ]), {} as Record<string, string>);
      const nextRecordTitleMap = { ...recordTitleMapRef.current, ...labels };
      recordTitleMapRef.current = nextRecordTitleMap;
      setRecordTitleMap(nextRecordTitleMap);
      setBotSenderBindings(bindingRows || []);
      setBotGroupMessages(botMessageRows || []);
      // A refreshed overview covers only the most recent messages across all threads.
      // Preserve the pages already loaded for the open thread and any realtime inserts.
      const visibleThreads = new Set(botDirectThreadRows.map(thread => thread.id));
      setBotDirectMessages(current => appendDistinctRows(
        current.filter(row => visibleThreads.has(String(row.direct_thread_id))), botDirectMessageRows || [],
      ) as BotMessageRow[]);
      // A calls-only snapshot must never replace the full messaging snapshot.
      const cacheKey = buildMessagingOmniCacheKey(profile)+(callsOnly?':calls':includeCalls?'':internalOnly?':agents':':messages');
      writeMessagingOmniCache(cacheKey, {
        fetchedAt: Date.now(),
        profile,
        smsMessages: smsRows || [],
        voipCalls: callRows || [],
        botGroups: botGroupRows || [],
        botGroupMessages: botMessageRows || [],
        botDirectThreads: botDirectThreadRows || [],
        botDirectMessages: botDirectMessageRows || [],
        botSenderBindings: bindingRows || [],
        recordTitleMap: nextRecordTitleMap,
        readStateKeys: Array.from((await readStatePromise) || []),
      });
      hasLoadedSnapshotRef.current = true;
    } finally {
      refreshInFlightRef.current = false;
      setLoading(false);
    }
  }, [profile,callsOnly,includeCalls,internalOnly,enabled]);

  useEffect(() => {
    if (!enabled||!profile.id) return;
    const cacheKey = buildMessagingOmniCacheKey(profile)+(callsOnly?':calls':includeCalls?'':internalOnly?':agents':':messages');
    const cached = readMessagingOmniCache(cacheKey);
    if (cached && appliedCacheKeyRef.current !== cacheKey) {
      appliedCacheKeyRef.current = cacheKey;
      applyCachedSnapshot(cached);
    }
    void refresh({ background: Boolean(cached) });
  }, [applyCachedSnapshot, profile, refresh,callsOnly,includeCalls,internalOnly,enabled]);

  const mergeRecordLabels = useCallback(async (rows: any[]) => {
    const labels = await safeLiveFetch(
      'more-record-labels',
      () => fetchRecordReferenceLabels(supabase, collectRecordReferences(rows || [])),
      {} as Record<string, string>,
    );
    if (Object.keys(labels || {}).length === 0) return;
    setRecordTitleMap((current) => {
      const next = { ...current, ...labels };
      recordTitleMapRef.current = next;
      return next;
    });
  }, []);

  const loadMoreSms = useCallback(async () => {
    if (!profile.id || loadingMoreSms || !hasMoreSms) return;
    setLoadingMoreSms(true);
    try {
      const page = await fetchSmsMessages(profile, {
        offset: smsPageOffsetRef.current,
        cursor: smsPageCursorRef.current,
      });
      const rows = (page.rows || []).filter((row: any) => canAccessChannelMessage(profile.permissions, 'sms', {
        direction: String(row?.direction || 'inbound'),
        moduleId: row?.module_id || null,
        recordId: row?.record_id || row?.customer_id || row?.lead_id || null,
        tags: Array.isArray(row?.tags) ? row.tags : null,
        extra: row || null,
        viewer: { userId: profile.id, roleId: profile.roleId },
      }));
      smsPageOffsetRef.current += (page.rows || []).length;
      smsPageCursorRef.current = getSmsPageCursor(page.rows || []);
      setHasMoreSms(Boolean(page.hasMore && (page.rows || []).length > 0));
      setSmsMessages((current) => appendDistinctRows(current, rows));
      await mergeRecordLabels(rows);
    } catch (error) {
      console.warn('Messaging v2 could not load older SMS messages.', error);
    } finally {
      setLoadingMoreSms(false);
    }
  }, [hasMoreSms, loadingMoreSms, mergeRecordLabels, profile]);

  const loadMoreCalls = useCallback(async () => {
    if (!profile.id || loadingMoreCalls || !hasMoreCalls) return;
    setLoadingMoreCalls(true);
    try {
      const page = await fetchVoipCalls(profile, {
        offset: voipPageOffsetRef.current,
        cursor: voipPageCursorRef.current,
      });
      const sourceRows = page.rows || [];
      const rows = await filterVoipCallsByPermissionConditions(sourceRows, profile);
      voipPageOffsetRef.current += sourceRows.length;
      voipPageCursorRef.current = getVoipPageCursor(sourceRows);
      setHasMoreCalls(Boolean(page.hasMore && sourceRows.length > 0));
      setVoipCalls((current) => appendDistinctRows(current, rows));
      await mergeRecordLabels(rows);
      const identities = await safeLiveFetch(
        'more-voip-operators',
        () => fetchVoipOperatorIdentities(profile.orgId, rows),
        {} as Record<string, VoipOperatorIdentity>,
      );
      if (Object.keys(identities).length > 0) {
        setVoipOperatorIdentities((current) => ({ ...current, ...identities }));
      }
    } catch (error) {
      console.warn('Messaging v2 could not load older calls.', error);
    } finally {
      setLoadingMoreCalls(false);
    }
  }, [hasMoreCalls, loadingMoreCalls, mergeRecordLabels, profile]);

  const appendSmsMessage = useCallback((row: any) => {
    if (String(row?.channel_type || '').trim() !== 'sms') return;
    if (profile.orgId && String(row?.org_id || '').trim() && String(row.org_id).trim() !== profile.orgId) return;
    if (!canAccessChannelMessage(profile.permissions, 'sms', {
      direction: String(row?.direction || 'inbound'),
      moduleId: row?.module_id || null,
      recordId: row?.record_id || row?.customer_id || row?.lead_id || null,
      tags: Array.isArray(row?.tags) ? row.tags : null,
      extra: row || null,
      viewer: { userId: profile.id, roleId: profile.roleId },
    })) return;
    setSmsMessages((current) => appendDistinctRows(current, [row]));
    void mergeRecordLabels([row]);
  }, [mergeRecordLabels, profile.id, profile.orgId, profile.permissions, profile.roleId]);

  const appendVoipCall = useCallback((row: any) => {
    if (profile.orgId && String(row?.org_id || '').trim() && String(row.org_id).trim() !== profile.orgId) return;
    if (!canAccessChannelMessage(profile.permissions, 'voip', {
      direction: String(row?.direction || 'incoming'),
      moduleId: row?.module_id || null,
      recordId: row?.record_id || null,
      assigneeId: row?.assignee_id || null,
      extra: row || null,
      viewer: {
        userId: profile.id,
        roleId: profile.roleId,
        voipExtension: profile.voipExtension,
        voipOperatorCode: profile.voipOperatorCode,
      },
    })) return;
    setVoipCalls((current) => appendDistinctRows(current, [row]));
    void mergeRecordLabels([row]);
  }, [mergeRecordLabels, profile.id, profile.orgId, profile.permissions, profile.roleId]);

  const appendBotDirectMessage = useCallback((row: any) => {
    if (!String(row?.direct_thread_id || '').trim()) return;
    if (profile.orgId && String(row?.org_id || '').trim() && String(row.org_id).trim() !== profile.orgId) return;
    const ch = String(row?.channel_type || '').trim().toLowerCase() === 'whatsapp' ? 'whatsapp' : 'bot_direct';
    if (!canAccessChannelMessage(profile.permissions, ch, {
      direction: String(row?.direction || 'inbound'),
      moduleId: row?.target_module_id || null,
      recordId: row?.target_record_id || row?.customer_id || row?.lead_id || null,
      extra: row || null,
      viewer: { userId: profile.id, roleId: profile.roleId },
    })) return;
    setBotDirectMessages((current) => appendDistinctRows(current, [row]) as BotMessageRow[]);
  }, [profile.id, profile.orgId, profile.permissions, profile.roleId]);

  const setBotDirectTimelinePagingState = useCallback((threadId: string, patch: Partial<{ hasMore: boolean; loading: boolean; initialized: boolean }>) => {
    const normalizedThreadId = String(threadId || '').trim();
    if (!normalizedThreadId) return;
    const previous = botDirectTimelinePagingRef.current[normalizedThreadId] || { hasMore: false, loading: false, initialized: false };
    const next = { ...previous, ...patch };
    botDirectTimelinePagingRef.current = { ...botDirectTimelinePagingRef.current, [normalizedThreadId]: next };
    setBotDirectTimelinePaging(botDirectTimelinePagingRef.current);
  }, []);

  const fetchBotDirectTimelinePage = useCallback(async (threadId: string, beforeCreatedAt?: string | null) => {
    const normalizedThreadId = String(threadId || '').trim();
    if (!normalizedThreadId || !profile.orgId) return { rows: [] as BotMessageRow[], hasMore: false };
    let query = supabase
      .from('counterparty_bot_direct_messages')
      .select('id,org_id,direct_thread_id,direction,message_type,chat_id,channel_type,content_text,file_url,file_name,mime_type,payload,created_by,created_at')
      .eq('org_id', profile.orgId)
      .eq('direct_thread_id', normalizedThreadId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(BOT_DIRECT_TIMELINE_PAGE_SIZE + 1);
    const before = String(beforeCreatedAt || '').trim();
    if (before) query = query.lt('created_at', before);
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data || []) as BotMessageRow[];
    return {
      rows: rows.slice(0, BOT_DIRECT_TIMELINE_PAGE_SIZE).reverse(),
      hasMore: rows.length > BOT_DIRECT_TIMELINE_PAGE_SIZE,
    };
  }, [profile.orgId]);

  const ensureBotDirectThreadTimeline = useCallback(async (threadId: string, force = false) => {
    const normalizedThreadId = String(threadId || '').trim();
    const current = botDirectTimelinePagingRef.current[normalizedThreadId];
    if (!normalizedThreadId || (!force && current?.initialized) || current?.loading) return;
    setBotDirectTimelinePagingState(normalizedThreadId, { loading: true });
    try {
      const page = await fetchBotDirectTimelinePage(normalizedThreadId);
      setBotDirectMessages((rows) => appendDistinctRows(rows, page.rows) as BotMessageRow[]);
      setBotDirectTimelinePagingState(normalizedThreadId, { initialized: true, hasMore: page.hasMore, loading: false });
    } catch (error) {
      setBotDirectTimelinePagingState(normalizedThreadId, { initialized: true, hasMore: false, loading: false });
      console.warn('Messaging v2 could not load the direct bot timeline.', error);
    }
  }, [fetchBotDirectTimelinePage, setBotDirectTimelinePagingState]);

  const loadMoreBotDirectThread = useCallback(async (threadId: string) => {
    const normalizedThreadId = String(threadId || '').trim();
    const current = botDirectTimelinePagingRef.current[normalizedThreadId];
    if (!normalizedThreadId || !current?.initialized || current.loading || !current.hasMore) return;
    const threadRows = botDirectMessages
      .filter((row) => String(row?.direct_thread_id || '').trim() === normalizedThreadId)
      .sort((left, right) => new Date(left?.created_at || 0).getTime() - new Date(right?.created_at || 0).getTime());
    const oldestCreatedAt = String(threadRows[0]?.created_at || '').trim();
    if (!oldestCreatedAt) return;
    setBotDirectTimelinePagingState(normalizedThreadId, { loading: true });
    try {
      const page = await fetchBotDirectTimelinePage(normalizedThreadId, oldestCreatedAt);
      setBotDirectMessages((rows) => appendDistinctRows(rows, page.rows) as BotMessageRow[]);
      setBotDirectTimelinePagingState(normalizedThreadId, { hasMore: page.hasMore, loading: false });
    } catch (error) {
      setBotDirectTimelinePagingState(normalizedThreadId, { loading: false });
      console.warn('Messaging v2 could not load older direct bot messages.', error);
    }
  }, [botDirectMessages, fetchBotDirectTimelinePage, setBotDirectTimelinePagingState]);

  const hydrateBotGroupMessageMedia = useCallback(async (rows: BotMessageRow[], groups: BotGroupRow[]) => {
    const groupById = new Map((groups || []).map((group) => [String(group?.id || '').trim(), group] as const));
    const pendingRows = (rows || [])
      .filter((row) => {
        const rowId = String(row?.id || '').trim();
        if (!rowId || hydratingRubikaMessageIdsRef.current.has(rowId)) return false;
        return shouldHydrateBotMessageMedia(row, groupById, rubikaHydrationFailuresRef.current.get(rowId) || null);
      })
      .slice(0, RUBIKA_MEDIA_AUTO_HYDRATION_BATCH_SIZE);
    if (pendingRows.length === 0) return;

    const connectionIdsByChannel = new Map<BotChannel, string>();

    for (const row of pendingRows) {
      const rowId = String(row?.id || '').trim();
      const group = groupById.get(String(row?.bot_group_id || '').trim());
      const channel = String(group?.channel_type || '').trim();
      if (!isBotChannel(channel)) continue;
      const botChannel = channel as BotChannel;
      const mediaItems = collectBotMediaFileItems(row, botChannel);
      if (!rowId || mediaItems.length === 0) continue;
      hydratingRubikaMessageIdsRef.current.add(rowId);
      try {
        let connectionId = connectionIdsByChannel.get(botChannel);
        if (!connectionId) {
          const activeConnection = await getActiveChannelSettings(botChannel);
          connectionId = String(activeConnection?.id || '').trim();
          if (connectionId) connectionIdsByChannel.set(botChannel, connectionId);
        }
        if (!connectionId) continue;
        const importedAttachments: Array<Record<string, any>> = [];
        for (const mediaItem of mediaItems) {
          const { data, error } = await supabase.functions.invoke('bot-admin', {
            body: {
              action: 'import_bot_file',
              channel: botChannel,
              connectionId,
              messageId: rowId,
              messageTable: 'counterparty_bot_messages',
              fileId: mediaItem.fileId,
              fileName: mediaItem.fileName || String(row?.file_name || '').trim() || undefined,
            },
          });
          if (error) throw error;
          if (!data?.success || !String(data?.file_url || '').trim()) {
            const nextError = new Error(String(data?.message || 'بازیابی فایل پیام‌رسان ناموفق بود.'));
            (nextError as any).retryable = data?.retryable === true;
            (nextError as any).details = data?.details || null;
            throw nextError;
          }
          importedAttachments.push({
            url: String(data?.file_url || '').trim(),
            name: String(data?.file_name || mediaItem.fileName || row?.file_name || 'فایل').trim() || 'فایل',
            mime_type: String(data?.mime_type || row?.mime_type || '').trim() || null,
            file_type: String(data?.detected_kind || mediaItem.fileType || row?.message_type || 'file').trim() || 'file',
            media_file_id: mediaItem.fileId,
          });
        }
        setBotGroupMessages((prev) => prev.map((item) => {
          if (String(item?.id || '').trim() !== rowId) return item;
          const payload = item?.payload && typeof item.payload === 'object' ? item.payload : {};
          const existingAttachments = Array.isArray((payload as any)?.attachments) ? (payload as any).attachments : [];
          const mergedByKey = new Map<string, Record<string, any>>();
          [...existingAttachments, ...importedAttachments].forEach((attachment: any) => {
            const key = String(attachment?.media_file_id || attachment?.url || attachment?.name || '').trim();
            if (!key) return;
            const existing = mergedByKey.get(key) || {};
            mergedByKey.set(key, {
              ...existing,
              ...attachment,
              url: String(attachment?.url || existing?.url || '').trim(),
            });
          });
          const mergedAttachments = Array.from(mergedByKey.values());
          const primaryAttachment = importedAttachments[0] || mergedAttachments[0] || null;
          return {
            ...item,
            file_url: String(primaryAttachment?.url || item.file_url || '').trim() || null,
            file_name: String(primaryAttachment?.name || item.file_name || '').trim() || null,
            mime_type: String(primaryAttachment?.mime_type || item.mime_type || '').trim() || null,
            payload: {
              ...payload,
              media_import_status: 'succeeded',
              media_stored: true,
              attachments: mergedAttachments,
            },
          };
        }));
        rubikaHydrationFailuresRef.current.delete(rowId);
        loggedRubikaHydrationFailuresRef.current.delete(rowId);
      } catch (error) {
        const previousAttempts = rubikaHydrationFailuresRef.current.get(rowId)?.attempts || 0;
        const retryable = (error as { retryable?: boolean } | null)?.retryable === true;
        rubikaHydrationFailuresRef.current.set(rowId, {
          attempts: retryable ? Math.max(previousAttempts, 1) : Math.max(previousAttempts + 1, RUBIKA_MEDIA_HYDRATION_MAX_FAILURES),
          lastAttemptAt: Date.now(),
        });
        if (!loggedRubikaHydrationFailuresRef.current.has(rowId)) {
          loggedRubikaHydrationFailuresRef.current.add(rowId);
          console.info('Messaging v2 skipped bot media hydration after controlled failure.', {
            channel,
            messageId: rowId,
            fileIds: mediaItems.map((item) => item.fileId),
            error: String((error as any)?.message || error || 'unknown_error'),
            details: (error as any)?.details || null,
          });
        }
      } finally {
        hydratingRubikaMessageIdsRef.current.delete(rowId);
      }
    }
  }, []);

  const hydrateBotDirectMessageMedia = useCallback(async (rows: BotMessageRow[], threads: BotDirectThreadRow[]) => {
    const threadById = new Map((threads || []).map((thread) => [String(thread?.id || '').trim(), thread] as const));
    const pendingRows = (rows || [])
      .filter((row) => {
        const rowId = String(row?.id || '').trim();
        if (!rowId || hydratingRubikaMessageIdsRef.current.has(rowId)) return false;
        return shouldHydrateBotDirectMessageMedia(row, threadById, rubikaHydrationFailuresRef.current.get(rowId) || null);
      })
      .slice(0, RUBIKA_MEDIA_AUTO_HYDRATION_BATCH_SIZE);
    if (pendingRows.length === 0) return;

    const connectionIdsByChannel = new Map<BotChannel, string>();

    for (const row of pendingRows) {
      const rowId = String(row?.id || '').trim();
      const thread = threadById.get(String(row?.direct_thread_id || '').trim());
      const channel = String(thread?.channel_type || '').trim();
      if (!isBotChannel(channel)) continue;
      const botChannel = channel as BotChannel;
      const mediaItems = collectBotMediaFileItems(row, botChannel);
      if (!rowId || mediaItems.length === 0) continue;
      hydratingRubikaMessageIdsRef.current.add(rowId);
      try {
        let connectionId = connectionIdsByChannel.get(botChannel);
        if (!connectionId) {
          const activeConnection = await getActiveChannelSettings(botChannel);
          connectionId = String(activeConnection?.id || '').trim();
          if (connectionId) connectionIdsByChannel.set(botChannel, connectionId);
        }
        if (!connectionId) continue;
        const importedAttachments: Array<Record<string, any>> = [];
        for (const mediaItem of mediaItems) {
          const { data, error } = await supabase.functions.invoke('bot-admin', {
            body: {
              action: 'import_bot_file',
              channel: botChannel,
              connectionId,
              messageId: rowId,
              messageTable: 'counterparty_bot_direct_messages',
              fileId: mediaItem.fileId,
              fileName: mediaItem.fileName || String(row?.file_name || '').trim() || undefined,
            },
          });
          if (error) throw error;
          if (!data?.success || !String(data?.file_url || '').trim()) {
            const nextError = new Error(String(data?.message || 'بازیابی فایل پیام‌رسان ناموفق بود.'));
            (nextError as any).retryable = data?.retryable === true;
            (nextError as any).details = data?.details || null;
            throw nextError;
          }
          importedAttachments.push({
            url: String(data?.file_url || '').trim(),
            name: String(data?.file_name || mediaItem.fileName || row?.file_name || 'فایل').trim() || 'فایل',
            mime_type: String(data?.mime_type || row?.mime_type || '').trim() || null,
            file_type: String(data?.detected_kind || mediaItem.fileType || row?.message_type || 'file').trim() || 'file',
            media_file_id: mediaItem.fileId,
          });
        }
        setBotDirectMessages((prev) => prev.map((item) => {
          if (String(item?.id || '').trim() !== rowId) return item;
          const payload = item?.payload && typeof item.payload === 'object' ? item.payload : {};
          const existingAttachments = Array.isArray((payload as any)?.attachments) ? (payload as any).attachments : [];
          const mergedByKey = new Map<string, Record<string, any>>();
          [...existingAttachments, ...importedAttachments].forEach((attachment: any) => {
            const key = String(attachment?.media_file_id || attachment?.url || attachment?.name || '').trim();
            if (!key) return;
            const existing = mergedByKey.get(key) || {};
            mergedByKey.set(key, {
              ...existing,
              ...attachment,
              url: String(attachment?.url || existing?.url || '').trim(),
            });
          });
          const mergedAttachments = Array.from(mergedByKey.values());
          const primaryAttachment = importedAttachments[0] || mergedAttachments[0] || null;
          return {
            ...item,
            file_url: String(primaryAttachment?.url || item.file_url || '').trim() || null,
            file_name: String(primaryAttachment?.name || item.file_name || '').trim() || null,
            mime_type: String(primaryAttachment?.mime_type || item.mime_type || '').trim() || null,
            payload: {
              ...payload,
              media_import_status: 'succeeded',
              media_stored: true,
              attachments: mergedAttachments,
            },
          };
        }));
        rubikaHydrationFailuresRef.current.delete(rowId);
        loggedRubikaHydrationFailuresRef.current.delete(rowId);
      } catch (error) {
        const previousAttempts = rubikaHydrationFailuresRef.current.get(rowId)?.attempts || 0;
        const retryable = (error as { retryable?: boolean } | null)?.retryable === true;
        rubikaHydrationFailuresRef.current.set(rowId, {
          attempts: retryable ? Math.max(previousAttempts, 1) : Math.max(previousAttempts + 1, RUBIKA_MEDIA_HYDRATION_MAX_FAILURES),
          lastAttemptAt: Date.now(),
        });
        if (!loggedRubikaHydrationFailuresRef.current.has(rowId)) {
          loggedRubikaHydrationFailuresRef.current.add(rowId);
          console.info('Messaging v2 skipped bot direct media hydration after controlled failure.', {
            channel,
            messageId: rowId,
            fileIds: mediaItems.map((item) => item.fileId),
            error: String((error as any)?.message || error || 'unknown_error'),
            details: (error as any)?.details || null,
          });
        }
      } finally {
        hydratingRubikaMessageIdsRef.current.delete(rowId);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled||!profile.id || botGroupMessages.length === 0 || botGroups.length === 0) return;
    void hydrateBotGroupMessageMedia(botGroupMessages, botGroups).catch((error) => {
      if (isAbortLikeError(error)) return;
      console.warn('Messaging v2 bot media hydration failed.', error);
    });
  }, [botGroupMessages, botGroups, hydrateBotGroupMessageMedia, profile.id,enabled]);

  useEffect(() => {
    if (!enabled||!profile.id || botDirectMessages.length === 0 || botDirectThreads.length === 0) return;
    void hydrateBotDirectMessageMedia(botDirectMessages, botDirectThreads).catch((error) => {
      if (isAbortLikeError(error)) return;
      console.warn('Messaging v2 bot direct media hydration failed.', error);
    });
  }, [botDirectMessages, botDirectThreads, hydrateBotDirectMessageMedia, profile.id,enabled]);

  useEffect(() => {
    if (!realtimeEnabled || !profile.id || !profile.orgId) return;
    const filter = `org_id=eq.${profile.orgId}`;
    let channel: RealtimeChannel | null = supabase
      .channel(`messaging-v2-live-${profile.orgId}-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'outbound_messages', filter }, (payload: any) => {
        const row = payload?.new || payload?.old || {};
        if (String(row?.channel_type || '').trim() === 'sms') {
          if (payload?.eventType === 'INSERT' && payload?.new) appendSmsMessage(payload.new);
          void refresh({ background: true });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'voip_call_logs', filter }, (payload: any) => {
        if (callsOnly && payload?.eventType === 'INSERT' && payload?.new) appendVoipCall(payload.new);
        void refresh({ background: true });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'counterparty_bot_groups', filter }, () => {
        void refresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'counterparty_bot_messages', filter }, () => {
        void refresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'counterparty_bot_direct_threads', filter }, () => {
        void refresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bot_chat_identity_bindings', filter }, () => {
        void refresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'counterparty_bot_direct_messages', filter }, (payload: any) => {
        if (payload?.eventType === 'INSERT' && payload?.new) appendBotDirectMessage(payload.new);
        void refresh({ background: true });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notification_read_states', filter }, (payload: any) => {
        const row = payload?.new || payload?.old || {};
        if (String(row?.user_id || '').trim() === profile.id) void refresh();
      })
      .subscribe();

    return () => {
      if (channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
    };
  }, [appendBotDirectMessage, appendSmsMessage, appendVoipCall, callsOnly, profile.id, profile.orgId, profile.voipExtension, realtimeEnabled, refresh]);

  return useMemo(() => {
    const smsModels = buildSmsLiveModels(smsMessages, recordTitleMap, readStateKeys);
    const voipModels = buildVoipLiveModels(voipCalls, recordTitleMap, readStateKeys, voipOperatorIdentities);
    const botGroupModels = buildBotGroupLiveModels(botGroups, botGroupMessages, recordTitleMap, readStateKeys, botSenderBindings);
    const botDirectModels = buildBotDirectLiveModels(botDirectThreads, botDirectMessages, recordTitleMap, readStateKeys, botSenderBindings);
    return {
      loading,
      hasLiveSms: smsModels.conversations.length > 0,
      hasLiveCalls: voipModels.conversations.length > 0,
      hasLiveBotGroups: botGroupModels.conversations.length > 0,
      hasLiveBotDirect: botDirectModels.conversations.length > 0,
      conversations: [...botGroupModels.conversations, ...botDirectModels.conversations, ...smsModels.conversations, ...voipModels.conversations],
      events: [...botGroupModels.events, ...botDirectModels.events, ...smsModels.events, ...voipModels.events],
      botGroups,
      botDirectThreads,
      botSenderBindings,
      refresh,
      hasMoreSms,
      hasMoreCalls,
      loadingMoreSms,
      loadingMoreCalls,
      loadMoreSms,
      loadMoreCalls,
      appendSmsMessage,
      appendVoipCall,
      appendBotDirectMessage,
      ensureBotDirectThreadTimeline,
      loadMoreBotDirectThread,
      botDirectTimelinePaging,
      profile,
      liveSummary: [
        botGroupModels.conversations.length ? `${toPersianNumber(botGroupModels.conversations.length)} گروه بات` : '',
        botDirectModels.conversations.length ? `${toPersianNumber(botDirectModels.conversations.length)} گفتگوی شخصی بات` : '',
        smsModels.conversations.length ? `${toPersianNumber(smsModels.conversations.length)} گفتگوی پیامکی` : '',
        voipModels.conversations.length ? `${toPersianNumber(voipModels.conversations.length)} گفتگوی تماس` : '',
      ].filter(Boolean).join('، '),
      getModuleLabel,
    };
  }, [appendBotDirectMessage, appendSmsMessage, appendVoipCall, botDirectMessages, botDirectThreads, botDirectTimelinePaging, botGroupMessages, botGroups, botSenderBindings, ensureBotDirectThreadTimeline, hasMoreCalls, hasMoreSms, loadMoreBotDirectThread, loadMoreCalls, loadMoreSms, loading, loadingMoreCalls, loadingMoreSms, profile, readStateKeys, recordTitleMap, refresh, smsMessages, voipCalls, voipOperatorIdentities]);
};
