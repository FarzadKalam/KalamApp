import React from 'react';
import { App, Tag, Tooltip } from 'antd';
import ProfileAvatar from '../common/ProfileAvatar';
import VoipRecordingPlayer from '../notifications/VoipRecordingPlayer';
import MessageAttachmentGallery from './MessageAttachmentGallery';
import ReadReceiptTicks from './ReadReceiptTicks';
import { likeReceiptMapFromBox, readReceiptMapFromBox } from '../../utils/messageReceipts';
import type { MessageSharedContent } from '../../utils/messageSharedContent';
import { isBotDirectChannel, type BotDirectChannel } from '../../utils/botPlatform';
import { collectBotMessageMediaFileRefs } from '../../utils/messageAttachments';
import { CheckCircleOutlined,ClockCircleOutlined,CopyOutlined,DeleteOutlined,EditOutlined,FileAddOutlined,InfoCircleOutlined,LikeFilled,LikeOutlined,LinkOutlined,PhoneOutlined,ReloadOutlined,RollbackOutlined,SendOutlined,UserAddOutlined } from '@ant-design/icons';
type AttachmentKind = 'image' | 'file' | 'video' | 'audio' | 'voice';
export type TimelineEventDisplay = {
  id: string;
  conversationKey: string;
  sourceRow?: any;
  kind: string;
  direction: 'inbound' | 'outbound' | 'system';
  author: string;
  text: string;
  copyText?: string;
  textPrefix?: string;
  bodyHint?: string;
  attachmentsBeforeText?: boolean;
  time: string;
  status?: string;
  attachments?: Array<{ name: string; kind: AttachmentKind; url?: string | null; mimeType?: string | null; thumbnailUrl?: string | null; sizeBytes?: number | null; sharedContent?:MessageSharedContent|null }>;
  mentionUsers?: string[];
  mentionRoles?: string[];
  avatarUrl?: string | null;
  avatarFallback?: React.ReactNode;
  avatarTone?: string | null;
  isAiAuthor?: boolean;
  botSenderChannel?: BotDirectChannel | null;
  botSenderChatId?: string | null;
  botSenderDisplayName?: string | null;
  botSenderUsername?: string | null;
  botSenderPhoneNumber?: string | null;
  botSenderBound?: boolean;
  unread?: boolean;
  liked?: boolean;
  seenAt?: string;
  replyTo?: string | null;
  replyPreviewAuthor?: string | null;
  replyPreviewText?: string | null;
  replyPreviewAttachments?: Array<{ name: string; kind: AttachmentKind; url?: string | null; mimeType?: string | null; thumbnailUrl?: string | null; sizeBytes?: number | null }>;
  relatedRecordLabel?: string;
  callDirection?: 'incoming' | 'outgoing';
  caller?: string;
  responder?: string;
  callType?: string;
  relatedModuleId?: string | null;
  relatedRecordId?: string | null;
  edited?: boolean;
};

type ConversationDisplay = { channel:string; avatarText:string; tone:string; avatarUrl?:string|null; relatedModuleId?:string; relatedRecordId?:string; actions:readonly string[] };

export const buildRecordHref = (moduleId?: string | null, recordId?: string | null) => {
  const moduleKey = String(moduleId || '').trim();
  const id = String(recordId || '').trim();
  return moduleKey && id ? `/${moduleKey}/${id}` : '';
};

const MediaAttachmentPreview: React.FC<{ attachments: TimelineEventDisplay['attachments']; call?: boolean; inverse?: boolean; onRefreshSharedContent?:()=>Promise<void> }> = ({ attachments = [], call = false, inverse = false, onRefreshSharedContent }) => (
  <MessageAttachmentGallery
    call={call}
    inverse={inverse}
    onRefreshSharedContent={onRefreshSharedContent}
    attachments={(attachments || []).map((attachment) => ({
      ...attachment,
      name: attachment.name,
      url: attachment.url || '',
      mimeType: attachment.mimeType || null,
      fileType: attachment.kind,
    }))}
  />
);

const URL_PATTERN = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

const isBrokenRubikaStorageUrl = (url: string) =>
  /https?:\/\/botapi\.rubika\.ir\/storage\/v1\/object\/public\//i.test(String(url || '').trim());

const isRubikaTemporaryDownloadUrl = (url: string) =>
  /https?:\/\/messenger[^/]*\.rubika\.ir\/download\/?\?/i.test(String(url || '').trim());

export const isProviderTemporaryDownloadUrl = (channel: string | null | undefined, url: string) => {
  const value = String(url || '').trim();
  if (!value) return false;
  const normalizedChannel = String(channel || '').trim();
  if (normalizedChannel === 'rubika') return isRubikaTemporaryDownloadUrl(value) || isBrokenRubikaStorageUrl(value);
  if (normalizedChannel === 'telegram' || normalizedChannel === 'bale') {
    return /\/file\/bot/i.test(value) || /api\.telegram\.org/i.test(value) || /tapi\.bale\.ai/i.test(value);
  }
  return false;
};

const hasRetryableBotMedia = (item: TimelineEventDisplay) => {
  const channel = String(item.botSenderChannel || item.sourceRow?.channel_type || '').trim();
  if (!isBotDirectChannel(channel)) return false;
  const refs = collectBotMessageMediaFileRefs(item.sourceRow);
  const payload = item.sourceRow?.payload && typeof item.sourceRow.payload === 'object' ? item.sourceRow.payload : {};
  const markedRetryable = payload?.media_import_status === 'failed' && payload?.media_import_retryable !== false;
  return refs.some((ref) => {
    const url = String(ref.url || '').trim();
    return ref.fileId && (!url || markedRetryable || isProviderTemporaryDownloadUrl(channel, url));
  });
};

const LinkifiedText: React.FC<{ text: string; inverse?: boolean }> = ({ text, inverse = false }) => {
  const value = String(text || '');
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  value.replace(URL_PATTERN, (match, _url, offset) => {
    if (offset > lastIndex) parts.push(value.slice(lastIndex, offset));
    const href = match.startsWith('http') ? match : `https://${match}`;
    parts.push(
      <a
        key={`${match}-${offset}`}
        href={href}
        target="_blank"
        rel="noreferrer"
        className={`break-all font-semibold underline decoration-dotted underline-offset-4 ${
          inverse
            ? 'text-white decoration-white/55 hover:text-white/90'
            : 'text-[rgb(var(--brand-700-rgb))] dark:text-[rgb(var(--brand-300-rgb))]'
        }`}
      >
        {match}
      </a>,
    );
    lastIndex = offset + match.length;
    return match;
  });
  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  return <>{parts}</>;
};

export const TimelineIconButton: React.FC<{
  title: string;
  icon: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  activeTone?: 'default' | 'like';
  inverse?: boolean;
  danger?: boolean;
  disabled?: boolean;
  badge?: React.ReactNode;
}> = ({ title, icon, onClick, active = false, activeTone = 'default', inverse = false, danger = false, disabled = false, badge }) => (
  <Tooltip title={title}>
    <button
      type="button"
      aria-label={title}
      className={`inline-flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 transition disabled:cursor-not-allowed disabled:opacity-45 ${
        active
          ? activeTone === 'like'
            ? inverse
              ? 'bg-transparent text-rose-200 drop-shadow-[0_0_5px_rgba(255,228,230,0.85)]'
              : 'bg-transparent text-rose-500 drop-shadow-[0_0_4px_rgba(244,63,94,0.65)] dark:text-rose-400'
            : inverse
              ? 'bg-white/24 text-white shadow-sm'
              : 'bg-[rgba(var(--brand-500-rgb),0.12)] text-[rgb(var(--brand-700-rgb))] dark:bg-[rgba(var(--brand-300-rgb),0.12)] dark:text-[rgb(var(--brand-200-rgb))]'
          : danger
            ? inverse
              ? 'text-rose-100 hover:bg-rose-400/20 hover:text-white'
              : 'text-rose-500 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-300 dark:hover:bg-rose-400/15 dark:hover:text-rose-100'
            : inverse
              ? 'text-white/90 hover:bg-white/12 hover:text-white'
              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-650 dark:hover:bg-white/[0.08] dark:hover:text-slate-100'
      }`}
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
      {badge}
    </button>
  </Tooltip>
);

const BOT_SENDER_AVATAR_TONES = [
  'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
  'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200',
  'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200',
  'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
  'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-200',
];

const getBotSenderAvatarTone = (identityKey?: string | null) => {
  const key = String(identityKey || '').trim();
  if (!key) return '';
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = ((hash << 5) - hash + key.charCodeAt(index)) | 0;
  }
  return BOT_SENDER_AVATAR_TONES[Math.abs(hash) % BOT_SENDER_AVATAR_TONES.length];
};

export type TimelineEventCardProps<TEvent extends TimelineEventDisplay> = {
  children?: React.ReactNode;
  headerExtra?: React.ReactNode;
  canLike?: boolean;
  likeTitle?: string;
  bindSender?: boolean;
  senderBindingTitle?: string;
  allowRetryMedia?: boolean;
  item: TEvent;
  activeConversation: ConversationDisplay;
  unread?: boolean;
  onReply?: (item: TEvent) => void;
  onForward?: (item: TEvent) => void;
  onCreateActivity?: (item: TEvent) => void;
  onToggleLike?: (item: TEvent) => void;
  onShowReceipts?: (item: TEvent) => void;
  onBindBotSender?: (item: TEvent) => void;
  onBindVoipOperator?: (item: TEvent) => void;
  onRetryBotMedia?: (item: TEvent) => void;
  retryingMedia?: boolean;
  canDelete?: boolean;
  deleting?: boolean;
  onDelete?: (item: TEvent) => void;
  canEdit?: boolean;
  editing?: boolean;
  onEdit?: (item: TEvent) => void;
  onRefreshMedia?: () => Promise<void>;
};

const TimelineEventCard = <TEvent extends TimelineEventDisplay,> ({ item, activeConversation, unread = false, onReply, onForward, onCreateActivity, onToggleLike, onShowReceipts, onBindBotSender, onBindVoipOperator, onRetryBotMedia, retryingMedia = false, canDelete = false, deleting = false, onDelete, canEdit = false, editing = false, onEdit, children, headerExtra, canLike = true, likeTitle, bindSender, senderBindingTitle, allowRetryMedia, onRefreshMedia }: TimelineEventCardProps<TEvent>) => {
  const { message } = App.useApp();
  const outgoing = item.direction === 'outbound';
  const likeCount = Object.keys(likeReceiptMapFromBox(item.sourceRow?.metadata)).length;
  const hasLikes = likeCount > 0;
  const isCall = item.kind === 'call';
  const isInternal = activeConversation.channel === 'internal' || activeConversation.channel === 'agent';
  const showStatusBadge = Boolean(item.status && (isCall || (item.kind === 'sms' && outgoing)));
  const avatarFallback = item.avatarFallback ?? (String(item.author || activeConversation.avatarText || 'ک').trim().slice(0, 1) || 'ک');
  const botAvatarIdentityKey = String(item.botSenderChatId || item.author || item.sourceRow?.id || '').trim();
  const avatarTone = item.avatarTone
    || (!outgoing && (activeConversation.channel === 'bot_group' || activeConversation.channel === 'bot_direct')
      ? getBotSenderAvatarTone(botAvatarIdentityKey) || activeConversation.tone
      : activeConversation.tone);
  const authorTextClassName = outgoing
    ? 'truncate text-xs font-bold text-white'
    : 'truncate text-xs font-bold text-slate-800 dark:text-slate-100';
  const timeTextClassName = outgoing
    ? 'text-[10px] text-white/86'
    : 'text-[10px] text-slate-400';
  const statusClassName = outgoing
    ? 'inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200/85 bg-emerald-200/12 px-2 py-0.5 text-[10px] font-bold text-emerald-50 shadow-[0_1px_4px_rgba(0,0,0,0.14)] transition hover:bg-emerald-200/18 hover:text-white'
    : 'inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 dark:bg-white/[0.06] dark:text-slate-300 dark:hover:bg-white/[0.10]';
  const replyPreviewClassName = outgoing
    ? 'mt-2 w-full rounded-2xl border border-white/45 border-r-4 bg-transparent px-3 py-2 text-right text-[11px] text-white/86 transition hover:bg-white/10'
    : 'mt-2 w-full rounded-2xl border-r-4 border-[rgb(var(--brand-500-rgb))] bg-white/56 px-3 py-2 text-right text-[11px] text-slate-500 transition hover:bg-white/78 dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.07]';
  const replyPreviewAuthorClassName = outgoing
    ? 'mb-0.5 block font-bold text-white'
    : 'mb-0.5 block font-bold text-slate-700 dark:text-slate-100';
  const bodyTextClassName = outgoing
    ? 'mt-2 whitespace-pre-wrap break-words text-[12.5px] leading-6 text-white [overflow-wrap:anywhere]'
    : 'mt-2 whitespace-pre-wrap break-words text-[12.5px] leading-6 text-slate-700 [overflow-wrap:anywhere] dark:text-slate-100';
  const actionRowClassName = outgoing
    ? 'mt-1 flex flex-wrap items-center gap-0 md:gap-1 text-[11px] text-white/68'
    : 'mt-1 flex flex-wrap items-center gap-0 md:gap-1 text-[11px] text-slate-400';
  const outgoingUserMentionClassName = '!border-cyan-100/75 !bg-cyan-100/10 !text-cyan-50';
  const outgoingRoleMentionClassName = '!border-violet-100/75 !bg-violet-100/10 !text-violet-50';
  const relatedRecordPrefixClassName = outgoing
    ? 'text-white/70'
    : 'text-slate-500 dark:text-slate-400';
  const relatedRecordTextClassName = outgoing
    ? 'text-sky-50 underline decoration-sky-100/55 underline-offset-4 hover:text-white hover:decoration-white'
    : 'text-[rgb(var(--brand-700-rgb))] underline decoration-dotted decoration-[rgba(var(--brand-500-rgb),0.55)] underline-offset-4 hover:text-[rgb(var(--brand-800-rgb))] dark:text-[rgb(var(--brand-300-rgb))] dark:hover:text-[rgb(var(--brand-200-rgb))]';
  const canRetryBotMedia = allowRetryMedia ?? ((activeConversation.channel === 'bot_group' || activeConversation.channel === 'bot_direct') && hasRetryableBotMedia(item));
  const canOpenBotSenderBinding = !outgoing
    && (bindSender ?? ((activeConversation.channel === 'bot_group' || activeConversation.channel === 'bot_direct') && Boolean(item.botSenderChatId)));
  const botSenderBindingTitle = senderBindingTitle || (item.botSenderBound ? 'ویرایش اتصال فرستنده' : 'اتصال فرستنده به مخاطب');
  const canBindVoipOperator = isCall
    && !String(item.sourceRow?.assignee_id || '').trim()
    && Boolean(
      String(item.sourceRow?.extension || '').trim()
      || String(item.sourceRow?.operator_code || '').trim()
      || String(item.sourceRow?.provider_operator_id || '').trim(),
    );
  const showRelatedRecordLink = Boolean(item.relatedRecordLabel && activeConversation.channel !== 'bot_group' && activeConversation.channel !== 'bot_direct');
  const isEdited = Boolean(
    item.edited
    || item.sourceRow?.is_edited
    || item.sourceRow?.edited_at
    || item.sourceRow?.payload?.is_edited
    || item.sourceRow?.payload?.edited_at
    || item.sourceRow?.payload?.message_edited,
  );
  const relatedRecordHref = showRelatedRecordLink
    ? buildRecordHref(
      item.relatedModuleId || item.sourceRow?.module_id || item.sourceRow?.related_module_id || activeConversation.relatedModuleId,
      item.relatedRecordId || item.sourceRow?.record_id || item.sourceRow?.related_record_id || activeConversation.relatedRecordId,
    )
    : '';
  const copyMessageText = async () => {
    const text = item.copyText !== undefined ? item.copyText : String(item.text || '').trim() || (item.attachments || []).map(attachment => attachment.url || attachment.name).filter(Boolean).join('\n');
    if (!text) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      message.success('متن پیام کپی شد.');
    } catch {
      message.error('کپی متن پیام ناموفق بود.');
    }
  };
  if (item.direction === 'system' && item.sourceRow?.metadata?.chat_group_event) {
    return (
      <div
        id={`timeline-event-${item.id}`}
        data-source-id={String(item.sourceRow?.id || '') || undefined}
        className="flex justify-center py-1"
      >
        <div className="inline-flex max-w-[90%] flex-wrap items-center justify-center gap-1.5 rounded-full border border-slate-200/70 bg-slate-100/90 px-3 py-1 text-center text-[11px] font-semibold text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.06] dark:text-slate-300">
          <InfoCircleOutlined className="text-[11px] text-slate-400" />
          <span>{item.text}</span>
          {item.time ? <span className="text-[9.5px] font-normal text-slate-400">{item.time}</span> : null}
        </div>
      </div>
    );
  }
  return (
    <div id={`timeline-event-${item.id}`} data-source-id={String(item.sourceRow?.id || '') || undefined} className={`animate-[messaging-v2-message-enter_240ms_ease-out] flex ${outgoing ? 'justify-start' : 'justify-end'}`}>
      <div
        className={`relative max-w-[min(680px,88%)] rounded-3xl px-3 py-2.5 ${
          outgoing
            ? 'shadow-[0_18px_42px_rgba(var(--brand-800-rgb),0.34)] dark:shadow-[0_18px_42px_rgba(0,0,0,0.40)]'
            : 'border border-slate-200/70 bg-white shadow-[0_12px_30px_rgba(15,23,42,0.07)] dark:border-white/[0.08] dark:bg-white/[0.055]'
        }`}
        style={outgoing ? { background: 'rgb(var(--brand-800-rgb))' } : undefined}
      >
        <div className={isCall?'flex flex-wrap items-start justify-between gap-2':'flex items-center justify-between gap-3'}>
          <div className="flex min-w-0 items-center gap-2">
            {unread ? (
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500 shadow-[0_0_0_3px_rgba(244,63,94,0.14)]" title="پیام خوانده نشده" />
            ) : null}
            {isCall ? (
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${item.callDirection === 'outgoing' ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200'}`}>
                <PhoneOutlined />
              </span>
            ) : (
              <ProfileAvatar
                size={26}
                src={item.avatarUrl || activeConversation.avatarUrl || null}
                name={item.author}
                fallback={avatarFallback}
                preload
                className={item.avatarUrl ? '!font-bold' : `${avatarTone} !font-bold`}
              />
            )}
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <div className={authorTextClassName}>{item.author}</div>
                {canOpenBotSenderBinding ? (
                  <Tooltip title={botSenderBindingTitle}>
                    <button
                      type="button"
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                        outgoing
                          ? 'bg-white/14 text-white hover:bg-white/22'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 dark:bg-white/[0.07] dark:text-slate-300 dark:hover:bg-white/[0.12]'
                      }`}
                      onClick={() => onBindBotSender?.(item)}
                    >
                      <UserAddOutlined className="text-[11px]" />
                    </button>
                  </Tooltip>
                ) : null}
                {canBindVoipOperator ? (
                  <Tooltip title="اتصال اپراتور به کاربر">
                    <button
                      type="button"
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition ${
                        outgoing
                          ? 'bg-white/14 text-white hover:bg-white/22'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 dark:bg-white/[0.07] dark:text-slate-300 dark:hover:bg-white/[0.12]'
                      }`}
                      onClick={() => onBindVoipOperator?.(item)}
                    >
                      <UserAddOutlined className="text-[11px]" />
                    </button>
                  </Tooltip>
                ) : null}
              </div>
              <div className={timeTextClassName}>{item.time}</div>
            </div>
          </div>
          {headerExtra}
          {showStatusBadge ? (
            <button type="button" className={statusClassName} title={isCall ? `تماس‌گیرنده: ${item.caller || '-'} | پاسخ‌دهنده: ${item.responder || '-'} | نوع تماس: ${item.callType || '-'}` : item.status}>
              {isCall ? <ClockCircleOutlined /> : <CheckCircleOutlined />}
              {item.status}
              {isCall ? <InfoCircleOutlined /> : null}
            </button>
          ) : null}
        </div>
        {(item.replyPreviewText || item.replyPreviewAttachments?.length) ? (
          <button
            type="button"
            className={replyPreviewClassName}
            onClick={() => {
              const replyId = String(item.replyTo || '').trim();
              if (!replyId || typeof document === 'undefined') return;
              const target = document.querySelector(`[data-source-id="${CSS.escape(replyId)}"]`);
              target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          >
            <span className={replyPreviewAuthorClassName}>پاسخ به {item.replyPreviewAuthor || 'پیام'}</span>
            {item.replyPreviewText ? <span className="line-clamp-2 break-words [overflow-wrap:anywhere]">{item.replyPreviewText}</span> : null}
            {item.replyPreviewAttachments?.length ? (
              <span className="mt-1 flex flex-wrap gap-1">
                {item.replyPreviewAttachments.slice(0, 3).map((attachment) => (
                  <span key={`${item.id}-reply-${attachment.name}`} className={`rounded-full px-2 py-0.5 text-[10px] ${outgoing ? 'border border-white/45 bg-transparent text-white/90' : 'bg-slate-100 dark:bg-white/[0.08]'}`}>
                    {attachment.kind === 'image' ? 'تصویر' : attachment.kind === 'video' ? 'ویدیو' : attachment.kind === 'audio' ? 'صوت' : 'فایل'}: {attachment.name}
                  </span>
                ))}
              </span>
            ) : null}
          </button>
        ) : null}
        {item.attachmentsBeforeText&&item.attachments?.length?<MediaAttachmentPreview attachments={item.attachments} onRefreshSharedContent={onRefreshMedia} />:null}
        {item.textPrefix?<div className="mt-2 text-xs font-semibold opacity-80">{item.textPrefix}</div>:null}
        {String(item.text || '').trim() ? (
          <div className={bodyTextClassName}>
            <LinkifiedText text={item.text} inverse={outgoing} />
          </div>
        ) : null}
        {item.bodyHint?<div className="mt-2 text-xs leading-6 opacity-75">{item.bodyHint}</div>:null}
        {children}
        {(item.mentionUsers?.length || item.mentionRoles?.length) ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(item.mentionUsers || []).map((name) => (
              <Tag
                key={`mention-user-${item.id}-${name}`}
                className={`!m-0 !rounded-full !px-2 !text-[10.5px] ${
                  outgoing
                    ? outgoingUserMentionClassName
                    : '!border-slate-300/80 !bg-slate-100/80 !text-slate-600 dark:!border-white/[0.12] dark:!bg-white/[0.07] dark:!text-slate-200'
                }`}
              >
                @{name}
              </Tag>
            ))}
            {(item.mentionRoles || []).map((name) => (
              <Tag
                key={`mention-role-${item.id}-${name}`}
                className={`!m-0 !rounded-full !px-2 !text-[10.5px] ${
                  outgoing
                    ? outgoingRoleMentionClassName
                    : '!border-slate-300/80 !bg-slate-100/80 !text-slate-600 dark:!border-white/[0.12] dark:!bg-white/[0.07] dark:!text-slate-200'
                }`}
              >
                نقش: {name}
              </Tag>
            ))}
          </div>
        ) : null}
        {isCall && item.sourceRow ? (
          <div className="mt-2">
            <VoipRecordingPlayer call={item.sourceRow} compact />
          </div>
        ) : !item.attachmentsBeforeText&&item.attachments?.length ? <MediaAttachmentPreview attachments={item.attachments} call={isCall} inverse={outgoing} onRefreshSharedContent={onRefreshMedia} /> : null}
        {showRelatedRecordLink ? (
          <a
            href={relatedRecordHref || undefined}
            className="mt-3 inline-flex max-w-full items-center gap-1.5 text-[11px] font-semibold transition"
            onClick={(event) => {
              if (!relatedRecordHref) event.preventDefault();
            }}
          >
            <LinkOutlined className={relatedRecordPrefixClassName} />
            <span className={relatedRecordPrefixClassName}>رکورد مرتبط:</span>
            <span className={`min-w-0 truncate ${relatedRecordTextClassName}`}>{item.relatedRecordLabel}</span>
          </a>
        ) : null}
        {!isCall ? <div className={actionRowClassName}>
          {activeConversation.actions.includes('reply') ? <TimelineIconButton title="پاسخ" icon={<RollbackOutlined />} inverse={outgoing} onClick={() => onReply?.(item)} /> : null}
          {activeConversation.actions.includes('forward') ? <TimelineIconButton title="هدایت" icon={<SendOutlined />} inverse={outgoing} onClick={() => onForward?.(item)} /> : null}
          {canEdit ? <TimelineIconButton title="ویرایش پیام" icon={<EditOutlined />} inverse={outgoing} disabled={editing} onClick={() => onEdit?.(item)} /> : null}
          {activeConversation.actions.includes('activity') ? <TimelineIconButton title="ایجاد فعالیت" icon={<FileAddOutlined />} inverse={outgoing} onClick={() => onCreateActivity?.(item)} /> : null}
          {canRetryBotMedia ? <TimelineIconButton title="تلاش دوباره برای دریافت پیوست" icon={<ReloadOutlined spin={retryingMedia} />} active={retryingMedia} inverse={outgoing} onClick={() => onRetryBotMedia?.(item)} /> : null}
          {canDelete ? <TimelineIconButton title="حذف پیام" icon={<DeleteOutlined />} danger inverse={outgoing} disabled={deleting} onClick={() => onDelete?.(item)} /> : null}
          <TimelineIconButton title="کپی متن" icon={<CopyOutlined />} inverse={outgoing} onClick={() => void copyMessageText()} />
          {outgoing ? (hasLikes && onShowReceipts ? (
            <TimelineIconButton
              title="پسندکنندگان"
              icon={<LikeFilled />}
              active
              activeTone="like"
              inverse
              badge={<span className="text-[10px] tabular-nums">{likeCount.toLocaleString('fa-IR')}</span>}
              onClick={() => onShowReceipts(item)}
            />
          ) : null) : canLike ? (
            <TimelineIconButton
              title={likeTitle || (item.liked ? 'پسندیده شده' : 'پسندیدن')}
              icon={item.liked ? <LikeFilled /> : <LikeOutlined />}
              active={Boolean(item.liked)}
              activeTone="like"
              inverse={outgoing}
              badge={likeCount > 1 ? <span className="text-[10px] tabular-nums">{likeCount.toLocaleString('fa-IR')}</span> : undefined}
              onClick={() => onToggleLike?.(item)}
            />
          ) : null}
          {item.seenAt ? (
            <ReadReceiptTicks
              readCount={Object.keys(readReceiptMapFromBox(item.sourceRow?.metadata)).length}
              statusLabel={item.seenAt}
              inverse={outgoing}
              onClick={isInternal ? () => onShowReceipts?.(item) : undefined}
            />
          ) : null}
          {isEdited ? <span className={`mr-1 text-[10px] ${outgoing ? 'text-white/70' : 'text-slate-400 dark:text-slate-400'}`}>ویرایش شده</span> : null}
        </div> : null}
      </div>
    </div>
  );
};


export default TimelineEventCard;
