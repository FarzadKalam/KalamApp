import {useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '../supabaseClient';
import {instagramAttachment} from '../utils/instagramMediaPresentation';
import type {InstagramMessage} from './useInstagramConversationMessages';

/** Use already-synchronized covers; unrelated or private Instagram pages are never scraped. */
export function useInstagramSharedMedia(orgId:string,userId:string,messages:InstagramMessage[]) {
 const links=useMemo(()=>[...new Set(messages.flatMap(message=>instagramAttachment(message).flatMap(a=>a.sharedContent?[a.sharedContent.permalink]:[])))].filter(Boolean).slice(0,50).sort(),[messages]);
 const query=useQuery({queryKey:['instagram-shared-media',orgId,userId,links],enabled:Boolean(orgId&&userId&&links.length),staleTime:300_000,
  queryFn:async()=>{
   const variants=[...new Set(links.flatMap(url=>[url,url.replace(/\/$/,''),url.replace('www.instagram.com','instagram.com')]))];
   const {data,error}=await supabase.from('instagram_social_media').select('id,permalink,thumbnail_url,media_url').eq('org_id',orgId).in('permalink',variants);
   if(error)throw error;return data||[];
  }});
 return useMemo(()=>new Map((query.data||[]).map(row=>[String(row.permalink).replace('://instagram.com','://www.instagram.com').replace(/\/$/,''),row])),[query.data]);
}
