export type ApprovalScope = 'interactive_chat' | 'autonomous_action';

export type ApprovalSourceType =
  | 'chat'
  | 'staff_bot'
  | 'background_agent'
  | 'workflow_automation'
  | 'agent_task';

export type ApprovalActorContext = {
  userId: string;
  roleId?: string | null;
  canManageAgents?: boolean;
  canViewAgent: (agentKey: string) => boolean;
  canEditAgent?: (agentKey: string) => boolean;
  accessibleSharedThreadIds?: Set<string> | null;
};

const toIdString = (value: unknown): string => String(value || '').trim();

const toStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.map((item) => toIdString(item)).filter(Boolean);
};

export const resolveApprovalAgentKey = (item: any): string => {
  return (
    toIdString(item?.agent_key)
    || toIdString(item?.proposed_payload?.agent_key)
    || toIdString(item?.proposed_payload?.primary_agent)
    || 'lead_orchestrator'
  );
};

export const normalizeApprovalScope = (item: any): ApprovalScope => {
  const explicit = toIdString(item?.approval_scope).toLowerCase();
  if (explicit === 'autonomous_action') return 'autonomous_action';
  if (explicit === 'interactive_chat') return 'interactive_chat';

  const sourceType = toIdString(item?.source_type || item?.proposed_payload?.source_type).toLowerCase();
  if (['background_agent', 'workflow_automation', 'agent_task'].includes(sourceType)) {
    return 'autonomous_action';
  }

  const channel = toIdString(item?.channel).toLowerCase();
  const actionType = toIdString(item?.action_type).toLowerCase();
  if (
    channel === 'background'
    || channel === 'workflow'
    || actionType === 'workflow_ai_prompt'
    || actionType.startsWith('autonomous_')
    || (!toIdString(item?.thread_id) && !toIdString(item?.created_by))
  ) {
    return 'autonomous_action';
  }

  return 'interactive_chat';
};

export const normalizeApprovalSourceType = (item: any): ApprovalSourceType => {
  const explicit = toIdString(item?.source_type || item?.proposed_payload?.source_type).toLowerCase();
  if (
    explicit === 'chat'
    || explicit === 'staff_bot'
    || explicit === 'background_agent'
    || explicit === 'workflow_automation'
    || explicit === 'agent_task'
  ) {
    return explicit;
  }

  const channel = toIdString(item?.channel).toLowerCase();
  const actionType = toIdString(item?.action_type).toLowerCase();
  if (channel === 'background' || actionType.startsWith('autonomous_')) return 'background_agent';
  if (channel === 'workflow' || actionType === 'workflow_ai_prompt') return 'workflow_automation';
  if (channel === 'staff_bot') return 'staff_bot';
  return 'chat';
};

export const isApprovalExpired = (item: any, nowMs = Date.now()): boolean => {
  const raw = item?.expires_at;
  if (!raw) return false;
  const ts = Date.parse(String(raw));
  return Number.isFinite(ts) && ts <= nowMs;
};

export const canActorViewApproval = (
  item: any,
  actor: ApprovalActorContext,
  nowMs = Date.now(),
): boolean => {
  const userId = toIdString(actor.userId);
  if (!userId) return false;
  if (isApprovalExpired(item, nowMs)) return false;

  const agentKey = resolveApprovalAgentKey(item);
  if (!actor.canViewAgent(agentKey)) return false;

  const scope = normalizeApprovalScope(item);
  const createdBy = toIdString(item?.created_by);

  if (scope === 'interactive_chat') {
    // Strictly private to the initiator (or explicitly shared thread participants).
    // Managers must NEVER see other users' private chat confirmations.
    if (createdBy && createdBy === userId) return true;
    const threadId = toIdString(item?.thread_id);
    if (threadId && actor.accessibleSharedThreadIds?.has(threadId)) return true;
    return false;
  }

  // Autonomous action approval: targeted approver users/roles, creator, or agent managers.
  const approverUserIds = toStringList(item?.approver_user_ids);
  const approverRoleIds = toStringList(item?.approver_role_ids);
  const roleId = toIdString(actor.roleId);

  if (approverUserIds.includes(userId)) return true;
  if (roleId && approverRoleIds.includes(roleId)) return true;
  if (createdBy && createdBy === userId) return true;
  if (actor.canManageAgents === true || actor.canEditAgent?.(agentKey) === true) return true;
  return false;
};

export const canActorResolveApproval = (
  item: any,
  actor: ApprovalActorContext,
  nowMs = Date.now(),
): boolean => {
  const userId = toIdString(actor.userId);
  if (!userId) return false;
  if (isApprovalExpired(item, nowMs)) return false;

  const agentKey = resolveApprovalAgentKey(item);
  if (!actor.canViewAgent(agentKey)) return false;

  const scope = normalizeApprovalScope(item);
  const createdBy = toIdString(item?.created_by);

  if (scope === 'interactive_chat') {
    // Only the user who started the interactive chat can approve or reject its proposed action.
    return Boolean(createdBy && createdBy === userId);
  }

  const approverUserIds = toStringList(item?.approver_user_ids);
  const approverRoleIds = toStringList(item?.approver_role_ids);
  const roleId = toIdString(actor.roleId);

  if (approverUserIds.includes(userId)) return true;
  if (roleId && approverRoleIds.includes(roleId)) return true;
  if (actor.canManageAgents === true || actor.canEditAgent?.(agentKey) === true) return true;
  return false;
};

export const canActorViewAgentRun = (
  run: any,
  actor: ApprovalActorContext,
): boolean => {
  const userId = toIdString(actor.userId);
  if (!userId) return false;

  const agentKey = toIdString(run?.agent_key) || 'lead_orchestrator';
  if (!actor.canViewAgent(agentKey)) return false;

  const policy = toIdString(run?.execution_policy).toLowerCase();
  const initiatedBy = toIdString(run?.initiated_by);

  if (policy === 'interactive_chat' || policy === 'staff_bot_chat') {
    // Interactive runs are private to the initiating user.
    return Boolean(initiatedBy && initiatedBy === userId);
  }

  // Autonomous / background / workflow runs are visible to permitted viewers of the agent
  // when they are managers/editors, the initiator, or background/inbox system runs.
  if (actor.canManageAgents === true || actor.canEditAgent?.(agentKey) === true) return true;
  if (initiatedBy && initiatedBy === userId) return true;
  if (
    policy === 'background_agent'
    || policy === 'workflow_automation'
    || toIdString(run?.trigger_type) === 'cron'
    || toIdString(run?.trigger_type) === 'background_cron'
  ) {
    return true;
  }
  return false;
};
