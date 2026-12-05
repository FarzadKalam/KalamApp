import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery,useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '../supabaseClient';
import { fetchSessionBootstrap } from '../utils/sessionCache';
import { createInstagramMediaCoordinator } from '../utils/instagramRequestCoordinator';

const coordinators = new WeakMap<QueryClient, ReturnType<typeof createInstagramMediaCoordinator>>();

type CachedMedia = { source_record_id: string; source_kind: string; source_key:string; cached_url: string | null;
  storage_bucket: string | null; storage_path: string | null; status: string; mime_type: string | null; file_size_bytes: number | null };

/** Per-organization, batched lookup. Signed private links stay only in memory. */
export function useInstagramMediaCache(orgId: string, recordIds: Array<string | null | undefined>) {
  const queryClient=useQueryClient();
  const [viewer,setViewer]=useState({orgId:'',userId:''});
  const userId=viewer.orgId===orgId?viewer.userId:'';
  useEffect(()=>{
    let active=true,revision=0;
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
      revision++;if(active)setViewer({orgId,userId:session?.user?.id||''});
    });
    void fetchSessionBootstrap(supabase).then(snapshot=>{
      if(active&&!revision)setViewer({orgId,userId:snapshot.user?.id||''});
    }).catch(()=>{if(active&&!revision)setViewer({orgId,userId:''});});
    return()=>{active=false;subscription.unsubscribe();};
  },[orgId]);
  const ids = useMemo(() => Array.from(new Set(recordIds.filter(Boolean) as string[])).slice(0, 100).sort(), [recordIds.join(',')]);
  const result = useQuery({
    queryKey: ['instagram-media', orgId, userId, ids], enabled: Boolean(orgId && userId && ids.length), staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('instagram_media_cache')
        .select('source_record_id,source_kind,source_key,cached_url,storage_bucket,storage_path,status,mime_type,file_size_bytes')
        .eq('org_id', orgId).in('source_record_id', ids);
      if (error) throw error;
      const rows = (data || []) as CachedMedia[];
      const paths = Array.from(new Set(rows.filter(row => row.status === 'ready' && row.storage_bucket === 'instagram-media' && row.storage_path).map(row => row.storage_path!)));
      const signed: Record<string, string> = {};
      if (paths.length) {
        const response = await supabase.storage.from('instagram-media').createSignedUrls(paths, 1800);
        if (response.error) throw response.error;
        for (const item of response.data || []) if (item.path && item.signedUrl && !item.error) signed[item.path] = item.signedUrl;
      }
      return rows.map(row => ({ ...row, url: row.storage_bucket === 'instagram-media' ? signed[row.storage_path || ''] || '' : row.cached_url || '' }));
    },
    refetchInterval: data => data?.some(row => ['pending','processing','failed'].includes(row.status)) ? 15000 : data?.some(row=>row.storage_bucket==='instagram-media')?1200000:false,
  });
  useQuery({queryKey:['instagram-media-enqueue',orgId,userId,ids],enabled:Boolean(orgId&&userId&&ids.length),staleTime:300_000,retry:1,
    queryFn:async()=>{
      let coordinator=coordinators.get(queryClient);
      if(!coordinator){coordinator=createInstagramMediaCoordinator();coordinators.set(queryClient,coordinator);}
      await coordinator.enqueue([orgId,userId],ids,async missing=>{
        const {data,error}=await supabase.functions.invoke('instagram-boxapi',{body:{action:'cache_visible_media',recordIds:missing},headers:{'x-client-info':`kalamapp; org=${orgId}`}});
        if(error||data?.success===false)throw error||new Error('آماده‌سازی رسانه ناموفق بود.');
      });
      await queryClient.invalidateQueries({queryKey:['instagram-media',orgId,userId,ids]});return true;
    }});
  const byKey = useMemo(() => new Map((result.data || []).map(row => [row.source_key, row])), [result.data]);
  return useCallback((recordId: string, kind: string, fallback?: string | null, slot='main') => {
    const row = byKey.get(`${kind}:${recordId}:${slot}`);
    return { url: row?.url || fallback || '', sizeBytes: row?.file_size_bytes || null, mimeType: row?.mime_type || null, status: row?.status };
  },[byKey]);
}
