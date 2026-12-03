import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabaseClient';

type CachedMedia = { source_record_id: string; source_kind: string; cached_url: string | null;
  storage_bucket: string | null; storage_path: string | null; status: string; mime_type: string | null; file_size_bytes: number | null };

/** Per-organization, batched lookup. Signed private links stay only in memory. */
export function useInstagramMediaCache(orgId: string, recordIds: Array<string | null | undefined>) {
  const ids = useMemo(() => Array.from(new Set(recordIds.filter(Boolean) as string[])).sort().slice(0, 100), [recordIds.join(',')]);
  const result = useQuery({
    queryKey: ['instagram-media', orgId, ids], enabled: Boolean(orgId && ids.length), staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('instagram_media_cache')
        .select('source_record_id,source_kind,cached_url,storage_bucket,storage_path,status,mime_type,file_size_bytes')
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
    refetchInterval: data => data?.some(row => row.status === 'pending' || row.status === 'processing') ? 15000 : false,
  });
  useEffect(() => {
    if (!orgId || !ids.length) return;
    let active = true;
    void supabase.functions.invoke('instagram-boxapi', { body: { action: 'cache_visible_media', recordIds: ids } })
      .then(() => { if (active) void result.refetch(); });
    return () => { active = false; };
  }, [orgId, ids.join(',')]);
  const byKey = useMemo(() => new Map((result.data || []).map(row => [`${row.source_kind}:${row.source_record_id}`, row])), [result.data]);
  return (recordId: string, kind: string, fallback?: string | null) => {
    const row = byKey.get(`${kind}:${recordId}`);
    return { url: row?.url || fallback || '', sizeBytes: row?.file_size_bytes || null, mimeType: row?.mime_type || null, status: row?.status };
  };
}
