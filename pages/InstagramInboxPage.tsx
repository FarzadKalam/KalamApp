import TimelineEventCard, { type TimelineEventDisplay } from '../components/messaging/TimelineEventCard';
import { useInstagramMediaCache } from '../hooks/useInstagramMediaCache';
import { instagramAttachment, instagramStoryLabel } from '../utils/instagramMediaPresentation';
import { buildMessageActivityDescription, buildMessageActivityTitle } from '../utils/messageActivity';
import type { MessageActivityDraft } from '../components/notifications/messaging/MessageActivityModalRuntime';
const MessageActivityModalRuntime = React.lazy(()=>import('../components/notifications/messaging/MessageActivityModalRuntime'));
import InstagramConversationTags, { type InstagramTagCatalog } from '../components/instagram/InstagramConversationTags';
import MessageAttachmentGallery from '../components/messaging/MessageAttachmentGallery';
import { uploadNoteAttachments } from '../utils/noteAttachments';
import { prepareInstagramUpload } from '../utils/instagramUploads';
import { validateInstagramAttachment } from '../supabase/functions/_shared/instagram-media';
import type { NoteAttachment } from '../utils/noteContent';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, Avatar, Button, Empty, Dropdown, List, Select, Spin, Tag, Tooltip, Input, Popover, Alert } from 'antd';
import { EditOutlined, FilterOutlined, SearchOutlined, CloseOutlined, ArrowRightOutlined, FileAddOutlined, HistoryOutlined, InstagramOutlined, LinkOutlined, LockOutlined, TagOutlined, MoreOutlined, ReloadOutlined, SettingOutlined, SnippetsOutlined, ThunderboltOutlined, UserAddOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import InstagramRelatedContacts from '../components/instagram/InstagramRelatedContacts';
import InstagramConversationDetailsModal from '../components/instagram/InstagramConversationDetailsModal';
import InstagramAccountsRail from '../components/instagram/InstagramAccountsRail';
import '../components/instagram/instagramInbox.css';
import { INSTAGRAM_CONNECTIONS_PATH } from '../utils/instagramConnections';
import { supabase } from '../supabaseClient';
import SharedNoteComposer from '../components/notes/SharedNoteComposer';
import MessageComposerModal from '../components/MessageComposerModal';
import AiReplySuggestionAction from '../components/notifications/messaging/AiReplySuggestionAction';
import { hasCurrentOrgPlanFeature } from '../utils/saasPlanFeatures';
import { fetchCurrentUserRoleContext } from '../utils/permissions';
import InstagramShowcasesSettingsModal from '../components/instagram/InstagramShowcasesSettingsModal';
import InstagramCommentsPanel from '../components/instagram/InstagramCommentsPanel';
import InstagramConversationLinkModal from '../components/instagram/InstagramConversationLinkModal';
import InstagramWorkflowsModal from '../components/instagram/InstagramWorkflowsModal';

type InstagramAccount = { id: string; provider_id: string; username: string; display_name?: string | null; profile_photo_url?: string | null; is_active?: boolean; created_at?:string; settings?: { catalog_id?: string | null; default_buttons?: Array<{ title?: string; url?: string }> } | null };
type InstagramConversation = {
  id: string; account_id: string; contact_id: string; status: string; priority: string; tags: string[];
  last_message_preview?: string | null; last_message_at?: string | null; contacts?: { username?: string | null; display_name?: string | null; profile_photo_url?: string | null } | null;
};
type InstagramMessage = { metadata?:any; story_interaction_type?:string|null; reply_to_message_id?:string|null; provider_message_id?:string;  source_app?: string | null; id: string; direction: 'inbound' | 'outbound'; content_text?: string | null; created_at: string; message_type: string; attachment_url?: string | null; attachment_thumbnail_url?: string | null; shared_permalink?: string | null; shared_media_type?: 'post' | 'reel' | 'story' | null; provider_payload?: { instagram_images?: Array<{url:string}>; automated?: boolean } | null; sender?: { full_name?: string | null; avatar_url?: string | null } | null };
type ShowcaseOption = { id: string; name: string; account_ids?: string[]; account_id?: string | null };

const formatTime = (value?: string | null) => value ? new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '';
const formatDateTime = (value?: string | null) => value ? new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : '';
const isVideoUrl = (value?: string | null) => /\.(mp4|mov|m4v|webm)(?:$|[?#])/i.test(String(value || ''));
const isInstagramPermalink = (value?: string | null) => /^https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|reels|stories)\//i.test(String(value || '').trim());
const mediaLabel = (message: InstagramMessage, sharedType?: string | null) => ({ image: 'تصویر', video: 'ویدیو', audio: 'پیام صوتی', file: 'فایل', share: (sharedType || message.shared_media_type) === 'story' ? 'استوری به‌اشتراک‌گذاشته‌شده' : (sharedType || message.shared_media_type) === 'reel' ? 'ریل به‌اشتراک‌گذاشته‌شده' : 'پست به‌اشتراک‌گذاشته‌شده' }[message.message_type] || (sharedType === 'story' ? 'استوری به‌اشتراک‌گذاشته‌شده' : sharedType === 'reel' ? 'ریل به‌اشتراک‌گذاشته‌شده' : sharedType === 'post' ? 'پست به‌اشتراک‌گذاشته‌شده' : 'پیام غیرمتنی'));
const messageMedia = (message: InstagramMessage) => {
  const payload: any = message.provider_payload || {};
  const rawMessage = payload.message || {};
  const attachment = (Array.isArray(rawMessage.attachments) ? rawMessage.attachments : Array.isArray(payload.attachments) ? payload.attachments : [rawMessage.attachment, payload.attachment]).find(Boolean) || {};
  const attachmentPayload = attachment.payload || attachment.data || {};
  const rawUrl = String(message.attachment_url || attachmentPayload.image_url || attachmentPayload.video_url || attachmentPayload.url || attachment.url || rawMessage.image?.url || rawMessage.video?.url || payload.image?.url || payload.video?.url || '').trim();
  const permalink = String(message.shared_permalink || rawMessage.share?.permalink || rawMessage.share?.url || payload.share?.permalink || payload.share?.url || attachmentPayload.permalink || attachmentPayload.url || '').trim();
  const sharedType = message.shared_media_type || (attachmentPayload.reel_video_id ? 'reel' : /\/stories\//i.test(permalink) ? 'story' : /\/reels?\//i.test(permalink) ? 'reel' : isInstagramPermalink(permalink) ? 'post' : null);
  return {
    url: isInstagramPermalink(rawUrl) ? '' : rawUrl,
    thumbnailUrl: String(message.attachment_thumbnail_url || attachmentPayload.thumbnail_url || attachmentPayload.thumbnail || attachment.thumbnail_url || rawMessage.image?.url || payload.image?.url || '').trim(),
    permalink: isInstagramPermalink(permalink) ? permalink : '',
    sharedType,
  };
};

const genericTemplateElements = (message: InstagramMessage): Array<{ title?: string; subtitle?: string; image_url?: string; buttons?: Array<{ title?: string }> }> => {
  const elements = (message.provider_payload as any)?.generic_template?.elements;
  return Array.isArray(elements) ? elements.slice(0, 10) : [];
};

const InstagramInboxPage: React.FC = () => {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [permissions, setPermissions] = useState({ direct: false, comments: false, edit: false, access: false });
  const [detailsMode, setDetailsMode] = useState<'tags' | 'access' | 'edit' | null>(null);
  const [linkRevision, setLinkRevision] = useState(0);
  const [profileId,setProfileId]=useState('');
  const [capacity,setCapacity]=useState<any>(null);
  const [replyTarget,setReplyTarget]=useState<InstagramMessage|null>(null);
  const [activityDraft,setActivityDraft]=useState<MessageActivityDraft|null>(null);
  const [search,setSearch]=useState('');
  const [searchQuery,setSearchQuery]=useState('');
  const [tagFilter,setTagFilter]=useState<string[]>([]);
  const [hasMoreConversations,setHasMoreConversations]=useState(false);
  const [searching,setSearching]=useState(false);
  const searchGeneration=useRef(0);
  const [linkedConversationIds,setLinkedConversationIds]=useState<Set<string>>(new Set());
  useEffect(()=>{const timer=setTimeout(()=>setSearchQuery(search.trim()),300);return()=>clearTimeout(timer);},[search]);
  const profileSyncRequested = useRef(false);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [orgId, setOrgId] = useState('');
  const [tagCatalog,setTagCatalog]=useState<InstagramTagCatalog>({});

  const [accounts, setAccounts] = useState<InstagramAccount[]>([]);
  const [conversations, setConversations] = useState<InstagramConversation[]>([]);
  const [messages, setMessages] = useState<InstagramMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [activeAccountId, setActiveAccountId] = useState('all');
  const [activeConversationId, setActiveConversationId] = useState('');
  const [draft, setDraft] = useState('');
  const [attachmentFiles,setAttachmentFiles]=useState<File[]>([]);
  const [linkedAttachments,setLinkedAttachments]=useState<NoteAttachment[]>([]);
  const sendRequestId=useRef(crypto.randomUUID());
  useEffect(()=>{sendRequestId.current=crypto.randomUUID();},[draft,activeConversationId,attachmentFiles,linkedAttachments]);
  useEffect(()=>{setDraft('');setAttachmentFiles([]);setLinkedAttachments([]);setReplyTarget(null);},[activeConversationId]);
  const [showcases, setShowcases] = useState<ShowcaseOption[]>([]);
  const [selectedShowcaseId, setSelectedShowcaseId] = useState<string | undefined>(undefined);
  useEffect(()=>{sendRequestId.current=crypto.randomUUID();},[selectedShowcaseId]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [syncingProfiles, setSyncingProfiles] = useState(false);
  const [showcaseSettingsOpen, setShowcaseSettingsOpen] = useState(false);
  const [readyTextOpen, setReadyTextOpen] = useState(false);
  const [suggestingReply, setSuggestingReply] = useState(false);
  const [surface, setSurface] = useState<'direct' | 'comments'>('direct');
  const [mobileConversationListVisible, setMobileConversationListVisible] = useState(true);
  const [conversationLinkOpen, setConversationLinkOpen] = useState(false);
  const [workflowsOpen, setWorkflowsOpen] = useState(false);

  const selectedConversation = useMemo(() => conversations.find((item) => item.id === activeConversationId) || null, [activeConversationId, conversations]);
  const selectedAccount = useMemo(() => selectedConversation ? accounts.find((item) => item.id === selectedConversation.account_id) || null : null, [accounts, selectedConversation]);
  const visibleConversations = useMemo(() => activeAccountId === 'all' ? conversations : conversations.filter((item) => item.account_id === activeAccountId), [activeAccountId, conversations]);
  const mediaIds=useMemo(()=>[...accounts.map(row=>row.id),...conversations.flatMap(row=>[row.contact_id]),...messages.map(row=>row.id)],[accounts,conversations,messages]);
  const cachedMedia=useInstagramMediaCache(orgId,mediaIds);
  const displayedAccounts=accounts.map(account=>({...account,profile_photo_url:cachedMedia(account.id,'account_avatar',account.profile_photo_url).url}));
  const accountCanSend=Boolean(selectedAccount?.is_active!==false && capacity?.enabled && !capacity?.readonly
    && (capacity?.unlimited || Number(capacity?.total)>accounts.filter(account=>account.is_active!==false).sort((a,b)=>(a.created_at||'').localeCompare(b.created_at||'')||a.id.localeCompare(b.id)).findIndex(account=>account.id===selectedAccount?.id)));
  const loadConversationSearch=useCallback(async(append=false)=>{
    if(!orgId)return;
    const generation=++searchGeneration.current;setSearching(true);
    try {
      const {data,error}=await supabase.rpc('instagram_search_conversations',{p_query:searchQuery,p_account:activeAccountId==='all'?null:activeAccountId,p_tags:tagFilter,p_offset:append?conversations.length:0,p_limit:51});
      if(error)throw error;if(generation!==searchGeneration.current)return;
      const rows=(data||[]) as InstagramConversation[];setHasMoreConversations(rows.length>50);
      setConversations(current=>append?[...current,...rows.slice(0,50).filter(row=>!current.some(old=>old.id===row.id))]:rows.slice(0,50));
    }catch(error:any){message.error(error?.message||'جستجوی گفتگوها انجام نشد.');}finally{if(generation===searchGeneration.current)setSearching(false);}
  },[orgId,searchQuery,activeAccountId,tagFilter.join(','),conversations.length,message]);
  useEffect(()=>{void loadConversationSearch();},[orgId,searchQuery,activeAccountId,tagFilter.join(',')]);
  useEffect(()=>{let active=true;if(!orgId||!conversations.length)return;
    void supabase.from('instagram_conversation_links').select('conversation_id').eq('org_id',orgId).in('conversation_id',conversations.map(row=>row.id)).then(({data,error})=>{
      if(active&&!error)setLinkedConversationIds(new Set((data||[]).map(row=>row.conversation_id)));
    });return()=>{active=false;};
  },[orgId,conversations,linkRevision]);


  useEffect(()=>{
    if(activeAccountId==='all')return;
    if(!conversations.some(row=>row.id===activeConversationId && row.account_id===activeAccountId)) {
      setActiveConversationId(visibleConversations[0]?.id || '');setMobileConversationListVisible(true);
    }
  },[activeAccountId,activeConversationId,conversations,visibleConversations]);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const [accountResponse, conversationResponse, showcaseResponse, tagsResponse] = await Promise.all([
        supabase.from('instagram_accounts').select('id,provider_id,username,display_name,profile_photo_url,is_active,created_at,settings').order('username'),
        supabase.from('instagram_conversations').select('id,account_id,contact_id,status,priority,tags,last_message_preview,last_message_at,contacts:contact_id(username,display_name,profile_photo_url)').order('last_message_at', { ascending: false }).limit(100),
        supabase.from('instagram_product_showcases').select('id,name,account_id,account_ids').eq('is_active', true).order('name').limit(100),
        supabase.from('tags').select('id,title,color').order('title').limit(200),
      ]);
      if (accountResponse.error) throw accountResponse.error;
      if (conversationResponse.error) throw conversationResponse.error;
      if(tagsResponse.error)throw tagsResponse.error;
      setTagCatalog(Object.fromEntries((tagsResponse.data||[]).map(tag=>[tag.id,{title:tag.title,color:tag.color}])));
      setAccounts((accountResponse.data || []) as InstagramAccount[]);
      setConversations((conversationResponse.data || []) as InstagramConversation[]);
      setShowcases((showcaseResponse.data || []) as ShowcaseOption[]);
      const recipient = new URLSearchParams(window.location.search).get('recipient')?.replace(/^@/, '').toLowerCase();
      let match = recipient ? (conversationResponse.data || []).find((row: any) => row.contacts?.username?.toLowerCase() === recipient) : null;
      if(recipient && !match) {
        const result=await supabase.from('instagram_conversations')
          .select('id,account_id,contact_id,status,priority,tags,last_message_preview,last_message_at,contacts:contact_id!inner(username,display_name,profile_photo_url)')
          .eq('contacts.username',recipient).order('last_message_at',{ascending:false}).limit(1);
        if(result.error)throw result.error;
        match=result.data?.[0] || null;
        if(match) {
          const matchedConversation=match as InstagramConversation;
          setConversations(current=>current.some(row=>row.id===matchedConversation.id)?current:[matchedConversation,...current]);
        }
      }
      setActiveConversationId((current) => recipient ? match?.id || '' : current || String(conversationResponse.data?.[0]?.id || ''));
      if (match) setMobileConversationListVisible(false);
    } catch (error: any) {
      message.error(error?.message || 'بارگذاری گفتگوهای اینستاگرام انجام نشد.');
    } finally { setLoading(false); }
  }, [message]);

  const loadMessages = useCallback(async () => {
    if (!activeConversationId) { setMessages([]); setHasMoreMessages(false); return; }
    const { data, error } = await supabase
      .from('instagram_messages')
      .select('id,direction,source_app,content_text,created_at,message_type,attachment_url,attachment_thumbnail_url,shared_permalink,shared_media_type,story_interaction_type,reply_to_message_id,provider_message_id,metadata,provider_payload,sender:sent_by(full_name,avatar_url)')
      .eq('conversation_id', activeConversationId)
      .order('created_at', { ascending: false })
      .limit(51);
    if (error) { message.error('پیام‌های گفتگو بارگذاری نشد.'); return; }
    const rows = (data || []) as InstagramMessage[];
    setHasMoreMessages(rows.length > 50);
    setMessages(rows.slice(0, 50).reverse());
  }, [activeConversationId, message]);

  const loadOlderMessages = async () => {
    const oldest = messages[0];
    if (!activeConversationId || !oldest || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    try {
      const { data, error } = await supabase
        .from('instagram_messages')
        .select('id,direction,source_app,content_text,created_at,message_type,attachment_url,attachment_thumbnail_url,shared_permalink,shared_media_type,story_interaction_type,reply_to_message_id,provider_message_id,metadata,provider_payload,sender:sent_by(full_name,avatar_url)')
        .eq('conversation_id', activeConversationId)
        .lt('created_at', oldest.created_at)
        .order('created_at', { ascending: false })
        .limit(51);
      if (error) throw error;
      const rows = (data || []) as InstagramMessage[];
      setHasMoreMessages(rows.length > 50);
      setMessages((current) => [...rows.slice(0, 50).reverse(), ...current]);
    } catch (error: any) { message.error(error?.message || 'بارگذاری پیام‌های قدیمی ناموفق بود.'); }
    finally { setLoadingOlderMessages(false); }
  };

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      hasCurrentOrgPlanFeature('instagram_inbox', { defaultEnabled: false }),
      fetchCurrentUserRoleContext(supabase),
    ]).then(([hasFeature, role]) => {
      if (!mounted) return;
      const isSaasAdmin = role?.permissions?.__saas_admin?.view === true || role?.permissions?.__saas_admin?.edit === true;
      const direct = isSaasAdmin || role?.permissions?.instagram_conversations?.view === true;
      const comments = isSaasAdmin || role?.permissions?.instagram_comments?.view === true;
      setPermissions({ direct, comments, edit: isSaasAdmin || role?.permissions?.instagram_conversations?.edit === true,
        access: isSaasAdmin || role?.permissions?.instagram_conversations?.fields?.manage_access === true });
      setProfileId(String(role?.userId||''));
      void supabase.rpc('get_current_instagram_capacity').then(({data})=>setCapacity(data));
      setAllowed(Boolean(hasFeature && (direct || comments)));
      if(!hasFeature&&(direct||comments))void supabase.from('instagram_accounts').select('id').limit(1).then(({data})=>{
        if(mounted&&data?.length){setAllowed(true);void loadInbox();}
      });
      setOrgId(String(role?.orgId || ''));
      if (!direct && comments) setSurface('comments');
      if (hasFeature && (direct || comments)) void loadInbox();
      else setLoading(false);
    });
    return () => { mounted = false; };
  }, [loadInbox]);

  useEffect(() => { void loadMessages(); }, [loadMessages]);
  useEffect(() => {
    if (!orgId || !accounts.some(account => !account.profile_photo_url) || profileSyncRequested.current) return;
    profileSyncRequested.current = true;
    void supabase.functions.invoke('instagram-boxapi', {body:{action:'sync_account_profiles'}});
  }, [orgId, accounts]);


  useEffect(() => {
    if (!orgId) return;
    let inboxTimer: ReturnType<typeof setTimeout> | undefined;
    let messageTimer: ReturnType<typeof setTimeout> | undefined;
    const queueInboxReload = () => {
      if (inboxTimer) clearTimeout(inboxTimer);
      inboxTimer = setTimeout(() => { void loadInbox(); }, 350);
    };
    const queueMessageReload = () => {
      if (messageTimer) clearTimeout(messageTimer);
      messageTimer = setTimeout(() => { void loadMessages(); }, 150);
    };
    const channel = supabase.channel(`instagram-inbox-events-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instagram_conversations', filter: `org_id=eq.${orgId}` }, queueInboxReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instagram_accounts', filter: `org_id=eq.${orgId}` }, queueInboxReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instagram_contacts', filter: `org_id=eq.${orgId}` }, queueInboxReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instagram_messages', filter: `org_id=eq.${orgId}` }, () => { queueMessageReload(); queueInboxReload(); })
      .subscribe();
    return () => {
      if (inboxTimer) clearTimeout(inboxTimer);
      if (messageTimer) clearTimeout(messageTimer);
      supabase.removeChannel(channel);
    };
  }, [loadInbox, loadMessages, orgId]);

  const send = async () => {
    if (!selectedConversation || (!draft.trim()&&!selectedShowcaseId&&!attachmentFiles.length&&!linkedAttachments.length)) return;
    if(!accountCanSend){message.warning('اعتبار این پیج پایان یافته؛ اطلاعات قبلی قابل مشاهده است.');return;}
    setSending(true);
    try {
      const prepared=[];for(const file of attachmentFiles)prepared.push(await prepareInstagramUpload(file));
      const uploaded=await uploadNoteAttachments('instagram_conversations',selectedConversation.id,prepared);
      const attachments=[...linkedAttachments,...uploaded];
      if(attachments.length>10)throw new Error('حداکثر ۱۰ پیوست انتخاب کنید.');
      attachments.forEach(item=>validateInstagramAttachment(item));
      const buttons = Array.isArray(selectedAccount?.settings?.default_buttons) ? selectedAccount.settings.default_buttons : [];
      const { data, error } = await supabase.functions.invoke('instagram-boxapi', { body: { action: 'send_message', idempotencyKey:sendRequestId.current, conversationId: selectedConversation.id, message: draft.trim(), replyToMessageId:replyTarget?.id, attachments, buttons: selectedShowcaseId ? [] : buttons, showcaseId: selectedShowcaseId } });
      if (error || data?.success === false) throw new Error(data?.message || error?.message || 'ارسال پیام ناموفق بود.');
      if(data?.queued)message.info('پیام در صف ارسال قرار گرفت.');
      setDraft('');setAttachmentFiles([]);setLinkedAttachments([]);setReplyTarget(null);
      setSelectedShowcaseId(undefined);
      await Promise.all([loadMessages(), loadInbox()]);
    } catch (error: any) { message.error(error?.message || 'ارسال پیام انجام نشد.'); }
    finally { setSending(false); }
  };
  const syncContactProfiles = async () => {
    setSyncingProfiles(true);
    try {
      const { data, error } = await supabase.functions.invoke('instagram-boxapi', { body: { action: 'sync_contact_profiles' } });
      if (error || data?.success === false) throw new Error(data?.message || error?.message || 'درخواست دریافت نام‌های کاربری ناموفق بود.');
      const queuedCount = Number(data?.queuedCount || 0);
      message.info(queuedCount ? `دریافت نام کاربری ${queuedCount.toLocaleString('fa-IR')} مخاطب درخواست شد؛ نتیجه از طریق وب‌هوک به‌روز می‌شود.` : 'مخاطب بدون نام کاربری برای دریافت وجود ندارد.');
    } catch (error: any) { message.error(error?.message || 'دریافت نام‌های کاربری ناموفق بود.'); }
    finally { setSyncingProfiles(false); }
  };

  const requestReplySuggestion = async (instruction: string) => {
    if (!selectedConversation || messages.length === 0) { message.warning('برای پیشنهاد پاسخ، ابتدا یک پیام دریافت‌شده لازم است.'); return; }
    setSuggestingReply(true);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', {
        body: {
          action: 'suggest_reply', channel: 'instagram', instruction: instruction || null,
          context: { route: '/instagram', mode: 'page', moduleId: 'instagram_conversations', recordId: selectedConversation.id, visibleRecordIds: [selectedConversation.id], selectedRecordIds: [selectedConversation.id] },
          recentMessages: messages.slice(-18).map((item, index) => ({ index: index + 1, role: item.direction === 'outbound' ? 'agent' : 'customer', direction: item.direction, author_name: item.direction === 'inbound' ? (selectedConversation.contacts?.display_name || selectedConversation.contacts?.username || 'مخاطب') : (item.sender?.full_name || 'کاربر سازمان'), created_at: item.created_at, text: item.content_text || '' })),
        },
      });
      if (error || !data?.success || !String(data?.suggestedReply || '').trim()) throw new Error(data?.message || error?.message || 'پیشنهاد پاسخ دریافت نشد.');
      setDraft(String(data.suggestedReply).trim());
    } catch (error: any) { message.error(error?.message || 'دریافت پیشنهاد پاسخ هوش مصنوعی ناموفق بود.'); }
    finally { setSuggestingReply(false); }
  };

  if (allowed === false) return <Empty className="mt-24" description="دسترسی به صندوق اینستاگرام برای شما فعال نیست." />;
  if (allowed === null) return <div className="flex h-full items-center justify-center"><Spin /></div>;

  return (
    <div className="instagram-inbox flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-slate-100 text-slate-800 shadow-sm dark:border-white/[0.07] dark:bg-[#101113] dark:text-slate-100" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 bg-white/90 px-4 py-3 backdrop-blur dark:border-white/[0.07] dark:bg-[#17191c]/95">
        <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-[rgba(var(--brand-500-rgb),0.10)] text-[rgb(var(--brand-700-rgb))] dark:bg-[rgba(var(--brand-300-rgb),0.12)] dark:text-[rgb(var(--brand-200-rgb))]"><InstagramOutlined /></span><div><div className="font-semibold">صندوق اینستاگرام</div><div className="text-[11px] text-slate-400">دایرکت، کامنت و پیام‌های دکمه‌دار پیج‌های متصل</div></div></div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto">
          <div className="instagram-surface-tabs" aria-label="بخش صندوق">
            <Button type="text" disabled={!permissions.direct} aria-pressed={surface === 'direct'} onClick={() => setSurface('direct')}>دایرکت‌ها</Button>
            <Button type="text" disabled={!permissions.comments} aria-pressed={surface === 'comments'} onClick={() => setSurface('comments')}>کامنت‌ها</Button>
          </div>
          <div className="instagram-toolbar flex items-center gap-2">
            <Tooltip title="به‌روزرسانی"><Button type="text" aria-label="به‌روزرسانی صندوق" icon={<ReloadOutlined />} onClick={() => void loadInbox()} loading={loading} /></Tooltip>
            <Tooltip title="گردش‌کارها"><Button type="text" aria-label="گردش‌کارهای اینستاگرام" icon={<ThunderboltOutlined />} onClick={() => setWorkflowsOpen(true)} /></Tooltip>
            <Tooltip title="اتصال پیج‌های اینستاگرام"><Button type="text" aria-label="اتصال پیج‌های اینستاگرام" icon={<LinkOutlined />} onClick={() => navigate(INSTAGRAM_CONNECTIONS_PATH)} /></Tooltip>
            <Dropdown trigger={['click']} menu={{ items: [
              { key: 'showcases', icon: <SettingOutlined />, label: 'پیام‌های دکمه‌دار', onClick: () => setShowcaseSettingsOpen(true) },
              ...(surface === 'direct' ? [{ key: 'profiles', icon: <UserSwitchOutlined />, label: syncingProfiles ? 'در حال دریافت نام‌ها…' : 'دریافت نام‌های کاربری', disabled: syncingProfiles, onClick: () => void syncContactProfiles() }] : []),
            ] }}><Button type="text" aria-label="سایر تنظیمات صندوق" icon={<MoreOutlined />} /></Dropdown>
          </div>
        </div>
      </div>
      {surface === 'comments' ? <InstagramCommentsPanel orgId={orgId} accounts={displayedAccounts} activeAccountId={activeAccountId} onAccountChange={setActiveAccountId} /> : <>
      <InstagramAccountsRail accounts={displayedAccounts} value={activeAccountId} onChange={setActiveAccountId} total={conversations.length} />
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[330px_minmax(0,1fr)]">
        <div className={`${mobileConversationListVisible ? 'block' : 'hidden'} min-h-0 overflow-y-auto border-l border-slate-200/70 bg-slate-50/90 dark:border-white/[0.07] dark:bg-[#131518] lg:block`}>
          <div className="sticky top-0 z-10 flex items-center gap-2 bg-slate-50 p-3 dark:bg-[#131518]">
            <Input value={search} onChange={event=>setSearch(event.target.value)} allowClear prefix={<SearchOutlined />} placeholder="جستجو در نام کاربری، مخاطب و پیام‌ها" aria-label="جستجوی گفتگوها" />
            <Popover trigger="click" placement="bottom" content={<div className="w-64" dir="rtl"><div className="mb-2">فیلتر برچسب</div><Select mode="multiple" className="w-full" allowClear value={tagFilter} onChange={setTagFilter} placeholder="انتخاب برچسب‌ها" options={Object.entries(tagCatalog).map(([id,tag])=>({value:id,label:tag.title}))} /></div>}>
              <Button icon={<FilterOutlined />} aria-label="فیلتر گفتگوها بر اساس برچسب" type={tagFilter.length?'primary':'default'} />
            </Popover>
          </div>
          <List loading={loading||searching} locale={{ emptyText: 'گفتگویی برای این حساب‌ها ثبت نشده است.' }} dataSource={visibleConversations} renderItem={(item) => {
            const username = String(item.contacts?.username || '').replace(/^@+/, '');
            const name = username ? `@${username}` : item.contacts?.display_name || 'کاربر اینستاگرام';
            const account = accounts.find((entry) => entry.id === item.account_id);
            return <List.Item role="option" aria-selected={item.id===activeConversationId} tabIndex={0} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setActiveConversationId(item.id);setMobileConversationListVisible(false);}}} className={`instagram-conversation-row mx-2 my-1 cursor-pointer rounded-2xl border-b-0 px-4 py-3.5 transition ${item.id === activeConversationId ? 'bg-[rgba(var(--brand-500-rgb),0.10)] shadow-sm dark:bg-[rgba(var(--brand-300-rgb),0.12)]' : 'hover:bg-white/80 dark:hover:bg-white/[0.045]'}`} onClick={() => { setActiveConversationId(item.id); setMobileConversationListVisible(false); }}>
              <List.Item.Meta className="!items-center" avatar={<Avatar size={44} src={cachedMedia(item.contact_id,'contact_avatar',item.contacts?.profile_photo_url).url}>{name[0]}</Avatar>} title={<div className="flex items-center justify-between gap-3"><span className="truncate font-medium">{name}</span><span className="shrink-0 text-[10px] text-slate-400">{formatTime(item.last_message_at)}</span></div>} description={<div className="pt-0.5"><div className="truncate">{item.last_message_preview || 'بدون پیام متنی'}</div><div className="mt-1.5 flex gap-1">{account ? <Tag className="m-0 !rounded-full !border-[rgba(var(--brand-500-rgb),0.24)] !bg-[rgba(var(--brand-500-rgb),0.10)] !text-[rgb(var(--brand-800-rgb))] dark:!border-[rgba(var(--brand-300-rgb),0.22)] dark:!bg-[rgba(var(--brand-300-rgb),0.12)] dark:!text-[rgb(var(--brand-200-rgb))]">@{account.username}</Tag> : null}<InstagramConversationTags values={item.tags} catalog={tagCatalog} compact /></div></div>} />
            </List.Item>;
          }} />
          {hasMoreConversations?<Button block type="text" loading={searching} onClick={()=>void loadConversationSearch(true)}>گفتگوهای بیشتر</Button>:null}
        </div>
        <div className={`${mobileConversationListVisible ? 'hidden' : 'flex'} min-h-0 flex-col lg:flex`}>
          {selectedConversation ? <>
            <div className="border-b border-slate-200/65 bg-white/90 px-3 py-2 dark:border-white/[0.07] dark:bg-[#17191c]/95">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Button className="lg:hidden instagram-action" type="text" aria-label="بازگشت به گفتگوها" icon={<ArrowRightOutlined />} onClick={() => setMobileConversationListVisible(true)} />
                  <Avatar src={selectedConversation.contacts?.profile_photo_url}>{(selectedConversation.contacts?.username || selectedConversation.contacts?.display_name || 'ا')[0]}</Avatar>
                  <div className="min-w-0"><div className="truncate font-semibold" dir={selectedConversation.contacts?.username ? 'ltr' : 'rtl'}>{selectedConversation.contacts?.username ? `@${selectedConversation.contacts.username}` : selectedConversation.contacts?.display_name || 'کاربر اینستاگرام'}</div><div className="text-xs text-slate-400">گفتگوی اینستاگرام</div></div>
                </div>
                <div className="instagram-toolbar flex shrink-0 gap-2">
                  {permissions.edit?<Tooltip title="اتصال به مشتری و لید"><Button type="text" icon={<LinkOutlined />} aria-label="اتصال گفتگو به مشتری و لید" onClick={()=>setConversationLinkOpen(true)} /></Tooltip>:null}
                  {permissions.edit||permissions.access?<Tooltip title="ویرایش گفتگو"><Button type="text" icon={<EditOutlined />} aria-label="ویرایش برچسب و دسترسی گفتگو" onClick={()=>setDetailsMode('edit')} /></Tooltip>:null}

                  <Dropdown trigger={['click']} menu={{items:[
                    {key:'lead',label:'ثبت لید جدید',icon:<UserAddOutlined />,onClick:()=>navigate('/marketing_leads/create',{state:{initialValues:{name:selectedConversation.contacts?.display_name || selectedConversation.contacts?.username || ''}}})},
                    {key:'invoice',label:'صدور فاکتور',icon:<FileAddOutlined />,onClick:()=>navigate('/invoices/create')},
                    {key:'task',label:'ثبت فعالیت',icon:<HistoryOutlined />,onClick:()=>navigate('/tasks/create',{state:{initialValues:{name:`پیگیری گفتگوی اینستاگرام ${selectedConversation.contacts?.display_name || selectedConversation.contacts?.username || ''}`}}})},
                    ...(permissions.edit ? [{key:'tags',label:'افزودن / حذف برچسب',icon:<TagOutlined />,onClick:()=>setDetailsMode('tags')}] : []),
                    ...(permissions.access ? [{key:'access',label:'تعیین دسترسی گفتگو',icon:<LockOutlined />,onClick:()=>setDetailsMode('access')}] : []),
                  ]}}><Button type="text" aria-label="اقدام‌های گفتگو" icon={<MoreOutlined />} /></Dropdown>
                </div>
              </div>
              <InstagramRelatedContacts conversationId={selectedConversation.id} revision={linkRevision} canEdit={permissions.edit} onEdit={()=>setConversationLinkOpen(true)} />
              {selectedConversation.tags?.length ? <div className="mt-1 flex gap-1 overflow-x-auto"><InstagramConversationTags values={selectedConversation.tags} catalog={tagCatalog} /></div> : null}
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[linear-gradient(180deg,rgba(248,250,252,0.94),rgba(241,245,249,0.82))] p-4 dark:bg-none dark:bg-[#101113]">{hasMoreMessages ? <div className="flex justify-center"><Button size="small" icon={<HistoryOutlined />} loading={loadingOlderMessages} onClick={() => void loadOlderMessages()}>مشاهده پیام‌های بیشتر</Button></div> : null}{messages.length ? messages.map(item=>{
              const outbound=item.direction==='outbound';
              const author=outbound?(item.provider_payload?.automated?'سیستم':item.sender?.full_name||'کاربر سازمان'):(selectedConversation.contacts?.display_name||selectedConversation.contacts?.username||'کاربر اینستاگرام');
              const original=instagramAttachment(item);
              const attachments=original.map((attachment,index)=>{
                const asset=cachedMedia(item.id,'message_attachment',attachment.url);
                const thumb=cachedMedia(item.id,'message_thumbnail',attachment.thumbnailUrl);
                return {...attachment,url:index===0?asset.url:attachment.url,thumbnailUrl:index===0?thumb.url:attachment.thumbnailUrl,sizeBytes:asset.sizeBytes||attachment.sizeBytes,mimeType:asset.mimeType||attachment.mimeType};
              });
              const event:TimelineEventDisplay={id:item.id,conversationKey:selectedConversation.id,sourceRow:item,kind:'instagram',direction:item.direction,author,text:item.content_text||'',time:formatDateTime(item.created_at),
                avatarUrl:outbound?item.sender?.avatar_url:cachedMedia(selectedConversation.contact_id,'contact_avatar',selectedConversation.contacts?.profile_photo_url).url,
                attachments:attachments.map(attachment=>({...attachment,kind:attachment.fileType as any})),liked:Boolean(item.metadata?.likes?.[profileId]),replyTo:item.reply_to_message_id};
              return <TimelineEventCard key={item.id} item={event} activeConversation={{channel:'instagram',avatarText:author[0],tone:'bg-slate-100 dark:bg-white/10',actions:accountCanSend?['reply','forward','activity']:['forward','activity']}}
                canLike={!outbound} likeTitle={event.liked?'لغو پسندیدن در سامانه':'پسندیدن در سامانه'}
                bindSender={!outbound&&!linkedConversationIds.has(selectedConversation.id)} onBindBotSender={()=>setConversationLinkOpen(true)}
                onReply={()=>setReplyTarget(item)} onForward={()=>navigate('/messages?tab=notes',{state:{aiForwardMessage:{content:item.content_text||'',attachments,relatedModuleId:'instagram_conversations',relatedRecordId:selectedConversation.id,sourceType:'instagram',sourceId:item.id}}})}
                onToggleLike={async()=>{const {error}=await supabase.rpc('instagram_like_message',{p_message:item.id,p_liked:!event.liked});if(error)message.error(error.message);else await loadMessages();}}
                onCreateActivity={()=>setActivityDraft({initialValues:{name:buildMessageActivityTitle({actorName:author,sourceLabel:'اینستاگرام'}),status:'todo',description:buildMessageActivityDescription({actorName:author,createdAtLabel:event.time,content:event.text,attachments,sourceLabel:'اینستاگرام'})},attachments,relatedModuleId:'instagram_conversations',relatedRecordId:selectedConversation.id,sourceLabel:author})}
                headerExtra={item.source_app==='studio'?<Tag>ارسال از استودیو کلام تازه</Tag>:null}>
                {item.story_interaction_type?<div className="mt-2 text-xs opacity-80">{instagramStoryLabel(item.story_interaction_type)}</div>:null}
                {item.shared_permalink?<a href={item.shared_permalink} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs underline">مشاهدهٔ محتوای اصلی</a>:null}
                {genericTemplateElements(item).map((element,index)=><div key={index} className="mt-2 rounded-xl border border-current/20 p-2">{element.title}<div className="text-xs opacity-80">{element.subtitle}</div></div>)}
              </TimelineEventCard>;
            }) : <Empty description="پیامی در این گفتگو ثبت نشده است." />}</div>
            <div className="border-t border-slate-200/55 bg-[rgba(248,250,252,0.78)] px-3 py-2.5 backdrop-blur-xl dark:border-white/[0.06] dark:!bg-[rgba(21,23,26,0.96)]">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Select
                  className="min-w-56"
                  size="small"
                  placeholder="ارسال پیام دکمه‌دار"
                  suffixIcon={<LinkOutlined />}
                  options={showcases.filter((showcase) => showcase.account_ids?.length ? showcase.account_ids.includes(selectedConversation.account_id) : !showcase.account_id || showcase.account_id === selectedConversation.account_id).map((showcase) => ({ value: showcase.id, label: showcase.name }))}
                  value={selectedShowcaseId}
                  onChange={(value) => { setSelectedShowcaseId(value); if (!draft.trim()) setDraft('اطلاعات موردنظر را برای شما ارسال می‌کنم.'); }}
                  allowClear
                  onClear={() => setSelectedShowcaseId(undefined)}
                />
                <span className="text-xs text-slate-400">متن، کارت و پیوست</span>
              </div>
              {!accountCanSend?<Alert type="info" showIcon className="mb-2" message="این گفتگو فقط خواندنی است؛ برای ارسال، اعتبار اتصال را تمدید کنید." />:null}
              {replyTarget?<div className="mb-2 flex items-center justify-between rounded-xl border border-slate-200 p-2 text-xs"><span>پاسخ به: {replyTarget.content_text||'پیام رسانه‌ای'}</span><Button type="text" icon={<CloseOutlined />} aria-label="لغو پاسخ" onClick={()=>setReplyTarget(null)} /></div>:null}
              <SharedNoteComposer value={draft} onChange={setDraft} onSubmit={() => void send()} placeholder="پاسخ به دایرکت اینستاگرام..." submitText="ارسال" submitLoading={sending} submitDisabled={!accountCanSend || sending || (!draft.trim()&&!selectedShowcaseId&&!attachmentFiles.length&&!linkedAttachments.length)} allowMentions={false} allowAttachments
                attachments={attachmentFiles} linkedAttachments={linkedAttachments} filePickerModuleId="instagram_conversations" filePickerRecordId={selectedConversation.id}
                onFilesSelected={files=>setAttachmentFiles(current=>[...current,...files])}
                onLinkedAttachmentsSelected={items=>setLinkedAttachments(current=>[...current,...items])}
                onRemoveAttachment={name=>setAttachmentFiles(current=>current.filter(file=>file.name!==name))}
                onRemoveLinkedAttachment={url=>setLinkedAttachments(current=>current.filter(item=>item.url!==url))} surfaceVariant="omni" extraActions={<><Button type="text" size="small" shape="circle" icon={<SnippetsOutlined />} title="پیام‌های آماده" onClick={() => setReadyTextOpen(true)} /><AiReplySuggestionAction disabled={!selectedConversation} loading={suggestingReply} onSubmit={requestReplySuggestion} /></>} />
            </div>
          </> : <Empty className="m-auto" description="یک گفتگو را انتخاب کنید." />}
        </div>
      </div>
      </>}
      {activityDraft?<React.Suspense fallback={<Spin />}><MessageActivityModalRuntime draft={activityDraft} profileId={profileId} onClose={()=>setActivityDraft(null)} /></React.Suspense>:null}
      <InstagramShowcasesSettingsModal open={showcaseSettingsOpen} onClose={() => setShowcaseSettingsOpen(false)} accounts={accounts.map((account) => ({ id: account.id, username: account.username }))} defaultAccountId={activeAccountId === 'all' ? null : activeAccountId} />
      <InstagramWorkflowsModal open={workflowsOpen} onClose={() => setWorkflowsOpen(false)} />
      <MessageComposerModal open={readyTextOpen} onCancel={() => setReadyTextOpen(false)} mode="template" record={selectedConversation || undefined} moduleId="instagram_conversations" templateOnlyTitle="پیام‌های آماده اینستاگرام" onApplyTemplate={(value) => { setDraft((current) => `${current}${current ? '\n' : ''}${value}`); setReadyTextOpen(false); }} />
      <InstagramConversationDetailsModal conversationId={selectedConversation?.id || ''} mode={detailsMode} canManageAccess={permissions.access} initialTags={selectedConversation?.tags || []} onClose={()=>setDetailsMode(null)} onSaved={loadInbox} />
      <InstagramConversationLinkModal open={conversationLinkOpen} conversationId={selectedConversation?.id || null} username={selectedConversation?.contacts?.username} contactName={selectedConversation?.contacts?.display_name || selectedConversation?.contacts?.username || null} onClose={() => setConversationLinkOpen(false)} onSaved={async()=>{setLinkRevision(value=>value+1);await loadInbox();}} onCreateCustomer={() => navigate('/customers/create', { state: { initialValues: { full_name: selectedConversation?.contacts?.display_name || selectedConversation?.contacts?.username || '', instagram_id: selectedConversation?.contacts?.username || '' } } })} />
    </div>
  );
};

export default InstagramInboxPage;
