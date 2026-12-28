import {useOptionalNotificationRuntime} from '../components/notifications/NotificationRuntimeProvider';
import UnreadCountBadge from '../components/notifications/UnreadCountBadge';
import {useQuery} from '@tanstack/react-query';
import ResilientImage from '../components/common/ResilientImage';
import InstagramConversationIdentity from '../components/instagram/InstagramConversationIdentity';
import {useInstagramUnreadMarkers} from '../hooks/useInstagramUnreadMarkers';
import TimelineEventCard, { type TimelineEventDisplay } from '../components/messaging/TimelineEventCard';
import { useInstagramMediaCache } from '../hooks/useInstagramMediaCache';
import { createInstagramRequestQueue } from '../utils/instagramRequestCoordinator';
import { toFaErrorMessage } from '../utils/errorMessageFa';
import {useInstagramSharedMedia} from '../hooks/useInstagramSharedMedia';
import { useInstagramConversationMessages, type InstagramMessage } from '../hooks/useInstagramConversationMessages';
import { instagramAttachment, instagramStoryLabel,instagramStoryId,instagramSharedMediaId,instagramMessageText,instagramUnavailableMessageLabel,isDirectExternalInstagramMediaUrl,resolveInstagramCachedDisplayUrl } from '../utils/instagramMediaPresentation';
import { normalizeSharedContent } from '../utils/messageSharedContent';
import { buildMessageActivityDescription, buildMessageActivityTitle } from '../utils/messageActivity';
import type { MessageActivityDraft } from '../components/notifications/messaging/MessageActivityModalRuntime';
const MessageActivityModalRuntime = React.lazy(()=>import('../components/notifications/messaging/MessageActivityModalRuntime'));
import InstagramConversationTags, { type InstagramTagCatalog } from '../components/instagram/InstagramConversationTags';
import { uploadNoteAttachments } from '../utils/noteAttachments';
import { prepareInstagramUpload } from '../utils/instagramUploads';
import { validateInstagramAttachment } from '../supabase/functions/_shared/instagram-media';
import type { NoteAttachment } from '../utils/noteContent';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, Avatar, Button, Checkbox, Empty, Dropdown, List, Select, Spin, Tag, Tooltip, Input, Popover, Alert } from 'antd';
import { EditOutlined, FilterOutlined, SearchOutlined, CloseOutlined, ArrowRightOutlined, FileAddOutlined, HistoryOutlined, InstagramOutlined, MailOutlined, LinkOutlined, MoreOutlined, ReloadOutlined, SettingOutlined, SnippetsOutlined, ThunderboltOutlined, UserSwitchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import InstagramRelatedContacts from '../components/instagram/InstagramRelatedContacts';
const InstagramConversationDetailsModal=React.lazy(()=>import('../components/instagram/InstagramConversationDetailsModal'));
import InstagramAccountsRail from '../components/instagram/InstagramAccountsRail';
import '../components/instagram/instagramInbox.css';
import { INSTAGRAM_CONNECTIONS_PATH } from '../utils/instagramConnections';
import { getInstagramDirectWindow, instagramDirectAppLink, readInstagramFunctionError } from '../utils/instagramDirectWindow';
import { supabase } from '../supabaseClient';
import SharedNoteComposer from '../components/notes/SharedNoteComposer';
const MessageComposerModal=React.lazy(()=>import('../components/MessageComposerModal'));
import AiReplySuggestionAction from '../components/notifications/messaging/AiReplySuggestionAction';
import { hasCurrentOrgPlanFeature } from '../utils/saasPlanFeatures';
import { fetchCurrentUserRoleContext } from '../utils/permissions';
const InstagramShowcasesSettingsModal=React.lazy(()=>import('../components/instagram/InstagramShowcasesSettingsModal'));
const InstagramCommentsPanel=React.lazy(()=>import('../components/instagram/InstagramCommentsPanel'));
const InstagramConversationLinkModal=React.lazy(()=>import('../components/instagram/InstagramConversationLinkModal'));
const InstagramWorkflowsModal=React.lazy(()=>import('../components/instagram/InstagramWorkflowsModal'));

type InstagramAccount = { id: string; provider_id: string; username: string; display_name?: string | null; profile_photo_url?: string | null; is_active?: boolean; created_at?:string; settings?: { catalog_id?: string | null; default_buttons?: Array<{ title?: string; url?: string }> } | null };
type InstagramConversation = { org_id?:string;unread_count?:number;manual_unread?:boolean;
  history_requested_at?:string|null;history_synced_at?:string|null;history_error?:string|null;
  id: string; account_id: string; contact_id: string; status: string; priority: string; tags: string[];
  last_message_preview?: string | null; last_message_at?: string | null; contacts?: { username?: string | null; display_name?: string | null; profile_photo_url?: string | null } | null;
};

type ShowcaseOption = { id: string; name: string; account_ids?: string[]; account_id?: string | null };

const formatTime = (value?: string | null) => value ? new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '';
const formatDateTime = (value?: string | null) => value ? new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : '';

const genericTemplateElements = (message: InstagramMessage): Array<{ title?: string; subtitle?: string; image_url?: string; buttons?: Array<{ title?: string }> }> => {
  const elements = (message.provider_payload as any)?.generic_template?.elements;
  return Array.isArray(elements) ? elements.slice(0, 10) : [];
};

const InstagramInboxPage: React.FC<{embedded?:boolean;directOnly?:boolean}> = ({embedded=false,directOnly=false}) => {
  const notifications=useOptionalNotificationRuntime();
  const unreadHold=useRef<string|null>(null),lastRead=useRef('');
  const [readIntent,setReadIntent]=useState(0),[pageFocused,setPageFocused]=useState(()=>typeof document!=='undefined'&&document.visibilityState==='visible');
  const [desktop,setDesktop]=useState(()=>window.matchMedia('(min-width:1024px)').matches);
  useEffect(()=>{const media=window.matchMedia('(min-width:1024px)');const update=()=>setDesktop(media.matches);const focus=()=>{setPageFocused(document.visibilityState==='visible');setReadIntent(n=>n+1);};media.addEventListener('change',update);document.addEventListener('visibilitychange',focus);window.addEventListener('focus',focus);return()=>{media.removeEventListener('change',update);document.removeEventListener('visibilitychange',focus);window.removeEventListener('focus',focus);};},[]);
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [permissions, setPermissions] = useState({ direct: false, comments: false, edit: false, access: false, reply:false, commentsReply:false });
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
  const [searchError,setSearchError]=useState('');
  const searchGeneration=useRef(0);
  const searchQueue=useRef(createInstagramRequestQueue<InstagramConversation[]>());
  const [linkedConversationIds,setLinkedConversationIds]=useState<Set<string>>(new Set());
  useEffect(()=>{
    const trimmed=search.trim();
    if(trimmed.length===1)return;
    const delay=trimmed?450:0;
    const timer=setTimeout(()=>setSearchQuery(trimmed),delay);
    return()=>clearTimeout(timer);
  },[search]);
  const profileSyncRequested = useRef(false);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [orgId, setOrgId] = useState('');
  const [tagCatalog,setTagCatalog]=useState<InstagramTagCatalog>({});

  const [accounts, setAccounts] = useState<InstagramAccount[]>([]);
  const [conversations, setConversations] = useState<InstagramConversation[]>([]);
  const [activeAccountId, setActiveAccountId] = useState('all');
  const [refreshingThread,setRefreshingThread]=useState('');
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
  const [realtimeConnected,setRealtimeConnected]=useState(false);
  const [surface, setSurface] = useState<'direct' | 'comments'>('direct');
  const [mobileConversationListVisible, setMobileConversationListVisible] = useState(true);
  const [conversationLinkOpen, setConversationLinkOpen] = useState(false);
  const [workflowsOpen, setWorkflowsOpen] = useState(false);

  const {messages,refresh:loadMessages,loadOlder:loadOlderMessages,hasMore:hasMoreMessages,loading:messagesLoading,loadingOlder:loadingOlderMessages,error:messagesError}=useInstagramConversationMessages(orgId,profileId,permissions.direct&&surface==='direct'?activeConversationId:'',!realtimeConnected);
  const openConversation=useCallback((id:string)=>{
    unreadHold.current=null;lastRead.current='';setReadIntent(n=>n+1);setActiveConversationId(id);setMobileConversationListVisible(false);
    const url=new URL(window.location.href);if(url.searchParams.has('recipient')){url.searchParams.delete('recipient');window.history.replaceState(window.history.state,'',url);}
  },[]);
  const searchKey=JSON.stringify([orgId,profileId,searchQuery,activeAccountId,tagFilter]);
  const currentSearchKey=useRef(searchKey);currentSearchKey.current=searchKey;
  const conversationCount=useRef(conversations.length);conversationCount.current=conversations.length;
  const listedConversation=conversations.find(item=>item.id===activeConversationId)||null;
  const activeRecord=useQuery({queryKey:['instagram-active-record',orgId,profileId,activeConversationId],enabled:Boolean(orgId&&profileId&&activeConversationId&&!listedConversation),keepPreviousData:false,staleTime:0,
    queryFn:async()=>{const {data,error}=await supabase.from('instagram_conversations').select('id,org_id,account_id,contact_id,status,priority,tags,last_message_preview,last_message_at,history_requested_at,history_synced_at,history_error,contacts:contact_id(username,display_name,profile_photo_url)').eq('org_id',orgId).eq('id',activeConversationId).maybeSingle();if(error)throw error;return data as InstagramConversation|null;}});
  const selectedConversation=listedConversation||(activeRecord.data?.id===activeConversationId&&activeRecord.data.org_id===orgId?activeRecord.data:null);
  const sharedMedia=useInstagramSharedMedia(orgId,profileId,selectedConversation?.account_id||'',messages);
  const unreadMessageIds=useInstagramUnreadMarkers([orgId,profileId,activeConversationId].join(':'),messages,selectedConversation?.unread_count||0);

  const selectedAccount = useMemo(() => selectedConversation ? accounts.find((item) => item.id === selectedConversation.account_id) || null : null, [accounts, selectedConversation]);
  const visibleConversations = useMemo(() => activeAccountId === 'all' ? conversations : conversations.filter((item) => item.account_id === activeAccountId), [activeAccountId, conversations]);
  const mediaIds=useMemo(()=>[...messages.map(row=>row.id),...[...sharedMedia.values()].map(row=>row.id),selectedConversation?.contact_id,...accounts.map(row=>row.id),...conversations.map(row=>row.contact_id)],[accounts,conversations,messages,selectedConversation?.contact_id,sharedMedia]);
  const cachedMedia=useInstagramMediaCache(orgId,mediaIds);
  const displayedAccounts=accounts.map(account=>({...account,profile_photo_url:resolveInstagramCachedDisplayUrl(cachedMedia(account.id,'account_avatar',account.profile_photo_url),account.profile_photo_url)}));
  const writableAccountIds=useMemo(()=>capacity?.enabled&&!capacity?.readonly?
    accounts.filter(account=>account.is_active!==false).sort((a,b)=>(a.created_at||'').localeCompare(b.created_at||'')||a.id.localeCompare(b.id)).slice(0,capacity.unlimited?accounts.length:Math.max(0,Number(capacity.total)||0)).map(account=>account.id):[],[accounts,capacity]);
  const pageWritable=Boolean(selectedAccount&&writableAccountIds.includes(selectedAccount.id));
  const latestInboundId=useMemo(()=>{let latest:InstagramMessage|undefined;for(const item of messages)if(item.direction==='inbound'&&(!latest||item.created_at>latest.created_at))latest=item;return latest?.id||'';},[messages]);
  const directWindowQuery=useQuery({queryKey:['instagram-direct-window',orgId,profileId,activeConversationId,latestInboundId],enabled:Boolean(orgId&&profileId&&activeConversationId&&surface==='direct'),staleTime:30_000,keepPreviousData:false,
    queryFn:async()=>{const {data,error}=await supabase.from('instagram_conversations').select('id,last_eligible_inbound_at').eq('org_id',orgId).eq('id',activeConversationId).maybeSingle();if(error)throw error;return (data?.last_eligible_inbound_at as string|null|undefined)??null;}});
  const [windowClock,setWindowClock]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setWindowClock(Date.now()),60_000);return()=>window.clearInterval(timer);},[]);
  const directWindow=useMemo(()=>getInstagramDirectWindow(directWindowQuery.isSuccess?directWindowQuery.data:undefined,windowClock),[directWindowQuery.isSuccess,directWindowQuery.data,windowClock]);
  const directWindowClosed=directWindow.status==='closed';
  const supportOnly=directWindow.status==='support';
  const [supportConfirmation,setSupportConfirmation]=useState<string|null>(null);
  const confirmedSupport=Boolean(activeConversationId && supportConfirmation===activeConversationId);
  useEffect(()=>{setSupportConfirmation(null);},[orgId,profileId,activeConversationId,supportOnly]);
  const [invoiceConversation, setInvoiceConversation] = useState<string | null>(null);
  const invoiceRequest = useRef(0);
  useEffect(() => {
    setInvoiceConversation(null);
    setConversationLinkOpen(false);
    return () => { invoiceRequest.current++; };
  }, [activeConversationId, orgId]);
  const openInvoice = (customerId: string) => navigate('/invoices/create', {
    state: { initialValues: { customer_id: customerId } },
  });
  const startInvoice = async () => {
    if (!selectedConversation || !orgId) return;
    const request = ++invoiceRequest.current;
    const { data, error } = await supabase.rpc('instagram_identity_links', { p_conversation: selectedConversation.id });
    if (request !== invoiceRequest.current) return;
    if (error) return message.error('بررسی اتصال مشتری انجام نشد. دوباره تلاش کنید.');
    const customers = (data || []).filter((row: any) => row.target_module_id === 'customers' && row.target_record_id);
    if (customers.length === 1) return openInvoice(customers[0].target_record_id);
    if (!permissions.edit || !pageWritable) return message.warning('برای تعیین مشتری فاکتور، مجوز ویرایش اتصال گفتگو لازم است.');
    setInvoiceConversation(selectedConversation.id);
    setConversationLinkOpen(true);
  };
  const accountCanSend=permissions.reply&&pageWritable;
  const canCompose=accountCanSend&&!directWindowClosed;
  const loadConversationSearch=useCallback(async(append=false,silent=false)=>{
    if(!orgId||!profileId||!allowed||!permissions.direct||surface!=='direct')return;
    const generation=++searchGeneration.current;if(!silent){setSearching(true);setSearchError('');}
    try {
      const offset=append?conversationCount.current:0;
      const rows=await searchQueue.current.request(JSON.stringify([searchKey,offset]),async signal=>{
        const {data,error}=await supabase.rpc('instagram_search_conversations',{p_query:searchQuery,p_account:activeAccountId==='all'?null:activeAccountId,p_tags:tagFilter,p_offset:offset,p_limit:51}).abortSignal(signal);
        if(error)throw error;return (data||[]) as InstagramConversation[];
      },silent);
      if(searchKey!==currentSearchKey.current)return;
      setSearchError('');
      setHasMoreConversations(rows.length>50);
      setConversations(current=>append?[...current,...rows.slice(0,50).filter(row=>!current.some(old=>old.id===row.id))]:rows.slice(0,50));
      const recipient=new URLSearchParams(window.location.search).get('recipient')?.replace(/^@/,'').toLowerCase();
      let match=recipient?rows.find(row=>row.contacts?.username?.toLowerCase()===recipient):null;
      if(recipient&&!match&&!append){
        const result=await supabase.from('instagram_conversations')
          .select('id,org_id,account_id,contact_id,status,priority,tags,last_message_preview,last_message_at,contacts:contact_id!inner(username,display_name,profile_photo_url)')
          .eq('org_id',orgId).eq('contacts.username',recipient).order('last_message_at',{ascending:false}).limit(1);
        if(result.error)throw result.error;
        if(generation!==searchGeneration.current||searchKey!==currentSearchKey.current)return;
        match=result.data?.[0] as InstagramConversation||null;
        if(match){const matched=match;setConversations(current=>current.some(row=>row.id===matched.id)?current:[matched,...current]);}
      }
      setActiveConversationId(current=>recipient&&!append?match?.id||'':current||rows[0]?.id||'');
      if(match)setMobileConversationListVisible(false);
    }catch(error:any){if(error?.name!=='AbortError'&&generation===searchGeneration.current&&searchKey===currentSearchKey.current){const text=toFaErrorMessage(error,'جستجوی گفتگوها انجام نشد.');setSearchError(text);message.error(text);}}
    finally{if(generation===searchGeneration.current)setSearching(false);}
  },[orgId,profileId,allowed,permissions.direct,surface,searchKey,message]);
  const conversationRefreshRef=useRef<()=>Promise<void>>(async()=>{});
  conversationRefreshRef.current=()=>loadConversationSearch(false,true);
  useEffect(()=>{
    setConversations([]);setActiveConversationId('');setHasMoreConversations(false);
    return()=>{searchGeneration.current++;searchQueue.current.cancel();};
  },[orgId,profileId]);
  useEffect(()=>{
    if(allowed&&permissions.direct&&surface==='direct')void loadConversationSearch();
    else {searchGeneration.current++;searchQueue.current.cancel();setSearching(false);}
  },[orgId,profileId,searchKey,allowed,permissions.direct,surface]);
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

  const loadInbox = useCallback(async (silent=false,refreshConversations=true) => {
    if(!silent)setLoading(true);
    try {
      const [accountResponse, showcaseResponse, tagsResponse] = await Promise.all([
        supabase.from('instagram_accounts').select('id,provider_id,username,display_name,profile_photo_url,is_active,created_at,settings').order('username'),
        supabase.from('instagram_product_showcases').select('id,name,account_id,account_ids').eq('is_active', true).order('name').limit(100),
        supabase.from('tags').select('id,title,color').order('title').limit(200),
      ]);
      if (accountResponse.error) throw accountResponse.error;
      if(tagsResponse.error)throw tagsResponse.error;
      setTagCatalog(Object.fromEntries((tagsResponse.data||[]).map(tag=>[tag.id,{title:tag.title,color:tag.color}])));
      setAccounts((accountResponse.data || []) as InstagramAccount[]);
      setShowcases((showcaseResponse.data || []) as ShowcaseOption[]);
      if(refreshConversations)await conversationRefreshRef.current();
    } catch (error: any) {
      message.error(error?.message || 'بارگذاری گفتگوهای اینستاگرام انجام نشد.');
    } finally { if(!silent)setLoading(false); }
  }, [message]);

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
      setPermissions({ direct, comments, commentsReply:isSaasAdmin||role?.permissions?.instagram_comments?.fields?.reply===true, reply:isSaasAdmin || role?.permissions?.instagram_conversations?.fields?.reply===true, edit: isSaasAdmin || role?.permissions?.instagram_conversations?.edit === true,
        access: isSaasAdmin || role?.permissions?.instagram_conversations?.fields?.manage_access === true });
      setProfileId(String(role?.userId||''));
      void supabase.rpc('get_current_instagram_capacity').then(({data})=>setCapacity(data));
      setAllowed(Boolean(hasFeature && (direct || comments)));
      if(!hasFeature&&(direct||comments))void supabase.from('instagram_accounts').select('id').limit(1).then(({data})=>{
        if(mounted&&data?.length){setAllowed(true);void loadInbox(false,false);}
      });
      setOrgId(String(role?.orgId || ''));
      if (!direct && comments) setSurface('comments');
      if (hasFeature && (direct || comments)) void loadInbox(false,false);
      else setLoading(false);
    });
    return () => { mounted = false; };
  }, [loadInbox]);

  useEffect(() => {
    if (!orgId || !accounts.some(account => !account.profile_photo_url) || profileSyncRequested.current) return;
    profileSyncRequested.current = true;
    void supabase.functions.invoke('instagram-boxapi', {body:{action:'sync_account_profiles'}});
  }, [orgId, accounts]);


  useEffect(() => {
    if (!orgId) return;
    let inboxTimer: ReturnType<typeof setTimeout> | undefined;
    const queueInboxReload = (delay = 500) => {
      if (inboxTimer) clearTimeout(inboxTimer);
      inboxTimer = setTimeout(() => { void conversationRefreshRef.current(); }, delay);
    };
    const channel = supabase.channel(`instagram-inbox-events-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instagram_accounts', filter: `org_id=eq.${orgId}` }, ()=>void loadInbox(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'instagram_contacts', filter: `org_id=eq.${orgId}` }, ()=>queueInboxReload(1200));
    if(!notifications.ready)channel.on('postgres_changes',{event:'*',schema:'public',table:'instagram_conversations',filter:`org_id=eq.${orgId}`},()=>queueInboxReload(500));
    channel.subscribe();
    return () => {
      if (inboxTimer) clearTimeout(inboxTimer);
      supabase.removeChannel(channel);
    };
  }, [loadInbox, orgId,notifications.ready]);

  useEffect(()=>{
    setRealtimeConnected(false);
    if(!orgId||!activeConversationId||!permissions.direct||surface!=='direct')return;
    let disposed=false,timer:ReturnType<typeof setTimeout>|undefined;
    const channel=supabase.channel(`instagram-active-messages-${orgId}-${activeConversationId}`)
      .on('postgres_changes',{event:'*',schema:'public',table:'instagram_messages',filter:`conversation_id=eq.${activeConversationId}`},()=>{
        if(timer)clearTimeout(timer);timer=setTimeout(()=>void loadMessages(),150);
      }).subscribe(status=>{if(!disposed)setRealtimeConnected(status==='SUBSCRIBED');});
    return()=>{disposed=true;if(timer)clearTimeout(timer);supabase.removeChannel(channel);};
  },[orgId,activeConversationId,permissions.direct,surface,loadMessages]);

  useEffect(()=>{
    if(!orgId||!profileId||!activeConversationId||!permissions.direct||surface!=='direct'||!pageFocused||(!desktop&&mobileConversationListVisible))return;
    let disposed=false;
    const sync=()=>{if(document.visibilityState==='visible')void supabase.functions.invoke('instagram-boxapi',{body:{action:'sync_conversation_history',conversationId:activeConversationId}})
      .then(({data,error})=>{if(!disposed&&!error&&data?.queued)void loadMessages();});};
    // The server claim throttles provider calls; messages sent from the Instagram app arrive through this history pull.
    sync();const timer=window.setInterval(sync,90_000);return()=>{disposed=true;window.clearInterval(timer);};
  },[orgId,profileId,activeConversationId,permissions.direct,surface,pageFocused,desktop,mobileConversationListVisible,loadMessages]);
  const refreshThread = async () => {
    const thread = activeConversationId;
    if (!thread || refreshingThread) return;
    setRefreshingThread(thread);
    try {
      const sync = await supabase.functions.invoke('instagram-boxapi',{body:{action:'sync_conversation_history',conversationId:thread}})
        .catch(()=>({error:true}));
      if (activeThreadRef.current!==thread) return;
      const latest=await loadMessages();
      if (latest.error) message.error('دریافت پیام‌ها ناموفق بود.');
      else if(sync.error) message.warning('پیام‌های ذخیره‌شده به‌روز شد. همگام‌سازی با اینستاگرام انجام نشد.');
    } finally { setRefreshingThread(''); }
  };
  const activeThreadRef=useRef(activeConversationId);
  activeThreadRef.current=activeConversationId;
  const lastNotificationRevisionRef=useRef(notifications.revisions.instagram_messages);
  useEffect(()=>{
    if(lastNotificationRevisionRef.current===notifications.revisions.instagram_messages)return;
    lastNotificationRevisionRef.current=notifications.revisions.instagram_messages;
    void conversationRefreshRef.current();
  },[notifications.revisions.instagram_messages]);

  const readTarget=useMemo(()=>messages.filter(item=>item.direction==='inbound').reduce<InstagramMessage|undefined>((latest,item)=>!latest||Number(item.inbound_sequence||0)>Number(latest.inbound_sequence||0)?item:latest,undefined), [messages]);
  useEffect(()=>{unreadHold.current=null;lastRead.current='';},[activeConversationId]);
  useEffect(()=>{
    if(!activeConversationId||!readTarget||messagesLoading||!pageFocused||(!desktop&&mobileConversationListVisible)||unreadHold.current===activeConversationId)return;
    const key=[orgId,profileId,activeConversationId,readTarget.id].join(':');if(lastRead.current===key)return;lastRead.current=key;
    void notifications.markCommunicationRead('instagram','instagram:'+activeConversationId,[readTarget]).then(ok=>{if(ok)void conversationRefreshRef.current();else if(lastRead.current===key)lastRead.current='';});
  },[orgId,profileId,activeConversationId,readTarget?.id,messagesLoading,pageFocused,desktop,mobileConversationListVisible,readIntent,notifications.markCommunicationRead]);
  const markUnread=async()=>{const id=activeConversationId;unreadHold.current=id;try{
    const {data,error}=await supabase.rpc('mark_messaging_unread_v2',{p_channel:'instagram',p_conversation_key:'instagram:'+id});if(error||data===false)throw error||new Error('امکان تغییر وضعیت خواندن وجود ندارد.');
    await notifications.refreshSummary();await conversationRefreshRef.current();
  }catch(error:any){unreadHold.current=null;message.error(error?.message||'تغییر وضعیت خواندن ناموفق بود.');}};

  const send = async () => {
    if (!selectedConversation || (!draft.trim()&&!selectedShowcaseId&&!attachmentFiles.length&&!linkedAttachments.length)) return;
    if(!accountCanSend){message.warning('اعتبار این پیج پایان یافته؛ اطلاعات قبلی قابل مشاهده است.');return;}
    if(directWindowClosed){message.warning('برای پاسخ، ابتدا باید پیام تازه‌ای از مخاطب دریافت شود.');return;}
    if(supportOnly&&!confirmedSupport){message.warning('لطفاً تأیید کنید که پاسخ دستی و مرتبط با درخواست مخاطب است.');return;}
    setSending(true);
    try {
      const prepared=[];for(const file of attachmentFiles)prepared.push(await prepareInstagramUpload(file));
      const uploaded=await uploadNoteAttachments('instagram_conversations',selectedConversation.id,prepared);
      const attachments=[...linkedAttachments,...uploaded];
      if(attachments.length>10)throw new Error('حداکثر ۱۰ پیوست انتخاب کنید.');
      attachments.forEach(item=>validateInstagramAttachment(item));
      const buttons = Array.isArray(selectedAccount?.settings?.default_buttons) ? selectedAccount.settings.default_buttons : [];
      const { data, error } = await supabase.functions.invoke('instagram-boxapi', { body: { action: 'send_message', idempotencyKey:sendRequestId.current, conversationId: selectedConversation.id, message: draft.trim(), replyToMessageId:replyTarget?.id, attachments, buttons: supportOnly||selectedShowcaseId ? [] : buttons, showcaseId: supportOnly?undefined:selectedShowcaseId, humanSupportReply:supportOnly&&confirmedSupport } });
      if (error || data?.success === false) throw new Error(await readInstagramFunctionError(error,data,'ارسال پیام ناموفق بود؛ اتصال اینترنت را بررسی و دوباره تلاش کنید.'));
      if(data?.duplicate)message.info('همین پیام لحظاتی پیش برای این مخاطب ارسال شده بود؛ دوباره ارسال نشد.');
      else if(data?.queued)message.info('پیام در صف ارسال قرار گرفت.');
      setDraft('');setAttachmentFiles([]);setLinkedAttachments([]);setReplyTarget(null);setSupportConfirmation(null);
      setSelectedShowcaseId(undefined);
      await Promise.all([loadMessages(), loadInbox()]);
    } catch (error: any) { message.error(error?.message || 'ارسال پیام انجام نشد.'); void directWindowQuery.refetch(); }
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
      {!embedded?<div className="instagram-inbox-header flex items-center justify-between gap-3 border-b border-slate-200/70 bg-white/90 px-4 py-3 backdrop-blur dark:border-white/[0.07] dark:bg-[#17191c]/95">
        <div className="instagram-inbox-heading flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-[rgba(var(--brand-500-rgb),0.10)] text-[rgb(var(--brand-700-rgb))] dark:bg-[rgba(var(--brand-300-rgb),0.12)] dark:text-[rgb(var(--brand-200-rgb))]"><InstagramOutlined /></span><div><div className="font-semibold">صندوق اینستاگرام</div><div className="text-[11px] text-slate-400">دایرکت، کامنت و پیام‌های دکمه‌دار پیج‌های متصل</div></div></div>
        <div className="instagram-inbox-controls flex min-w-0 items-center justify-between gap-2">
          <div className="instagram-surface-tabs" aria-label="بخش صندوق">
            <Button type="text" disabled={!permissions.direct} aria-pressed={surface === 'direct'} onClick={() => setSurface('direct')}>دایرکت‌ها <UnreadCountBadge count={Number(notifications.summary.instagram_messages||0)} className="!bg-[#c0392b]" /></Button>
            <Button type="text" disabled={!permissions.comments} aria-pressed={surface === 'comments'} onClick={() => setSurface('comments')}>کامنت‌ها</Button>
          </div>
          <div className="instagram-toolbar flex items-center gap-2">
            <Tooltip title="به‌روزرسانی"><Button className="instagram-refresh" type="text" aria-label="به‌روزرسانی صندوق" icon={<ReloadOutlined />} onClick={() => void loadInbox()} loading={loading} /></Tooltip>
            <Tooltip title="گردش‌کارها"><Button type="text" aria-label="گردش‌کارهای اینستاگرام" icon={<ThunderboltOutlined />} onClick={() => setWorkflowsOpen(true)} /></Tooltip>
            <Tooltip title="اتصال پیج‌های اینستاگرام"><Button type="text" aria-label="اتصال پیج‌های اینستاگرام" icon={<LinkOutlined />} onClick={() => navigate(INSTAGRAM_CONNECTIONS_PATH)} /></Tooltip>
            <Dropdown trigger={['click']} menu={{ items: [
              { key:'refresh',icon:<ReloadOutlined />,label:'به‌روزرسانی صندوق',onClick:()=>void loadInbox() },
              { key: 'showcases', icon: <SettingOutlined />, label: 'پیام‌های دکمه‌دار', onClick: () => setShowcaseSettingsOpen(true) },
              ...(surface === 'direct' ? [{ key: 'profiles', icon: <UserSwitchOutlined />, label: syncingProfiles ? 'در حال دریافت نام‌ها…' : 'دریافت نام‌های کاربری', disabled: syncingProfiles, onClick: () => void syncContactProfiles() }] : []),
            ] }}><Button type="text" aria-label="سایر تنظیمات صندوق" icon={<MoreOutlined />} /></Dropdown>
          </div>
        </div>
      </div>:null}
      {surface === 'comments' && !directOnly ? <React.Suspense fallback={<Spin />}><InstagramCommentsPanel writableAccountIds={permissions.commentsReply?writableAccountIds:[]} orgId={orgId} accounts={displayedAccounts} activeAccountId={activeAccountId} onAccountChange={setActiveAccountId} /></React.Suspense> : <>
      <InstagramAccountsRail accounts={displayedAccounts} value={activeAccountId} onChange={setActiveAccountId} total={conversations.length} />
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[330px_minmax(0,1fr)]">
        <div className={`${mobileConversationListVisible ? 'block' : 'hidden'} min-h-0 overflow-y-auto border-l border-slate-200/70 bg-slate-50/90 dark:border-white/[0.07] dark:bg-[#131518] lg:block`}>
          <div className="sticky top-0 z-10 flex items-center gap-2 bg-slate-50 p-3 dark:bg-[#131518]">
            <Input value={search} onChange={event=>setSearch(event.target.value)} onPressEnter={()=>setSearchQuery(search.trim())} allowClear prefix={<SearchOutlined />} placeholder="جستجو در نام کاربری، مخاطب و پیام‌ها" aria-label="جستجوی گفتگوها" />
            <Popover trigger="click" placement="bottom" content={<div className="w-64" dir="rtl"><div className="mb-2">فیلتر برچسب</div><Select mode="multiple" className="w-full" allowClear value={tagFilter} onChange={setTagFilter} placeholder="انتخاب برچسب‌ها" options={Object.entries(tagCatalog).map(([id,tag])=>({value:id,label:tag.title}))} /></div>}>
              <Button icon={<FilterOutlined />} aria-label="فیلتر گفتگوها بر اساس برچسب" type={tagFilter.length?'primary':'default'} />
            </Popover>
          </div>
          {searchError?<Alert className="mx-3 mb-2" type="warning" showIcon message={searchError} action={<Button size="small" onClick={()=>void loadConversationSearch()}>تلاش دوباره</Button>} />:null}
          <List loading={loading||searching} locale={{ emptyText: searchQuery ? 'نتیجه‌ای برای جستجوی شما پیدا نشد.' : 'گفتگویی برای این حساب‌ها ثبت نشده است.' }} dataSource={visibleConversations} renderItem={(item) => {
            const username = String(item.contacts?.username || '').replace(/^@+/, '');
            const name = username ? `@${username}` : item.contacts?.display_name || 'کاربر اینستاگرام';
            const account = accounts.find((entry) => entry.id === item.account_id);
            const avatarSrc = resolveInstagramCachedDisplayUrl(cachedMedia(item.contact_id,'contact_avatar',item.contacts?.profile_photo_url),item.contacts?.profile_photo_url);
            return <List.Item role="option" aria-selected={item.id===activeConversationId} tabIndex={0} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();openConversation(item.id);}}} className={`instagram-conversation-row mx-2 my-1 cursor-pointer rounded-2xl border-b-0 px-4 py-3.5 transition ${item.id === activeConversationId ? 'bg-[rgba(var(--brand-500-rgb),0.10)] shadow-sm dark:bg-[rgba(var(--brand-300-rgb),0.12)]' : 'hover:bg-white/80 dark:hover:bg-white/[0.045]'}`} onClick={() => { openConversation(item.id); }}>
              <List.Item.Meta className="!items-center" avatar={<Avatar size={44} src={avatarSrc||undefined}>{name[0]}</Avatar>} title={<div className="flex items-center justify-between gap-3"><span className={`truncate ${Number(item.unread_count)>0?'font-bold text-slate-950 dark:text-white':'font-medium'}`}>{name}</span><UnreadCountBadge count={Number(item.unread_count||0)} dot={item.manual_unread} className="!bg-[#c0392b]" /><span className="shrink-0 text-[10px] text-slate-400">{formatTime(item.last_message_at)}</span></div>} description={<div className="pt-0.5"><div className="truncate">{item.last_message_preview || 'بدون پیام متنی'}</div><div className="mt-1.5 flex gap-1">{account ? <Tag className="m-0 !rounded-full !border-[rgba(var(--brand-500-rgb),0.24)] !bg-[rgba(var(--brand-500-rgb),0.10)] !text-[rgb(var(--brand-800-rgb))] dark:!border-[rgba(var(--brand-300-rgb),0.22)] dark:!bg-[rgba(var(--brand-300-rgb),0.12)] dark:!text-[rgb(var(--brand-200-rgb))]">@{account.username}</Tag> : null}<InstagramConversationTags values={item.tags} catalog={tagCatalog} compact /></div></div>} />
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
                  <InstagramConversationIdentity key={activeConversationId} username={selectedConversation.contacts?.username} name={selectedConversation.contacts?.display_name} photo={resolveInstagramCachedDisplayUrl(cachedMedia(selectedConversation.contact_id,'contact_avatar',selectedConversation.contacts?.profile_photo_url),selectedConversation.contacts?.profile_photo_url)} />
                </div>
                <div className="instagram-toolbar instagram-thread-actions flex shrink-0 gap-1">
                  <Tooltip title="به‌روزرسانی پیام‌ها"><Button type="text" shape="circle" icon={<ReloadOutlined />} aria-label="به‌روزرسانی پیام‌های گفتگو" loading={refreshingThread===activeConversationId} onClick={()=>void refreshThread()} /></Tooltip>
                  <Tooltip title="علامت‌زدن به عنوان خوانده‌نشده"><Button type="text" shape="circle" icon={<MailOutlined />} aria-label="علامت‌زدن گفتگو به عنوان خوانده‌نشده" onClick={()=>void markUnread()} /></Tooltip>
                  {permissions.edit&&pageWritable?<Tooltip title="اتصال به مشتری و لید"><Button type="text" icon={<LinkOutlined />} aria-label="اتصال گفتگو به مشتری و لید" onClick={()=>setConversationLinkOpen(true)} /></Tooltip>:null}
                  {(permissions.edit||permissions.access)&&pageWritable?<Tooltip title="ویرایش گفتگو"><Button type="text" icon={<EditOutlined />} aria-label="ویرایش برچسب و دسترسی گفتگو" onClick={()=>setDetailsMode('edit')} /></Tooltip>:null}

                  <Dropdown trigger={['click']} menu={{items:[
                    {key:'invoice',label:'صدور فاکتور',icon:<FileAddOutlined />,onClick:()=>void startInvoice()},
                    {key:'task',label:'ثبت فعالیت',icon:<HistoryOutlined />,onClick:()=>navigate('/tasks/create',{state:{initialValues:{name:`پیگیری گفتگوی اینستاگرام ${selectedConversation.contacts?.display_name || selectedConversation.contacts?.username || ''}`}}})},
                  ]}}><Button type="text" aria-label="اقدام‌های گفتگو" icon={<MoreOutlined />} /></Dropdown>
                </div>
              </div>
              <InstagramRelatedContacts conversationId={selectedConversation.id} revision={linkRevision} canEdit={permissions.edit&&pageWritable} hideEmptyAction onEdit={()=>setConversationLinkOpen(true)} />
              {selectedConversation.tags?.length ? <div className="mt-1 flex gap-1 overflow-x-auto"><InstagramConversationTags values={selectedConversation.tags} catalog={tagCatalog} /></div> : null}
            </div>
            <div key={`${orgId}:${profileId}:${activeConversationId}`} className="instagram-message-viewport min-h-0 flex-1 overflow-y-auto bg-[linear-gradient(180deg,rgba(248,250,252,0.94),rgba(241,245,249,0.82))] dark:bg-none dark:bg-[#101113]" role="region" aria-label="پیام‌های گفتگو"><div className="space-y-3 p-4">{hasMoreMessages ? <div className="flex justify-center"><Button size="small" icon={<HistoryOutlined />} loading={loadingOlderMessages} onClick={() => void loadOlderMessages()}>مشاهده پیام‌های بیشتر</Button></div> : null}{messages.length ? messages.map(item=>{
              const outbound=item.direction==='outbound';
              const author=outbound?(item.source_app==='instagram'?(selectedAccount?.display_name||selectedAccount?.username||'پیج اینستاگرام'):item.provider_payload?.automated?'سیستم':item.sender?.full_name||'کاربر سازمان'):(selectedConversation.contacts?.display_name||selectedConversation.contacts?.username||'کاربر اینستاگرام');
              const storyReply=item.story_interaction_type==='story_reply'||Boolean(item.provider_payload?.message?.reply_to?.story);
              const messageText=instagramMessageText(item);
              const original=instagramAttachment(item,selectedAccount?.username);
              const ownStory=sharedMedia.get('story:'+selectedConversation.account_id+':'+(instagramStoryId(item)||instagramSharedMediaId(item)));
              const attachments=original.map((attachment,index)=>{
                const share=attachment.sharedContent;
                const known=index===0&&share?(ownStory||sharedMedia.get(share.permalink.replace('://instagram.com','://www.instagram.com').replace(/\/$/,''))):null;
                const knownAsset=known?cachedMedia(known.id,'post_media',known.media_url):null;
                const asset=cachedMedia(item.id,'message_attachment',knownAsset?.url||attachment.url,index?String(index):'main');
                const mimeType=asset.mimeType||knownAsset?.mimeType||attachment.mimeType;
                const thumb=cachedMedia(item.id,'message_thumbnail',known?cachedMedia(known.id,'post_preview',known.thumbnail_url).url:attachment.thumbnailUrl);
                const preview=thumb.mimeType?.startsWith('video/')?'':resolveInstagramCachedDisplayUrl(thumb,known?resolveInstagramCachedDisplayUrl(cachedMedia(known.id,'post_preview',known.thumbnail_url),known.thumbnail_url):attachment.thumbnailUrl);
                const resolvedUrl=resolveInstagramCachedDisplayUrl(asset,knownAsset?resolveInstagramCachedDisplayUrl(knownAsset,known?.media_url):attachment.url)||attachment.url;
                const sharedContent=share?(normalizeSharedContent({...share,permalink:known?.permalink||share.permalink,caption:share.caption||known?.caption})||share):undefined;
                return {...attachment,...(sharedContent?{sharedContent}:{}),url:resolvedUrl,thumbnailUrl:index===0?(preview||(mimeType?.startsWith('image/')&&!isDirectExternalInstagramMediaUrl(resolvedUrl)?resolvedUrl:'')):preview,sizeBytes:asset.sizeBytes||attachment.sizeBytes,mimeType,fileType:mimeType?.startsWith('video/')?'video':mimeType?.startsWith('audio/')?'audio':mimeType?.startsWith('image/')?'image':attachment.fileType};
              });
              const event:TimelineEventDisplay={id:item.id,conversationKey:selectedConversation.id,sourceRow:item,kind:'instagram',direction:item.direction,author,text:messageText,copyText:messageText,attachmentsBeforeText:storyReply,textPrefix:storyReply?'پاسخ به استوری:':undefined,bodyHint:!messageText&&!attachments.length?instagramUnavailableMessageLabel(item):undefined,time:formatDateTime(item.created_at),
                avatarUrl:outbound?item.sender?.avatar_url:resolveInstagramCachedDisplayUrl(cachedMedia(selectedConversation.contact_id,'contact_avatar',selectedConversation.contacts?.profile_photo_url),selectedConversation.contacts?.profile_photo_url),
                attachments:attachments.map(attachment=>({...attachment,kind:attachment.fileType as any})),liked:Boolean(item.metadata?.likes?.[profileId]),replyTo:item.reply_to_message_id,replyPreviewText:item.reply_to_message_id?(messages.find(row=>row.id===item.reply_to_message_id)?.content_text||'پیام قبلی'):null};
              return <TimelineEventCard key={item.id} item={event} unread={unreadMessageIds.has(item.id)} onRefreshMedia={async()=>{const {data,error}=await supabase.functions.invoke('instagram-boxapi',{body:{action:'refresh_message_media',messageId:item.id}});if(error||data?.success===false)throw error||new Error();await loadMessages();}} activeConversation={{channel:'instagram',avatarText:author[0],tone:'bg-slate-100 dark:bg-white/10',actions:accountCanSend?['reply','forward','activity']:['forward','activity']}}
                canLike={!outbound && accountCanSend} likeTitle={event.liked?'لغو پسندیدن در سامانه':'پسندیدن در سامانه'}
                bindSender={permissions.edit&&pageWritable&&!outbound&&!linkedConversationIds.has(selectedConversation.id)} onBindBotSender={()=>setConversationLinkOpen(true)}
                onReply={()=>setReplyTarget(item)} onForward={()=>navigate('/messages?tab=notes',{state:{aiForwardMessage:{content:messageText,attachments,relatedModuleId:'instagram_conversations',relatedRecordId:selectedConversation.id,sourceType:'instagram',sourceId:item.id}}})}
                onToggleLike={async()=>{const {error}=await supabase.rpc('instagram_like_message',{p_message:item.id,p_liked:!event.liked});if(error)message.error(error.message);else await loadMessages();}}
                onCreateActivity={()=>setActivityDraft({initialValues:{name:buildMessageActivityTitle({actorName:author,sourceLabel:'اینستاگرام'}),status:'todo',description:buildMessageActivityDescription({actorName:author,createdAtLabel:event.time,content:event.text,attachments,sourceLabel:'اینستاگرام'})},attachments,relatedModuleId:'instagram_conversations',relatedRecordId:selectedConversation.id,sourceLabel:author})}
                headerExtra={item.source_app==='instagram'?<Tag>ارسال از اینستاگرام</Tag>:item.source_app==='studio'?<Tag>ارسال از استودیو کلام تازه</Tag>:null}>
                {!storyReply&&(item.story_interaction_type||item.shared_media_type==='story')?<div className="mt-2 text-xs opacity-80">{instagramStoryLabel(item.story_interaction_type||((item.provider_payload as any)?.message?.reply_to?.story?'story_reply':(item.provider_payload as any)?.message?.attachments?.[0]?.type==='story_mention'?'story_mention':'story_share'))}</div>:null}

                {genericTemplateElements(item).map((element,index)=><div key={index} className="mt-2 rounded-xl border border-current/20 p-2">{element.image_url?<ResilientImage src={element.image_url} alt={element.title||'تصویر کارت'} loading="lazy" decoding="async" className="mb-2 max-h-56 w-full rounded-xl object-contain" />:null}{element.title}<div className="text-xs opacity-80">{element.subtitle}</div>{element.buttons?.map((button,buttonIndex)=><Tag key={buttonIndex} className="mt-1">{button.title}</Tag>)}</div>)}
              </TimelineEventCard>;
            }) : messagesLoading ? <div role="status" className="flex min-h-32 items-center justify-center gap-2"><Spin size="small" />در حال دریافت پیام‌ها…</div> : messagesError ? <Alert type="error" showIcon message="دریافت پیام‌های گفتگو ناموفق بود." action={<Button onClick={()=>void loadMessages()}>تلاش دوباره</Button>} /> : selectedConversation.history_error?<Alert type="info" showIcon message={selectedConversation.history_error} />:<Empty description={selectedConversation.history_requested_at&&!selectedConversation.history_synced_at?"در انتظار دریافت تاریخچه از اینستاگرام…":"اینستاگرام هنوز پیام دایرکتی برای این مخاطب برنگردانده است؛ ممکن است ارتباط قبلی مربوط به کامنت باشد."} />}</div></div>
            <div className="border-t border-slate-200/55 bg-[rgba(248,250,252,0.78)] px-3 py-2.5 backdrop-blur-xl dark:border-white/[0.06] dark:!bg-[rgba(21,23,26,0.96)]">
              {canCompose&&!supportOnly?<div className="mb-2 flex flex-wrap items-center gap-2">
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
              </div>:null}
              {!accountCanSend?<Alert type="info" showIcon className="mb-2" message={pageWritable?"اجازهٔ پاسخ‌گویی به این گفتگو را ندارید.":"این گفتگو فقط خواندنی است؛ برای ارسال، اعتبار اتصال را تمدید کنید."} />:directWindowClosed?<Alert type="warning" showIcon className="mb-2"
                message={directWindow.lastInboundAt?'مهلت پاسخ از سامانه پایان یافته است':'پیام ورودی برای پاسخ در دایرکت پیدا نشد'}
                description={<>{directWindow.lastInboundAt?`از آخرین پیام مخاطب در ${formatDateTime(directWindow.lastInboundAt)} بیش از ۷ روز گذشته است. `:''}با پیام تازهٔ مخاطب، امکان پاسخ از اینجا باز می‌شود.</>}
                action={instagramDirectAppLink(selectedConversation.contacts?.username)?<Button size="small" icon={<InstagramOutlined />} href={instagramDirectAppLink(selectedConversation.contacts?.username)!} target="_blank" rel="noopener noreferrer">باز کردن در اینستاگرام</Button>:undefined} />:null}
              {canCompose&&supportOnly?<Alert type="info" showIcon className="mb-2"
                message={`فقط پاسخ دستی پشتیبانی تا ${formatDateTime(directWindow.closesAt)}`}
                description={<Checkbox checked={confirmedSupport} onChange={event=>setSupportConfirmation(event.target.checked?activeConversationId:null)}>این پاسخ را شخصاً برای رسیدگی به درخواست مخاطب می‌فرستم و محتوای تبلیغاتی ندارد.</Checkbox>} />:null}
              {replyTarget?<div className="mb-2 flex items-center justify-between rounded-xl border border-slate-200 p-2 text-xs"><span>پاسخ به: {replyTarget.content_text||'پیام رسانه‌ای'}</span><Button type="text" icon={<CloseOutlined />} aria-label="لغو پاسخ" onClick={()=>setReplyTarget(null)} /></div>:null}
              {canCompose?<SharedNoteComposer value={draft} onChange={setDraft} onSubmit={() => void send()} placeholder="پاسخ به دایرکت اینستاگرام..." submitText="ارسال" submitLoading={sending} submitDisabled={!canCompose || sending || (supportOnly&&!confirmedSupport) || (!draft.trim()&&(supportOnly||!selectedShowcaseId)&&!attachmentFiles.length&&!linkedAttachments.length)} allowMentions={false} allowAttachments
                attachments={attachmentFiles} linkedAttachments={linkedAttachments} filePickerModuleId="instagram_conversations" filePickerRecordId={selectedConversation.id}
                onFilesSelected={files=>setAttachmentFiles(current=>[...current,...files])}
                onLinkedAttachmentsSelected={items=>setLinkedAttachments(current=>[...current,...items])}
                onRemoveAttachment={name=>setAttachmentFiles(current=>current.filter(file=>file.name!==name))}
                onRemoveLinkedAttachment={url=>setLinkedAttachments(current=>current.filter(item=>item.url!==url))} surfaceVariant="omni" extraActions={supportOnly?null:<><Button type="text" size="small" shape="circle" icon={<SnippetsOutlined />} title="پیام‌های آماده" onClick={() => setReadyTextOpen(true)} /><AiReplySuggestionAction disabled={!selectedConversation} loading={suggestingReply} onSubmit={requestReplySuggestion} /></>} />:null}
            </div>
          </> : <Empty className="m-auto" description="یک گفتگو را انتخاب کنید." />}
        </div>
      </div>
      </>}
      {activityDraft?<React.Suspense fallback={<Spin />}><MessageActivityModalRuntime draft={activityDraft} profileId={profileId} onClose={()=>setActivityDraft(null)} /></React.Suspense>:null}
      {showcaseSettingsOpen?<React.Suspense fallback={<Spin />}><InstagramShowcasesSettingsModal open={showcaseSettingsOpen} onClose={() => setShowcaseSettingsOpen(false)} accounts={accounts.map((account) => ({ id: account.id, username: account.username }))} defaultAccountId={activeAccountId === 'all' ? null : activeAccountId} /></React.Suspense>:null}
      {workflowsOpen?<React.Suspense fallback={<Spin />}><InstagramWorkflowsModal open={workflowsOpen} onClose={() => setWorkflowsOpen(false)} /></React.Suspense>:null}
      {readyTextOpen?<React.Suspense fallback={<Spin />}><MessageComposerModal open={readyTextOpen} onCancel={() => setReadyTextOpen(false)} mode="template" record={selectedConversation || undefined} moduleId="instagram_conversations" templateOnlyTitle="پیام‌های آماده اینستاگرام" onApplyTemplate={(value) => { setDraft((current) => `${current}${current ? '\n' : ''}${value}`); setReadyTextOpen(false); }} /></React.Suspense>:null}
      {detailsMode?<React.Suspense fallback={<Spin />}><InstagramConversationDetailsModal conversationId={selectedConversation?.id || ''} mode={detailsMode} canManageAccess={permissions.access} initialTags={selectedConversation?.tags || []} onClose={()=>setDetailsMode(null)} onSaved={loadInbox} /></React.Suspense>:null}
      {conversationLinkOpen?<React.Suspense fallback={<Spin />}><InstagramConversationLinkModal open={conversationLinkOpen} conversationId={selectedConversation?.id || null} username={selectedConversation?.contacts?.username} contactName={selectedConversation?.contacts?.display_name || selectedConversation?.contacts?.username || null} requireInvoiceCustomer={invoiceConversation === selectedConversation?.id}
        onClose={() => { setConversationLinkOpen(false); setInvoiceConversation(null); }}
        onSaved={async(customerId)=>{
          setLinkRevision(value=>value+1);
          if (invoiceConversation && customerId) openInvoice(customerId);
          else await loadInbox();
        }} onCreateCustomer={() => navigate('/customers/create', { state: { initialValues: { full_name: selectedConversation?.contacts?.display_name || selectedConversation?.contacts?.username || '', instagram_id: selectedConversation?.contacts?.username || '' } } })} /></React.Suspense>:null}
    </div>
  );
};

export default InstagramInboxPage;
