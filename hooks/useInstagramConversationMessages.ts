import { useCallback, useEffect, useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from '../supabaseClient';

export type InstagramMessage = { org_id?:string;conversation_id?:string;inbound_sequence?:number|null; metadata?:any; story_interaction_type?:string|null; reply_to_message_id?:string|null; provider_message_id?:string;
 source_app?:string|null; id:string; direction:'inbound'|'outbound'; content_text?:string|null; created_at:string; message_type:string;
 attachment_url?:string|null; attachment_thumbnail_url?:string|null; shared_permalink?:string|null; shared_media_type?:'post'|'reel'|'story'|null;
 provider_payload?:any; sender?:{full_name?:string|null;avatar_url?:string|null}|null };
const columns='id,org_id,conversation_id,inbound_sequence,direction,source_app,content_text,created_at,message_type,attachment_url,attachment_thumbnail_url,shared_permalink,shared_media_type,story_interaction_type,reply_to_message_id,provider_message_id,metadata,provider_payload,sender:sent_by(full_name,avatar_url)';
const PAGE_SIZE=50;
type Cursor={created_at:string;id:string};

/** Cache ownership includes the viewer. Late responses remain in their own conversation. */
export function useInstagramConversationMessages(orgId:string,userId:string,conversationId:string,polling=false) {
 const query=useInfiniteQuery({
  queryKey:['instagram-conversation-messages','v2',orgId,userId,conversationId],
  enabled:Boolean(orgId&&userId&&conversationId),staleTime:30_000,cacheTime:10*60_000,
  refetchOnWindowFocus:false,retry:1,keepPreviousData:false,placeholderData:undefined,
  queryFn:async({pageParam,signal})=>{
   let request=supabase.from('instagram_messages').select(columns).eq('org_id',orgId).eq('conversation_id',conversationId)
    .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(PAGE_SIZE+1);
   const cursor=pageParam as Cursor|undefined;
   if(cursor)request=request.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
   const {data,error}=await request.abortSignal(signal!);
   if(error)throw error;
   const rows=(data||[]) as InstagramMessage[];
   if(rows.some(row=>row.org_id!==orgId||row.conversation_id!==conversationId))throw new Error('اطلاعات دریافت‌شده متعلق به این گفتگو نیست؛ دوباره تلاش کنید.');
   return {scope:[orgId,userId,conversationId].join(':'),rows:rows.filter(row=>row.org_id===orgId&&row.conversation_id===conversationId).slice(0,PAGE_SIZE),more:rows.length>PAGE_SIZE};
  },
  getNextPageParam:page=>page.more?page.rows[page.rows.length-1]:undefined,
 });
 const messages=useMemo(()=>{
  const unique=new Map<string,InstagramMessage>();
  for(const page of query.data?.pages||[])if(page.scope===[orgId,userId,conversationId].join(':'))for(const row of page.rows)if(!unique.has(row.id))unique.set(row.id,row);
  return [...unique.values()].sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
 },[query.data,orgId,userId,conversationId]);
 // Refetch the loaded cursor chain. Replacing page one alone drops the rows
 // displaced by new incoming or outgoing messages at every page boundary.
 const refresh=useCallback(()=>query.refetch({cancelRefetch:false}),[query.refetch]);
 useEffect(()=>{
  if(!orgId||!userId||!conversationId)return;
  const update=()=>{if(document.visibilityState==='visible')void refresh();};
  window.addEventListener('focus',update);
  const timer=polling?window.setInterval(update,20_000):undefined;
  return()=>{window.removeEventListener('focus',update);if(timer)window.clearInterval(timer);};
 },[orgId,userId,conversationId,polling,refresh]);
 return {messages,refresh,loadOlder:query.fetchNextPage,hasMore:Boolean(query.hasNextPage),loading:query.isInitialLoading,
  loadingOlder:query.isFetchingNextPage,error:query.error};
}
