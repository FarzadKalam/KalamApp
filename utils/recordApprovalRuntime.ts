import { supabase } from '../supabaseClient';

export type RecordApprovalStatus = 'pending' | 'approved' | 'rejected' | 'canceled';
export type RecordApprovalDecisionMode = 'first_response' | 'all_approvers';
export type RecordApprovalEditMode = 'disabled' | 'role_based' | 'specific_fields';

export type RecordApprovalTarget = {
  type: 'user' | 'role';
  id: string;
};

export type RecordApprovalDecision = {
  user_id: string;
  role_id?: string | null;
  decision: 'approved' | 'rejected' | 'canceled';
  note?: string | null;
  decided_at: string;
  via_override?: boolean;
};

export type RecordApprovalState = {
  id?: string | null;
  orgId?: string | null;
  moduleId?: string | null;
  recordId?: string | null;
  roundNumber: number;
  status: RecordApprovalStatus | null;
  decisionMode: RecordApprovalDecisionMode;
  approverTargets: RecordApprovalTarget[];
  overrideManagerTargets: RecordApprovalTarget[];
  resolvedApproverUserIds: string[];
  resolvedManagerUserIds: string[];
  decisions: RecordApprovalDecision[];
  editMode: RecordApprovalEditMode;
  editableFields: string[];
  requestReason?: string | null;
  decisionNote?: string | null;
  requestedBy?: string | null;
  requestedAt?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceWorkflowId?: string | null;
  onApproveActions: any[];
  onRejectActions: any[];
  requireRejectNote: boolean;
  metadata?: Record<string, any> | null;
};

export type RecordApprovalViewerContext = {
  userId?: string | null;
  roleId?: string | null;
  softwareRole?: string | null;
};

export const EMPTY_RECORD_APPROVAL_STATE: RecordApprovalState = {
  id: null,
  orgId: null,
  moduleId: null,
  recordId: null,
  roundNumber: 0,
  status: null,
  decisionMode: 'first_response',
  approverTargets: [],
  overrideManagerTargets: [],
  resolvedApproverUserIds: [],
  resolvedManagerUserIds: [],
  decisions: [],
  editMode: 'disabled',
  editableFields: [],
  requestReason: null,
  decisionNote: null,
  requestedBy: null,
  requestedAt: null,
  decidedBy: null,
  decidedAt: null,
  sourceType: null,
  sourceId: null,
  sourceWorkflowId: null,
  onApproveActions: [],
  onRejectActions: [],
  requireRejectNote: true,
  metadata: null,
};

const APPROVAL_MAP_TTL_MS = 15_000;
const approvalMapCache = new Map<string, { savedAt: number; rows: Array<[string, RecordApprovalState]> }>();
const approvalMapInFlight = new Map<string, Promise<Map<string, RecordApprovalState>>>();
let approvalsSchemaMissing = false;

type ChangeListener = (event: { moduleId?: string | null; recordId?: string | null; approval?: RecordApprovalState | null }) => void;
const changeListeners = new Set<ChangeListener>();

export const subscribeRecordApprovalChanges = (listener: ChangeListener): (() => void) => {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
};

export const emitRecordApprovalChange = (event: {
  moduleId?: string | null;
  recordId?: string | null;
  approval?: RecordApprovalState | null;
}) => {
  approvalMapCache.clear();
  changeListeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // ignore subscriber errors
    }
  });
};

export const isMissingApprovalsSchemaError = (error: any): boolean => {
  const code = String(error?.code || '').trim();
  const message = String(error?.message || error?.details || '').toLowerCase();
  return (
    code === '42P01'
    || code === 'PGRST202'
    || code === 'PGRST205'
    || message.includes('record_approvals') && message.includes('does not exist')
    || message.includes('get_record_approval_map') && message.includes('could not find')
    || message.includes('list_my_pending_approvals') && message.includes('could not find')
  );
};

const normalizeTargets = (raw: any): RecordApprovalTarget[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: RecordApprovalTarget[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      const match = trimmed.match(/^(user|role):(.+)$/i);
      if (match) {
        const type = match[1].toLowerCase() as 'user' | 'role';
        const id = match[2].trim();
        const key = `${type}:${id}`;
        if (id && !seen.has(key)) {
          seen.add(key);
          result.push({ type, id });
        }
      }
      continue;
    }
    const type = item?.type === 'role' ? 'role' : item?.type === 'user' ? 'user' : null;
    const id = String(item?.id || '').trim();
    if (!type || !id) continue;
    const key = `${type}:${id}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ type, id });
    }
  }
  return result;
};

export const parseIdentityTokensToApprovalTargets = (values: any): RecordApprovalTarget[] => {
  const list = Array.isArray(values) ? values : values ? [values] : [];
  return normalizeTargets(list);
};

export const approvalTargetsToIdentityTokens = (targets: RecordApprovalTarget[] | null | undefined): string[] =>
  (Array.isArray(targets) ? targets : [])
    .filter((t) => t && (t.type === 'user' || t.type === 'role') && String(t.id || '').trim())
    .map((t) => `${t.type}:${String(t.id).trim()}`);

export const normalizeRecordApprovalState = (raw: any): RecordApprovalState => {
  if (!raw || typeof raw !== 'object') return EMPTY_RECORD_APPROVAL_STATE;
  const rawStatus = String(raw.status ?? raw.approval_status ?? raw.approvalStatus ?? '').trim();
  const status: RecordApprovalStatus | null = (
    rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected' || rawStatus === 'canceled'
  ) ? rawStatus : null;
  if (!status && !raw.id) return EMPTY_RECORD_APPROVAL_STATE;

  const decisionMode: RecordApprovalDecisionMode =
    (raw.decision_mode ?? raw.decisionMode) === 'all_approvers' ? 'all_approvers' : 'first_response';
  const rawEditMode = String(raw.edit_mode ?? raw.editMode ?? 'disabled').trim();
  const editMode: RecordApprovalEditMode = (
    rawEditMode === 'role_based' || rawEditMode === 'specific_fields'
  ) ? rawEditMode : 'disabled';

  return {
    id: raw.id ?? null,
    orgId: raw.org_id ?? raw.orgId ?? null,
    moduleId: raw.module_id ?? raw.moduleId ?? null,
    recordId: raw.record_id ?? raw.recordId ?? null,
    roundNumber: Number(raw.round_number ?? raw.roundNumber ?? 1) || 1,
    status,
    decisionMode,
    approverTargets: normalizeTargets(raw.approver_targets ?? raw.approverTargets),
    overrideManagerTargets: normalizeTargets(raw.override_manager_targets ?? raw.overrideManagerTargets),
    resolvedApproverUserIds: Array.isArray(raw.resolved_approver_user_ids ?? raw.resolvedApproverUserIds)
      ? (raw.resolved_approver_user_ids ?? raw.resolvedApproverUserIds).map((id: any) => String(id || '').trim()).filter(Boolean)
      : [],
    resolvedManagerUserIds: Array.isArray(raw.resolved_manager_user_ids ?? raw.resolvedManagerUserIds)
      ? (raw.resolved_manager_user_ids ?? raw.resolvedManagerUserIds).map((id: any) => String(id || '').trim()).filter(Boolean)
      : [],
    decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
    editMode,
    editableFields: Array.isArray(raw.editable_fields ?? raw.editableFields)
      ? (raw.editable_fields ?? raw.editableFields).map((f: any) => String(f || '').trim()).filter(Boolean)
      : [],
    requestReason: raw.request_reason ?? raw.requestReason ?? null,
    decisionNote: raw.decision_note ?? raw.decisionNote ?? null,
    requestedBy: raw.requested_by ?? raw.requestedBy ?? null,
    requestedAt: raw.requested_at ?? raw.requestedAt ?? null,
    decidedBy: raw.decided_by ?? raw.decidedBy ?? null,
    decidedAt: raw.decided_at ?? raw.decidedAt ?? null,
    sourceType: raw.source_type ?? raw.sourceType ?? null,
    sourceId: raw.source_id ?? raw.sourceId ?? null,
    sourceWorkflowId: raw.source_workflow_id ?? raw.sourceWorkflowId ?? null,
    onApproveActions: Array.isArray(raw.on_approve_actions ?? raw.onApproveActions)
      ? (raw.on_approve_actions ?? raw.onApproveActions)
      : [],
    onRejectActions: Array.isArray(raw.on_reject_actions ?? raw.onRejectActions)
      ? (raw.on_reject_actions ?? raw.onRejectActions)
      : [],
    requireRejectNote: (raw.require_reject_note ?? raw.requireRejectNote) !== false,
    metadata: raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : null,
  };
};

export const getRecordApprovalStateFromRecord = (record: any): RecordApprovalState => {
  if (!record || typeof record !== 'object') return EMPTY_RECORD_APPROVAL_STATE;
  if (record.__approval_state) return normalizeRecordApprovalState(record.__approval_state);
  if (record.approval_status) {
    return normalizeRecordApprovalState({
      id: record.approval_id,
      status: record.approval_status,
      module_id: record.approval_module_id,
      record_id: record.id,
      decision_mode: record.approval_decision_mode,
      approver_targets: record.approval_approver_targets,
      override_manager_targets: record.approval_override_manager_targets,
      edit_mode: record.approval_edit_mode,
      editable_fields: record.approval_editable_fields,
      request_reason: record.approval_request_reason,
      decision_note: record.approval_decision_note,
    });
  }
  return EMPTY_RECORD_APPROVAL_STATE;
};

export const mergeRecordApprovalIntoRecord = <T extends Record<string, any>>(
  record: T,
  approval?: RecordApprovalState | null,
): T => {
  const normalized = normalizeRecordApprovalState(approval);
  return {
    ...record,
    __approval_state: normalized.status ? normalized : null,
    approval_id: normalized.id || null,
    approval_status: normalized.status || null,
    approval_module_id: normalized.moduleId || null,
    approval_decision_mode: normalized.decisionMode,
    approval_edit_mode: normalized.editMode,
    approval_editable_fields: normalized.editableFields,
    approval_request_reason: normalized.requestReason || null,
    approval_decision_note: normalized.decisionNote || null,
  };
};

export const isViewerOrgAdmin = (viewer?: RecordApprovalViewerContext | null): boolean => {
  const role = String(viewer?.softwareRole || '').trim().toLowerCase();
  return role === 'super_admin' || role === 'admin';
};

export const viewerMatchesTargets = (
  viewer: RecordApprovalViewerContext | null | undefined,
  targets: RecordApprovalTarget[],
): boolean => {
  if (!viewer) return false;
  const userId = String(viewer.userId || '').trim();
  const roleId = String(viewer.roleId || '').trim();
  return targets.some((target) => (
    (target.type === 'user' && userId && target.id === userId)
    || (target.type === 'role' && roleId && target.id === roleId)
  ));
};

export const canUserApproveRecord = (
  approval: RecordApprovalState | null | undefined,
  viewer: RecordApprovalViewerContext | null | undefined,
): boolean => {
  if (!approval || approval.status !== 'pending' || !viewer?.userId) return false;
  return (
    viewerMatchesTargets(viewer, approval.approverTargets)
    || viewerMatchesTargets(viewer, approval.overrideManagerTargets)
  );
};

export const canUserOverrideApproval = (
  approval: RecordApprovalState | null | undefined,
  viewer: RecordApprovalViewerContext | null | undefined,
): boolean => {
  if (!approval || approval.status !== 'pending' || !viewer?.userId) return false;
  return (
    isViewerOrgAdmin(viewer)
    || viewerMatchesTargets(viewer, approval.overrideManagerTargets)
  );
};

export const isFieldEditableUnderApproval = (
  approval: RecordApprovalState | null | undefined,
  fieldKey: string | null | undefined,
  viewer: RecordApprovalViewerContext | null | undefined,
): boolean => {
  if (!approval || approval.status !== 'pending') return true;
  if (canUserApproveRecord(approval, viewer) || canUserOverrideApproval(approval, viewer)) return true;
  if (approval.editMode === 'role_based') return true;
  if (approval.editMode === 'specific_fields') {
    const key = String(fieldKey || '').trim();
    if (!key) return false;
    return approval.editableFields.includes(key);
  }
  return false;
};

export const canEditAnyFieldUnderApproval = (
  approval: RecordApprovalState | null | undefined,
  viewer: RecordApprovalViewerContext | null | undefined,
): boolean => {
  if (!approval || approval.status !== 'pending') return true;
  if (canUserApproveRecord(approval, viewer) || canUserOverrideApproval(approval, viewer)) return true;
  if (approval.editMode === 'role_based') return true;
  if (approval.editMode === 'specific_fields') return approval.editableFields.length > 0;
  return false;
};

export const APPROVAL_STATUS_META: Record<RecordApprovalStatus, { label: string; color: string; bg: string; border: string }> = {
  pending: { label: 'منتظر تایید', color: '#d97706', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.35)' },
  approved: { label: 'تایید شده', color: '#059669', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.35)' },
  rejected: { label: 'رد شده', color: '#e11d48', bg: 'rgba(244, 63, 94, 0.12)', border: 'rgba(244, 63, 94, 0.35)' },
  canceled: { label: 'لغو شده', color: '#64748b', bg: 'rgba(100, 116, 139, 0.12)', border: 'rgba(100, 116, 139, 0.3)' },
};

export const fetchRecordApprovalMap = async (
  moduleId: string,
  recordIds: Array<string | null | undefined>,
  options?: { forceRefresh?: boolean; throwOnError?: boolean },
): Promise<Map<string, RecordApprovalState>> => {
  const ids = Array.from(new Set(recordIds.map((id) => String(id || '').trim()).filter(Boolean)));
  const map = new Map<string, RecordApprovalState>();
  if (approvalsSchemaMissing || !moduleId || ids.length === 0) return map;

  const cacheKey = `${String(moduleId).trim()}:${ids.slice().sort().join(',')}`;
  const cached = approvalMapCache.get(cacheKey);
  if (!options?.forceRefresh && cached && Date.now() - cached.savedAt < APPROVAL_MAP_TTL_MS) {
    return new Map(cached.rows);
  }
  const inFlight = options?.forceRefresh ? null : approvalMapInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const promise = (async () => {
    const { data, error } = await supabase.rpc('get_record_approval_map', {
      p_module_id: moduleId,
      p_record_ids: ids,
    });
    if (error) {
      if (isMissingApprovalsSchemaError(error)) {
        approvalsSchemaMissing = true;
        return map;
      }
      console.warn('Could not load record approval map', error);
      if (options?.throwOnError) throw error;
      return map;
    }

    (Array.isArray(data) ? data : []).forEach((row: any) => {
      const recordId = String(row?.record_id || '').trim();
      if (!recordId) return;
      map.set(recordId, normalizeRecordApprovalState(row));
    });
    approvalMapCache.set(cacheKey, { savedAt: Date.now(), rows: Array.from(map.entries()) });
    return map;
  })();

  approvalMapInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    approvalMapInFlight.delete(cacheKey);
  }
};

export const fetchRecordApprovalState = async (
  moduleId: string,
  recordId?: string | null,
  options?: { forceRefresh?: boolean; throwOnError?: boolean },
): Promise<RecordApprovalState> => {
  const id = String(recordId || '').trim();
  if (!id) return EMPTY_RECORD_APPROVAL_STATE;
  const map = await fetchRecordApprovalMap(moduleId, [id], options);
  return map.get(id) || EMPTY_RECORD_APPROVAL_STATE;
};

export const fetchRecordApprovalHistory = async (
  moduleId: string,
  recordId: string,
): Promise<RecordApprovalState[]> => {
  if (approvalsSchemaMissing || !moduleId || !recordId) return [];
  const { data, error } = await supabase
    .from('record_approvals')
    .select('*')
    .eq('module_id', moduleId)
    .eq('record_id', recordId)
    .order('round_number', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingApprovalsSchemaError(error)) {
      approvalsSchemaMissing = true;
      return [];
    }
    throw error;
  }
  return (Array.isArray(data) ? data : []).map(normalizeRecordApprovalState);
};

export const fetchMyPendingApprovals = async (limit = 50): Promise<RecordApprovalState[]> => {
  if (approvalsSchemaMissing) return [];
  const { data, error } = await supabase.rpc('list_my_pending_approvals', {
    p_limit: limit,
  });
  if (error) {
    if (isMissingApprovalsSchemaError(error)) {
      approvalsSchemaMissing = true;
      return [];
    }
    console.warn('Could not load pending approvals', error);
    return [];
  }
  return (Array.isArray(data) ? data : []).map(normalizeRecordApprovalState);
};

export const requestRecordApproval = async (args: {
  moduleId: string;
  recordId: string;
  approverTargets: RecordApprovalTarget[];
  overrideManagerTargets?: RecordApprovalTarget[];
  decisionMode?: RecordApprovalDecisionMode;
  editMode?: RecordApprovalEditMode;
  editableFields?: string[];
  requestReason?: string | null;
  sourceType?: 'manual' | 'workflow' | 'process_automation' | 'system';
  sourceId?: string | null;
  sourceWorkflowId?: string | null;
  onApproveActions?: any[];
  onRejectActions?: any[];
  requireRejectNote?: boolean;
  metadata?: Record<string, any>;
}): Promise<RecordApprovalState> => {
  const { data, error } = await supabase.rpc('request_record_approval', {
    p_module_id: args.moduleId,
    p_record_id: args.recordId,
    p_approver_targets: args.approverTargets,
    p_override_manager_targets: args.overrideManagerTargets || [],
    p_decision_mode: args.decisionMode || 'first_response',
    p_edit_mode: args.editMode || 'disabled',
    p_editable_fields: args.editableFields || [],
    p_request_reason: args.requestReason || null,
    p_source_type: args.sourceType || 'workflow',
    p_source_id: args.sourceId || null,
    p_source_workflow_id: args.sourceWorkflowId || null,
    p_on_approve_actions: args.onApproveActions || [],
    p_on_reject_actions: args.onRejectActions || [],
    p_require_reject_note: args.requireRejectNote !== false,
    p_metadata: args.metadata || {},
  });
  if (error) throw error;
  const row = normalizeRecordApprovalState(Array.isArray(data) ? data[0] : data);
  emitRecordApprovalChange({ moduleId: args.moduleId, recordId: args.recordId, approval: row });
  return row;
};

export const decideRecordApproval = async (args: {
  approvalId: string;
  decision: 'approved' | 'rejected' | 'canceled';
  note?: string | null;
  isOverride?: boolean;
  runFollowUpActions?: boolean;
}): Promise<RecordApprovalState> => {
  const { data, error } = await supabase.rpc('decide_record_approval', {
    p_approval_id: args.approvalId,
    p_decision: args.decision,
    p_note: args.note || null,
    p_is_override: Boolean(args.isOverride),
  });
  if (error) throw error;
  const updated = normalizeRecordApprovalState(Array.isArray(data) ? data[0] : data);
  emitRecordApprovalChange({
    moduleId: updated.moduleId,
    recordId: updated.recordId,
    approval: updated,
  });

  if (
    args.runFollowUpActions !== false
    && updated.moduleId
    && updated.recordId
    && (updated.status === 'approved' || updated.status === 'rejected')
  ) {
    const actions = updated.status === 'approved' ? updated.onApproveActions : updated.onRejectActions;
    if (Array.isArray(actions) && actions.length > 0) {
      try {
        const { executeApprovalFollowUpWorkflowActions } = await import('./workflowRuntime');
        await executeApprovalFollowUpWorkflowActions({
          moduleId: updated.moduleId,
          recordId: updated.recordId,
          actions,
          approval: updated,
        });
      } catch (err) {
        console.warn('Could not run approval follow-up actions', err);
      }
    }
  }

  return updated;
};

export const fetchViewerApprovalContext = async (): Promise<RecordApprovalViewerContext> => {
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData?.user?.id || null;
  if (!userId) return { userId: null, roleId: null, softwareRole: null };
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, role_id, role')
    .eq('id', userId)
    .maybeSingle();
  return {
    userId,
    roleId: profile?.role_id ? String(profile.role_id) : null,
    softwareRole: profile?.role ? String(profile.role) : null,
  };
};
