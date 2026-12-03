import { useCallback, useEffect, useMemo, useState, useRef, type Dispatch, type SetStateAction } from 'react';
import { supabase } from '../supabaseClient';
import { hasCurrentOrgPlanFeature } from '../utils/saasPlanFeatures';
import { getSelectedOrganizationId } from '../utils/organizationContext';
import { sendInternalMessageV2 } from '../utils/noteDispatch';
import { parseNoteContent, serializeNoteContent, type NoteAttachment } from '../utils/noteContent';
import { normalizeNoteScope } from '../utils/noteScope';
import { toFaErrorMessage } from '../utils/errorMessageFa';
import {
  BOT_DIRECT_FORWARD_PREFIX,
  BOT_GROUP_FORWARD_PREFIX,
  CHAT_GROUP_PREFIX,
  SAVED_MESSAGES_FORWARD_TARGET,
  getBotDirectForwardSelectionId,
  SYSTEM_MESSAGES_USER_ID,
  getBotGroupForwardSelectionId,
  getChatGroupSelectionId,
  isBotDirectForwardSelection,
  isBotGroupForwardSelection,
  isChatGroupSelection,
  isSavedMessagesForwardSelection,
  isInstagramForwardSelection,
  INSTAGRAM_FORWARD_PREFIX,
} from '../utils/notificationConversationKeys';

export type ForwardSourceType = 'note' | 'bot' | 'instagram';

export type ForwardTargetOption = {
  label: string;
  value: string;
  searchText: string;
};

type ForwardRuntimeMessageApi = {
  warning: (content: string) => void;
  success: (content: string) => void;
  error: (content: string) => void;
};

type UseNotificationForwardRuntimeOptions = {
  messageApi: ForwardRuntimeMessageApi;
  forwardingNote: any | null;
  forwardTargetUserIds: string[];
  forwardMessageText: string;
  setForwardingNote: Dispatch<SetStateAction<any | null>>;
  setForwardTargetUserIds: Dispatch<SetStateAction<string[]>>;
  setForwardMessageText: Dispatch<SetStateAction<string>>;
  setForwardSubmitting: Dispatch<SetStateAction<boolean>>;
  selectedNoteUserId: string | null;
  profileId: string | null;
  currentAuthorName: string | null;
  botGroups: any[];
  botDirectThreads: any[];
  chatGroups: any[];
  chatGroupMap: Record<string, any>;
  availableDirectUsers: Array<{ id: string; display_name: string; role_id?: string | null }>;
  roleLookup: Record<string, string>;
  getChatGroupPayload: (group: any | null | undefined) => {
    mentionUserIds: string[];
    mentionRoleIds: string[];
    metadata: Record<string, any> | null;
  };
  getBotMessageAttachments: (row: any) => NoteAttachment[];
  buildAttachmentNameText: (attachments: Array<{ name?: string; url?: string }>) => string;
  sendTextToBotGroup: (group: any, text: string, options?: Record<string, any>) => Promise<any>;
  sendTextToBotDirectThread: (thread: any, text: string, options?: Record<string, any>) => Promise<any>;
  refreshSection: (section: 'notes' | 'bot_messages' | 'bot_direct_messages', options?: { force?: boolean }) => Promise<any>;
  onForwarded?: (result: { internalRows: any[] }) => void;
};

const getBotGroupForwardLabel = (group: any) => {
  const title = String(group?.group_title || group?.counterparty_label || group?.group_join_link || group?.id || '').trim() || 'گروه بات';
  const channelLabel = String(group?.channel_type || '').trim();
  const channelFa = channelLabel === 'rubika'
    ? 'روبیکا'
    : channelLabel === 'bale'
      ? 'بله'
      : channelLabel === 'telegram'
        ? 'تلگرام'
        : channelLabel || 'بات';
  return `${title} (گروه بات ${channelFa})`;
};

const getBotDirectForwardLabel = (thread: any) => {
  const title = String(
    thread?.counterparty_label
    || thread?.display_name
    || thread?.username
    || thread?.phone_number
    || thread?.chat_id
    || ''
  ).trim() || 'پیام شخصی بات';
  const channelLabel = String(thread?.channel_type || '').trim();
  const channelFa = channelLabel === 'rubika'
    ? 'روبیکا'
    : channelLabel === 'bale'
      ? 'بله'
      : channelLabel === 'telegram'
        ? 'تلگرام'
        : channelLabel || 'بات';
  return `${title} (شخصی بات ${channelFa})`;
};

export const useNotificationForwardRuntime = ({
  messageApi,
  forwardingNote,
  forwardTargetUserIds,
  forwardMessageText,
  setForwardingNote,
  setForwardTargetUserIds,
  setForwardMessageText,
  setForwardSubmitting,
  selectedNoteUserId,
  profileId,
  currentAuthorName,
  botGroups,
  botDirectThreads,
  chatGroups,
  chatGroupMap,
  availableDirectUsers,
  roleLookup,
  getChatGroupPayload,
  getBotMessageAttachments,
  buildAttachmentNameText,
  sendTextToBotGroup,
  sendTextToBotDirectThread,
  refreshSection,
  onForwarded,
}: UseNotificationForwardRuntimeOptions) => {
  const [instagramTargets,setInstagramTargets]=useState<ForwardTargetOption[]>([]);
  const [instagramQuery,setInstagramQuery]=useState('');
  const [instagramSearch,setInstagramSearch]=useState('');
  useEffect(()=>{const timer=setTimeout(()=>setInstagramQuery(instagramSearch.trim()),300);return()=>clearTimeout(timer);},[instagramSearch]);
  const requestId=useRef(crypto.randomUUID());
  const organizationId=getSelectedOrganizationId();
  useEffect(()=>{
    setInstagramTargets([]);
    if(!forwardingNote)return;
    let active=true;
    void (async()=>{
      if(!await hasCurrentOrgPlanFeature('instagram_inbox',{defaultEnabled:false}))return;
      const [capacity,response]=await Promise.all([supabase.rpc('get_current_instagram_capacity'),supabase.rpc('instagram_search_conversations',{p_limit:100,p_query:instagramQuery})]);
      if(!active||response.error||!capacity.data?.enabled||capacity.data?.readonly)return;
      setInstagramTargets((response.data||[]).map((row:any)=>{
        const label=`${row.contacts?.username?'@'+row.contacts.username:row.contacts?.display_name||'گفتگو'} (دایرکت اینستاگرام)`;
        return {label,value:INSTAGRAM_FORWARD_PREFIX+row.id,searchText:label.toLowerCase()};
      }));
    })().catch(()=>{if(active)setInstagramTargets([]);});return()=>{active=false;};
  },[Boolean(forwardingNote),organizationId,instagramQuery]);
  useEffect(()=>{requestId.current=crypto.randomUUID();setInstagramSearch('');},[forwardingNote]);
  const forwardTargetOptions = useMemo<ForwardTargetOption[]>(
    () => [
      ...instagramTargets,
      {
        label: 'یادداشت‌های من',
        value: SAVED_MESSAGES_FORWARD_TARGET,
        searchText: 'یادداشت‌های من saved messages پیام‌های ذخیره‌شده'.toLowerCase(),
      },
      ...botGroups.map((group) => ({
        label: getBotGroupForwardLabel(group),
        value: `${BOT_GROUP_FORWARD_PREFIX}${group.id}`,
        searchText: `${getBotGroupForwardLabel(group)} ${String(group.group_join_link || '').trim() || ''} ${String(group.chat_id || '').trim() || ''}`.toLowerCase(),
      })),
      ...chatGroups.map((group) => ({
        label: `گروه: ${group.name}`,
        value: `${CHAT_GROUP_PREFIX}${group.id}`,
        searchText: `گروه ${group.name}`.toLowerCase(),
      })),
      ...availableDirectUsers
        .filter((user) => String(user.id) !== String(profileId || ''))
        .map((user) => {
          const roleLabel = user.role_id ? roleLookup[String(user.role_id)] : '';
          return {
            label: roleLabel ? `${user.display_name} - ${roleLabel}` : user.display_name,
            value: String(user.id),
            searchText: `${user.display_name} ${roleLabel || ''}`.toLowerCase(),
          };
        }),
      ...botDirectThreads.map((thread) => ({
        label: getBotDirectForwardLabel(thread),
        value: `${BOT_DIRECT_FORWARD_PREFIX}${thread.id}`,
        searchText: `${getBotDirectForwardLabel(thread)} ${String(thread?.username || '').trim()} ${String(thread?.phone_number || '').trim()} ${String(thread?.chat_id || '').trim()}`.toLowerCase(),
      })),
    ],
    [availableDirectUsers, botDirectThreads, botGroups, chatGroups, profileId, roleLookup, instagramTargets]
  );

  const closeForwardModal = useCallback(() => {
    setForwardingNote(null);
    setForwardTargetUserIds([]);
    setForwardMessageText('');
  }, [setForwardMessageText, setForwardTargetUserIds, setForwardingNote]);

  const openForwardModal = useCallback((note: any, sourceType: ForwardSourceType = 'note') => {
    setForwardingNote({
      ...note,
      __forward_source_type: sourceType,
    });
    setForwardTargetUserIds(
      selectedNoteUserId && selectedNoteUserId !== SYSTEM_MESSAGES_USER_ID
        ? [String(selectedNoteUserId)]
        : []
    );
    setForwardMessageText('');
  }, [selectedNoteUserId, setForwardMessageText, setForwardTargetUserIds, setForwardingNote]);

  const submitForward = useCallback(async () => {
    if (!forwardingNote || forwardTargetUserIds.length === 0) return;

    const targetIds = Array.from(
      new Set(
        forwardTargetUserIds
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      )
    );

    if (targetIds.length === 0) {
      messageApi.warning('حداقل یک گیرنده معتبر انتخاب کنید.');
      return;
    }

    const sourceType:ForwardSourceType = forwardingNote?.__forward_source_type==='instagram'?'instagram':String(forwardingNote?.__forward_source_type || 'note').trim() === 'bot' ? 'bot' : 'note';
    const forwardedFrom = {
      source_type: sourceType,
      source_id: String(forwardingNote?.id || '').trim() || null,
    };
    const scope = sourceType === 'note'
      ? normalizeNoteScope(forwardingNote.module_id, forwardingNote.record_id)
      : normalizeNoteScope(null, null);
    const parsedContent: { text: string; attachments: NoteAttachment[] } = sourceType !== 'bot'
      ? parseNoteContent(forwardingNote.content)
      : { text: String(forwardingNote?.content_text || '').trim(), attachments: getBotMessageAttachments(forwardingNote) };

    const customForwardMessageText = String(forwardMessageText || '').trim();
    const baseForwardText = String(parsedContent.text || '').trim();
    const finalForwardText = customForwardMessageText
      ? [customForwardMessageText, baseForwardText].filter(Boolean).join('\n\n')
      : baseForwardText;
    const forwardedAttachments = parsedContent.attachments || [];
    const shareLinks=[...new Set(forwardedAttachments.flatMap(attachment=>attachment.sharedContent?[attachment.sharedContent.permalink]:[]))];
    const externalForwardText=[finalForwardText,...shareLinks.filter(link=>!finalForwardText.includes(link))].filter(Boolean).join('\n\n');
    const externalAttachments=forwardedAttachments.filter(attachment=>!attachment.sharedContent);
    const internalPayloads = targetIds.flatMap((targetId) => {
      if(isInstagramForwardSelection(targetId))return [];
      if (isBotGroupForwardSelection(targetId)) {
        return [];
      }
      if (isBotDirectForwardSelection(targetId)) {
        return [];
      }
      if (isSavedMessagesForwardSelection(targetId)) {
        return [{
          module_id: scope.module_id,
          record_id: scope.record_id,
          content: serializeNoteContent(finalForwardText, forwardedAttachments),
          reply_to: null,
          mention_user_ids: [],
          mention_role_ids: [],
          author_id: profileId,
          author_name: currentAuthorName,
          metadata: {
            saved_message: true,
            forwarded_from: forwardedFrom,
          },
        }];
      }
      if (isChatGroupSelection(targetId)) {
        const group = chatGroupMap[String(getChatGroupSelectionId(targetId) || '')] || null;
        if (!group) return [];
        const groupPayload = getChatGroupPayload(group);
        return [{
          module_id: scope.module_id,
          record_id: scope.record_id,
          content: serializeNoteContent(finalForwardText, forwardedAttachments),
          reply_to: null,
          mention_user_ids: groupPayload.mentionUserIds,
          mention_role_ids: groupPayload.mentionRoleIds,
          author_id: profileId,
          author_name: currentAuthorName,
          metadata: {
            ...(groupPayload.metadata || {}),
            forwarded_from: forwardedFrom,
          },
        }];
      }

      if (targetId === String(profileId || '')) return [];
      return [{
        module_id: scope.module_id,
        record_id: scope.record_id,
        content: serializeNoteContent(finalForwardText, forwardedAttachments),
        reply_to: null,
        mention_user_ids: [targetId],
        mention_role_ids: [],
        author_id: profileId,
        author_name: currentAuthorName,
        metadata: { forwarded_from: forwardedFrom },
      }];
    });

    const botTargets = targetIds
      .filter((value) => isBotGroupForwardSelection(value))
      .map((value) => String(getBotGroupForwardSelectionId(value) || '').trim())
      .filter(Boolean);
    const botDirectTargets = targetIds
      .filter((value) => isBotDirectForwardSelection(value))
      .map((value) => String(getBotDirectForwardSelectionId(value) || '').trim())
      .filter(Boolean);

    const instagramIds=targetIds.filter(isInstagramForwardSelection).map(value=>value.slice(INSTAGRAM_FORWARD_PREFIX.length));
    if (internalPayloads.length === 0 && botTargets.length === 0 && botDirectTargets.length === 0 && instagramIds.length===0) {
      messageApi.warning('حداقل یک گیرنده معتبر انتخاب کنید.');
      return;
    }

    setForwardSubmitting(true);
    try {
      for(const conversationId of instagramIds){
        const {data,error}=await supabase.functions.invoke('instagram-boxapi',{body:{action:'send_message',conversationId,message:externalForwardText,attachments:externalAttachments,
          idempotencyKey:requestId.current+':'+conversationId,forwardedFrom}});
        if(error||data?.success===false)throw new Error(data?.message||error?.message||'هدایت به دایرکت انجام نشد.');
      }
      // همهٔ ارسال‌های داخلی باید از مسیر اتمی V2 عبور کنند. درج مستقیم در
      // notes پیام را بدون projection صندوق V2 ثبت می‌کرد و در گفت‌وگو دیده
      // نمی‌شد؛ این موضوع برای فوروارد تصویر از هوش مصنوعی هم رخ می‌داد.
      const internalRows = internalPayloads.length > 0
        ? (await Promise.all(internalPayloads.map(async (payload) => {
          const rows = await sendInternalMessageV2(payload);
          return Array.isArray(rows) ? rows : [];
        }))).flat()
        : [];
      if (internalPayloads.length > 0 && internalRows.length !== internalPayloads.length) {
        throw new Error('پاسخ ارسال پیام داخلی کامل دریافت نشد.');
      }
      for (const botGroupId of botTargets) {
        const forwardedAttachments=externalAttachments;
        const targetGroup = botGroups.find((row) => String(row.id) === botGroupId);
        if (!targetGroup) continue;
        const isRubikaTarget = String(targetGroup.channel_type || '').trim() === 'rubika';
        const forwardedAttachmentNameText = buildAttachmentNameText(forwardedAttachments);
        const rubikaTextWithPrefix = externalForwardText;
        const targetText = isRubikaTarget && forwardedAttachments.length > 0
          ? rubikaTextWithPrefix
          : externalForwardText;
        await sendTextToBotGroup(targetGroup, targetText, {
          fallbackText: isRubikaTarget && forwardedAttachments.length > 0
            ? [customForwardMessageText, String(parsedContent.text || '').trim(), forwardedAttachmentNameText].filter(Boolean).join('\n')
            : undefined,
          attachments: isRubikaTarget ? forwardedAttachments : undefined,
          payload: {
            attachments: forwardedAttachments,
            forwarded_from: {
              source_type: sourceType,
              source_id: String(forwardingNote?.id || '').trim() || null,
            },
          },
          messageType: forwardedAttachments.length > 0 ? 'file' : 'text',
        });
      }
      for (const botDirectThreadId of botDirectTargets) {
        const forwardedAttachments=externalAttachments;
        const targetThread = botDirectThreads.find((row) => String(row.id) === botDirectThreadId);
        if (!targetThread) continue;
        const isRubikaTarget = String(targetThread.channel_type || '').trim() === 'rubika';
        const forwardedAttachmentNameText = buildAttachmentNameText(forwardedAttachments);
        const rubikaTextWithPrefix = externalForwardText;
        const targetText = isRubikaTarget && forwardedAttachments.length > 0
          ? rubikaTextWithPrefix
          : externalForwardText;
        await sendTextToBotDirectThread(targetThread, targetText, {
          fallbackText: isRubikaTarget && forwardedAttachments.length > 0
            ? [customForwardMessageText, String(parsedContent.text || '').trim(), forwardedAttachmentNameText].filter(Boolean).join('\n')
            : undefined,
          attachments: isRubikaTarget ? forwardedAttachments : undefined,
          payload: {
            attachments: forwardedAttachments,
            forwarded_from: {
              source_type: sourceType,
              source_id: String(forwardingNote?.id || '').trim() || null,
            },
          },
          messageType: forwardedAttachments.length > 0 ? 'file' : 'text',
        });
      }
      onForwarded?.({ internalRows });
      closeForwardModal();
      messageApi.success('پیام فوروارد شد.');
      await refreshSection('notes', { force: true });
      await refreshSection('bot_messages', { force: true });
      await refreshSection('bot_direct_messages', { force: true });
    } catch (error: any) {
      messageApi.error(toFaErrorMessage(error, 'فوروارد پیام ناموفق بود.'));
    } finally {
      setForwardSubmitting(false);
    }
  }, [
    botGroups,
    botDirectThreads,
    buildAttachmentNameText,
    chatGroupMap,
    closeForwardModal,
    currentAuthorName,
    forwardMessageText,
    forwardTargetUserIds,
    forwardingNote,
    getBotMessageAttachments,
    getChatGroupPayload,
    messageApi,
    onForwarded,
    profileId,
    refreshSection,
    sendTextToBotDirectThread,
    sendTextToBotGroup,
    setForwardSubmitting,
  ]);

  return {
    forwardTargetOptions,
    searchInstagramTargets:setInstagramSearch,
    closeForwardModal,
    openForwardModal,
    submitForward,
  };
};
