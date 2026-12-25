import { supabase } from '../supabaseClient';
import {
  buildKeysetCursorFilter,
  compactSnapshotPayload,
  computeReportConfigFingerprint,
  REPORT_ARCHIVE_MODULE_ID,
  REPORTS_TAG_MODULE_ID,
  type ReportSnapshotMetadata,
  type ReportSnapshotRecord,
  type ReportSnapshotSource,
  type ReportSnapshotSummaryPayload,
  type ReportSnapshotTag,
} from './reportArchive';
import type { ReportDefinitionConfig } from './reporting';

export const REPORT_SNAPSHOT_META_COLUMNS =
  'id,org_id,report_id,name,description,source,config_fingerprint,row_count,payload_bytes,captured_at,expires_at,created_by,updated_by,created_at,updated_at';

export const loadTagsByRecordIds = async (
  moduleId: string,
  recordIds: string[],
): Promise<Record<string, ReportSnapshotTag[]>> => {
  const uniqueIds = Array.from(new Set(recordIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const { data, error } = await supabase
    .from('record_tags')
    .select('record_id,tags(id,title,color)')
    .eq('module_id', moduleId)
    .in('record_id', uniqueIds);
  if (error) throw error;

  const map: Record<string, ReportSnapshotTag[]> = {};
  (data || []).forEach((row: any) => {
    const recId = String(row?.record_id || '').trim();
    const rawTag = Array.isArray(row?.tags) ? row.tags[0] : row?.tags;
    if (!recId || !rawTag?.id) return;
    if (!map[recId]) map[recId] = [];
    if (!map[recId].some((t) => t.id === rawTag.id)) {
      map[recId].push({
        id: String(rawTag.id),
        title: String(rawTag.title || ''),
        color: String(rawTag.color || '#1677ff'),
      });
    }
  });
  return map;
};

export const loadReportTags = async (reportIds: string[]): Promise<Record<string, ReportSnapshotTag[]>> =>
  loadTagsByRecordIds(REPORTS_TAG_MODULE_ID, reportIds);

export const loadSnapshotTags = async (snapshotIds: string[]): Promise<Record<string, ReportSnapshotTag[]>> =>
  loadTagsByRecordIds(REPORT_ARCHIVE_MODULE_ID, snapshotIds);

export type ListReportSnapshotsParams = {
  reportId: string;
  limit?: number;
  cursor?: { captured_at: string; id: string } | null;
  search?: string;
  source?: 'all' | ReportSnapshotSource;
  tagId?: string | null;
  createdBy?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
};

export type ListReportSnapshotsResult = {
  items: ReportSnapshotMetadata[];
  nextCursor: { captured_at: string; id: string } | null;
  hasMore: boolean;
};

const loadReportSnapshotRowsByTagFallback = async (
  params: ListReportSnapshotsParams,
  limit: number,
): Promise<ReportSnapshotMetadata[]> => {
  // Fallback when RPC is not yet deployed: page through record_tags using range()
  // and intersect against report_result_snapshots scoped strictly to params.reportId.
  const matched: ReportSnapshotMetadata[] = [];
  const searchTerm = String(params.search || '').trim();
  const escaped = searchTerm ? searchTerm.replace(/[%_,()]/g, ' ').trim() : '';
  const cursorFilter = buildKeysetCursorFilter(params.cursor);
  const tagPageSize = 500;

  for (let offset = 0; offset < 50_000; offset += tagPageSize) {
    const { data: tagRows, error: tagError } = await supabase
      .from('record_tags')
      .select('record_id')
      .eq('module_id', REPORT_ARCHIVE_MODULE_ID)
      .eq('tag_id', params.tagId!)
      .order('created_at', { ascending: false })
      .range(offset, offset + tagPageSize - 1);
    if (tagError) throw tagError;
    const chunkIds = Array.from(
      new Set((tagRows || []).map((row: any) => String(row?.record_id || '').trim()).filter(Boolean)),
    );
    if (chunkIds.length === 0) break;

    let chunkQuery = supabase
      .from('report_result_snapshots')
      .select(REPORT_SNAPSHOT_META_COLUMNS)
      .eq('report_id', params.reportId)
      .in('id', chunkIds)
      .order('captured_at', { ascending: false })
      .order('id', { ascending: false });
    if (params.source === 'manual' || params.source === 'scheduled') {
      chunkQuery = chunkQuery.eq('source', params.source);
    }
    if (params.createdBy) chunkQuery = chunkQuery.eq('created_by', params.createdBy);
    if (params.fromDate) chunkQuery = chunkQuery.gte('captured_at', params.fromDate);
    if (params.toDate) chunkQuery = chunkQuery.lte('captured_at', params.toDate);
    if (escaped) {
      chunkQuery = cursorFilter
        ? chunkQuery.or(`and(or(name.ilike.%${escaped}%,description.ilike.%${escaped}%),or(${cursorFilter}))`)
        : chunkQuery.or(`name.ilike.%${escaped}%,description.ilike.%${escaped}%`);
    } else if (cursorFilter) {
      chunkQuery = chunkQuery.or(cursorFilter);
    }
    const { data: snapChunk, error: snapError } = await chunkQuery;
    if (snapError) throw snapError;
    if (Array.isArray(snapChunk) && snapChunk.length > 0) {
      matched.push(...(snapChunk as ReportSnapshotMetadata[]));
    }
    if ((tagRows || []).length < tagPageSize) break;
  }

  return matched
    .sort((a, b) => {
      const diff = new Date(b.captured_at).getTime() - new Date(a.captured_at).getTime();
      if (diff !== 0) return diff;
      return String(b.id).localeCompare(String(a.id));
    })
    .slice(0, limit + 1);
};

export const listReportSnapshots = async (
  params: ListReportSnapshotsParams,
): Promise<ListReportSnapshotsResult> => {
  const limit = Math.max(1, Math.min(50, Number(params.limit || 15)));
  let rawRows: ReportSnapshotMetadata[];

  if (params.tagId) {
    const searchTerm = String(params.search || '').trim() || null;
    const { data: rpcRows, error: rpcError } = await supabase.rpc('list_report_snapshots_by_tag', {
      p_report_id: params.reportId,
      p_tag_id: params.tagId,
      p_limit: limit,
      p_cursor_captured_at: params.cursor?.captured_at || null,
      p_cursor_id: params.cursor?.id || null,
      p_search: searchTerm,
      p_source: params.source === 'manual' || params.source === 'scheduled' ? params.source : null,
      p_created_by: params.createdBy || null,
      p_from_date: params.fromDate || null,
      p_to_date: params.toDate || null,
    });
    if (!rpcError && Array.isArray(rpcRows)) {
      rawRows = rpcRows as ReportSnapshotMetadata[];
    } else if (
      rpcError
      && /list_report_snapshots_by_tag|PGRST202|does not exist|could not find/i.test(
        String(rpcError.code || '') + ' ' + String(rpcError.message || ''),
      )
    ) {
      rawRows = await loadReportSnapshotRowsByTagFallback(params, limit);
    } else {
      throw rpcError || new Error('خطا در دریافت نسخه‌های برچسب‌خورده');
    }
  } else {
    let query = supabase
      .from('report_result_snapshots')
      .select(REPORT_SNAPSHOT_META_COLUMNS)
      .eq('report_id', params.reportId)
      .order('captured_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit + 1);

    if (params.source === 'manual' || params.source === 'scheduled') {
      query = query.eq('source', params.source);
    }
    if (params.createdBy) {
      query = query.eq('created_by', params.createdBy);
    }
    if (params.fromDate) {
      query = query.gte('captured_at', params.fromDate);
    }
    if (params.toDate) {
      query = query.lte('captured_at', params.toDate);
    }
    const searchTerm = String(params.search || '').trim();
    const escaped = searchTerm ? searchTerm.replace(/[%_,()]/g, ' ').trim() : '';
    const cursorFilter = buildKeysetCursorFilter(params.cursor);
    if (escaped && cursorFilter) {
      query = query.or(`and(or(name.ilike.%${escaped}%,description.ilike.%${escaped}%),or(${cursorFilter}))`);
    } else if (escaped) {
      query = query.or(`name.ilike.%${escaped}%,description.ilike.%${escaped}%`);
    } else if (cursorFilter) {
      query = query.or(cursorFilter);
    }

    const { data, error } = await query;
    if (error) throw error;
    rawRows = (data || []) as ReportSnapshotMetadata[];
  }

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const tagsMap = await loadTagsByRecordIds(REPORT_ARCHIVE_MODULE_ID, pageRows.map((row) => row.id)).catch(() => ({} as Record<string, ReportSnapshotTag[]>));

  const items = pageRows.map((row) => ({
    ...row,
    tags: tagsMap[row.id] || [],
  }));
  const last = items[items.length - 1];

  return {
    items,
    nextCursor: hasMore && last ? { captured_at: last.captured_at, id: last.id } : null,
    hasMore,
  };
};

export const fetchReportSnapshotPayloads = async (
  snapshotIds: string[],
): Promise<ReportSnapshotRecord[]> => {
  const uniqueIds = Array.from(new Set(snapshotIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from('report_result_snapshots')
    .select(`${REPORT_SNAPSHOT_META_COLUMNS},summary_payload`)
    .in('id', uniqueIds);
  if (error) throw error;

  const rows = (data || []) as ReportSnapshotRecord[];
  const tagsMap = await loadTagsByRecordIds(REPORT_ARCHIVE_MODULE_ID, rows.map((row) => row.id)).catch(() => ({} as Record<string, ReportSnapshotTag[]>));
  return rows.map((row) => ({
    ...row,
    tags: tagsMap[row.id] || [],
  }));
};

export const saveManualReportSnapshot = async (input: {
  reportId: string;
  moduleId: string;
  config: Partial<ReportDefinitionConfig>;
  name: string;
  description?: string | null;
  tags?: ReportSnapshotTag[];
  summaryPayload: ReportSnapshotSummaryPayload;
}): Promise<ReportSnapshotMetadata> => {
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id || null;
  if (!userId) throw new Error('نشست کاربری معتبر نیست.');

  const { payload, bytes } = compactSnapshotPayload(input.summaryPayload);
  const fingerprint = computeReportConfigFingerprint(input.moduleId, input.config);
  const capturedAt = payload.captured_at || new Date().toISOString();

  const { data, error } = await supabase
    .from('report_result_snapshots')
    .insert([{
      report_id: input.reportId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      source: 'manual',
      config_fingerprint: fingerprint,
      row_count: Math.max(0, Number(payload.total_row_count || 0)),
      payload_bytes: bytes,
      summary_payload: payload,
      captured_at: capturedAt,
      expires_at: null,
      created_by: userId,
      updated_by: userId,
    }])
    .select(REPORT_SNAPSHOT_META_COLUMNS)
    .single();
  if (error) throw error;

  const created = data as ReportSnapshotMetadata;
  const tagIds = Array.from(new Set((input.tags || []).map((tag) => String(tag?.id || '').trim()).filter(Boolean)));
  if (tagIds.length > 0) {
    await supabase.from('record_tags').insert(
      tagIds.map((tagId) => ({
        module_id: REPORT_ARCHIVE_MODULE_ID,
        record_id: created.id,
        tag_id: tagId,
      })),
    );
  }

  return {
    ...created,
    tags: input.tags || [],
  };
};

export const updateReportSnapshotMeta = async (input: {
  snapshotId: string;
  name: string;
  description?: string | null;
}): Promise<void> => {
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id || null;
  const { error } = await supabase
    .from('report_result_snapshots')
    .update({
      name: input.name.trim(),
      description: input.description?.trim() || null,
      updated_by: userId,
    })
    .eq('id', input.snapshotId);
  if (error) throw error;
};

export const deleteReportSnapshot = async (snapshotId: string): Promise<void> => {
  const { error } = await supabase
    .from('report_result_snapshots')
    .delete()
    .eq('id', snapshotId);
  if (error) throw error;
};
