import {useEffect,useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '../supabaseClient';
import {instagramAttachment,instagramStoryId,instagramSharedMediaId} from '../utils/instagramMediaPresentation';
import type {InstagramMessage} from './useInstagramConversationMessages';

/** Use already-synchronized covers; unrelated or private Instagram pages are never scraped. */
export function useInstagramSharedMedia(orgId:string,userId:string,accountId:string,messages:InstagramMessage[]) {
 const links=useMemo(()=>[...new Set(messages.flatMap(message=>instagramAttachment(message).flatMap(a=>a.sharedContent?[a.sharedContent.permalink]:[])))].filter(Boolean).slice(0,50).sort(),[messages]);
 const mediaIds=useMemo(()=>[...new Set(messages.flatMap(message=>[instagramStoryId(message),instagramSharedMediaId(message)]).filter(id=>/^\d{1,32}$/.test(id)))].slice(0,50).sort(),[messages]);
 const query=useQuery({queryKey:['instagram-shared-media','v3',orgId,userId,accountId,links,mediaIds],enabled:Boolean(orgId&&userId&&(links.length||accountId&&mediaIds.length)),staleTime:300_000,
  queryFn:async()=>{
   const variants=[...new Set(links.flatMap(url=>[url,url.replace(/\/$/,''),url.replace('www.instagram.com','instagram.com')]))];
   const requests=[];
   if(variants.length)requests.push(supabase.from('instagram_social_media').select('id,permalink,provider_media_id,thumbnail_url,media_url,account_id,caption').eq('org_id',orgId).in('permalink',variants));
   if(accountId&&mediaIds.length)requests.push(supabase.from('instagram_social_media').select('id,permalink,provider_media_id,thumbnail_url,media_url,account_id,caption').eq('org_id',orgId).eq('account_id',accountId).in('provider_media_id',mediaIds));
   const results=await Promise.all(requests);
   for(const result of results)if(result.error)throw result.error;
   return results.flatMap(result=>result.data||[]);
  }});
 useEffect(()=>{
  if(!orgId||!userId||(!mediaIds.length&&!links.length))return;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const channel=supabase.channel(`instagram-shared-media-${orgId}-${userId}`)
   .on('postgres_changes',{event:'*',schema:'public',table:'instagram_social_media',filter:`org_id=eq.${orgId}`},payload=>{
    const row=payload.new as any;
    if(!(row?.account_id===accountId&&mediaIds.includes(String(row?.provider_media_id||'')))&&!links.includes(String(row?.permalink||'')))return;
    if(timer)clearTimeout(timer);timer=setTimeout(()=>void query.refetch(),150);
   }).subscribe();
  return()=>{if(timer)clearTimeout(timer);void supabase.removeChannel(channel);};
 },[orgId,userId,accountId,mediaIds.join(','),links.join(','),query.refetch]);
 return useMemo(()=>{
   const map=new Map<string,any>();
   for(const row of query.data||[]){if(row.permalink)map.set(String(row.permalink).replace('://instagram.com','://www.instagram.com').replace(/\/$/,''),row);if(row.provider_media_id)map.set('story:'+row.account_id+':'+row.provider_media_id,row);}
   return map;
 },[query.data]);
}
