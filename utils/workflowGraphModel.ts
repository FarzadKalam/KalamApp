import type { WorkflowAction, WorkflowActionType } from './workflowTypes';

export type WorkflowBranchPath =
  | { ownerActionId: string; branch: 'then' | 'else' | 'on_approve' | 'on_reject' | 'default' }
  | { ownerActionId: string; branch: 'case'; caseId: string };

export type WorkflowActionLocation = {
  action: WorkflowAction;
  parentList: WorkflowAction[];
  index: number;
  branchPath: WorkflowBranchPath | null;
};

export type WorkflowErrorPolicy = {
  mode: 'stop' | 'continue' | 'retry';
  retries: 1 | 2 | 3;
  notify_on_error: boolean;
};

export const DEFAULT_WORKFLOW_ERROR_POLICY: WorkflowErrorPolicy = {
  mode: 'stop',
  retries: 2,
  notify_on_error: false,
};

export const getActionErrorPolicy = (action?: WorkflowAction | null): WorkflowErrorPolicy => {
  const raw = (action?.config?.error_policy || {}) as Record<string, any>;
  const mode = raw.mode === 'continue' || raw.mode === 'retry' ? raw.mode : 'stop';
  const retriesNum = Number(raw.retries);
  const retries: 1 | 2 | 3 = retriesNum === 1 ? 1 : retriesNum === 3 ? 3 : 2;
  return {
    mode,
    retries,
    notify_on_error: Boolean(raw.notify_on_error),
  };
};

export const isActionDisabled = (action?: WorkflowAction | null): boolean =>
  Boolean((action?.config as any)?.disabled);

export const getActionCustomTitle = (action?: WorkflowAction | null): string =>
  String((action?.config as any)?.node_title || (action?.config as any)?.label || '').trim();

export const containsActionIdDeep = (actions: WorkflowAction[], targetId: string): boolean =>
  Boolean(findActionLocationDeep(actions, targetId));

export const reconnectActionAfterTarget = (
  actions: WorkflowAction[],
  sourceActionId: string | null,
  targetActionId: string,
  targetBranchPath?: WorkflowBranchPath | null,
): WorkflowAction[] => {
  if (!targetActionId || (sourceActionId && String(sourceActionId) === String(targetActionId))) {
    return actions;
  }
  const movingLoc = findActionLocationDeep(actions, targetActionId);
  if (!movingLoc) return actions;

  // Prevent cycles: cannot connect a node into one of its own descendants.
  if (sourceActionId && containsActionIdDeep([movingLoc.action], sourceActionId)) {
    return actions;
  }
  if (targetBranchPath && containsActionIdDeep([movingLoc.action], targetBranchPath.ownerActionId)) {
    return actions;
  }

  const withoutMoved = deleteActionDeep(actions, targetActionId);

  if (targetBranchPath) {
    return insertActionIntoBranch(withoutMoved, targetBranchPath, 0, movingLoc.action);
  }

  if (!sourceActionId) {
    return [movingLoc.action, ...withoutMoved];
  }

  const sourceLoc = findActionLocationDeep(withoutMoved, sourceActionId);
  if (!sourceLoc) return actions;
  return insertActionIntoBranch(withoutMoved, sourceLoc.branchPath, sourceLoc.index + 1, movingLoc.action);
};

export const getNestedBranchList = (
  action: WorkflowAction,
  branch: 'then' | 'else' | 'on_approve' | 'on_reject' | 'default' | 'case',
  caseId?: string,
): WorkflowAction[] => {
  const cfg = (action?.config || {}) as Record<string, any>;
  if (branch === 'then') return Array.isArray(cfg.then_actions) ? cfg.then_actions : [];
  if (branch === 'else') return Array.isArray(cfg.else_actions) ? cfg.else_actions : [];
  if (branch === 'on_approve') return Array.isArray(cfg.on_approve_actions) ? cfg.on_approve_actions : [];
  if (branch === 'on_reject') return Array.isArray(cfg.on_reject_actions) ? cfg.on_reject_actions : [];
  if (branch === 'default') return Array.isArray(cfg.default_actions) ? cfg.default_actions : [];
  if (branch === 'case' && caseId) {
    const cases = Array.isArray(cfg.cases) ? cfg.cases : [];
    const target = cases.find((item: any) => String(item?.id || '') === String(caseId));
    return Array.isArray(target?.actions) ? target.actions : [];
  }
  return [];
};

export const findActionLocationDeep = (
  actions: WorkflowAction[],
  targetId: string,
  parentPath: WorkflowBranchPath | null = null,
): WorkflowActionLocation | null => {
  const needle = String(targetId || '');
  if (!needle) return null;

  for (let index = 0; index < actions.length; index += 1) {
    const action = actions[index];
    if (String(action?.id || '') === needle) {
      return { action, parentList: actions, index, branchPath: parentPath };
    }

    if (action?.type === 'condition_branch') {
      const inThen = findActionLocationDeep(getNestedBranchList(action, 'then'), needle, {
        ownerActionId: action.id,
        branch: 'then',
      });
      if (inThen) return inThen;
      const inElse = findActionLocationDeep(getNestedBranchList(action, 'else'), needle, {
        ownerActionId: action.id,
        branch: 'else',
      });
      if (inElse) return inElse;
    } else if (action?.type === 'request_approval') {
      const inApprove = findActionLocationDeep(getNestedBranchList(action, 'on_approve'), needle, {
        ownerActionId: action.id,
        branch: 'on_approve',
      });
      if (inApprove) return inApprove;
      const inReject = findActionLocationDeep(getNestedBranchList(action, 'on_reject'), needle, {
        ownerActionId: action.id,
        branch: 'on_reject',
      });
      if (inReject) return inReject;
    } else if (action?.type === 'switch_branch') {
      const cases = Array.isArray(action?.config?.cases) ? action.config.cases : [];
      for (const caseItem of cases) {
        const cid = String(caseItem?.id || '');
        if (!cid) continue;
        const inCase = findActionLocationDeep(Array.isArray(caseItem?.actions) ? caseItem.actions : [], needle, {
          ownerActionId: action.id,
          branch: 'case',
          caseId: cid,
        });
        if (inCase) return inCase;
      }
      const inDefault = findActionLocationDeep(getNestedBranchList(action, 'default'), needle, {
        ownerActionId: action.id,
        branch: 'default',
      });
      if (inDefault) return inDefault;
    }
  }
  return null;
};

export const findActionDeep = (actions: WorkflowAction[], targetId: string): WorkflowAction | null =>
  findActionLocationDeep(actions, targetId)?.action || null;

export const mapActionsDeep = (
  actions: WorkflowAction[],
  mapper: (action: WorkflowAction) => WorkflowAction | null,
): WorkflowAction[] => {
  const result: WorkflowAction[] = [];
  for (const rawAction of actions) {
    const mapped = mapper(rawAction);
    if (!mapped) continue;
    const cfg = { ...(mapped.config || {}) };
    if (mapped.type === 'condition_branch') {
      cfg.then_actions = mapActionsDeep(Array.isArray(cfg.then_actions) ? cfg.then_actions : [], mapper);
      cfg.else_actions = mapActionsDeep(Array.isArray(cfg.else_actions) ? cfg.else_actions : [], mapper);
    } else if (mapped.type === 'request_approval') {
      cfg.on_approve_actions = mapActionsDeep(Array.isArray(cfg.on_approve_actions) ? cfg.on_approve_actions : [], mapper);
      cfg.on_reject_actions = mapActionsDeep(Array.isArray(cfg.on_reject_actions) ? cfg.on_reject_actions : [], mapper);
    } else if (mapped.type === 'switch_branch') {
      cfg.cases = (Array.isArray(cfg.cases) ? cfg.cases : []).map((c: any) => ({
        ...c,
        actions: mapActionsDeep(Array.isArray(c?.actions) ? c.actions : [], mapper),
      }));
      cfg.default_actions = mapActionsDeep(Array.isArray(cfg.default_actions) ? cfg.default_actions : [], mapper);
    }
    result.push({ ...mapped, config: cfg });
  }
  return result;
};

export const updateActionDeep = (
  actions: WorkflowAction[],
  targetId: string,
  updater: (action: WorkflowAction) => WorkflowAction,
): WorkflowAction[] =>
  mapActionsDeep(actions, (action) => (String(action.id) === String(targetId) ? updater(action) : action));

export const deleteActionDeep = (actions: WorkflowAction[], targetId: string): WorkflowAction[] =>
  mapActionsDeep(actions, (action) => (String(action.id) === String(targetId) ? null : action));

export const toggleActionDisabledDeep = (actions: WorkflowAction[], targetId: string): WorkflowAction[] =>
  updateActionDeep(actions, targetId, (action) => ({
    ...action,
    config: { ...(action.config || {}), disabled: !isActionDisabled(action) },
  }));

export const insertActionIntoBranch = (
  actions: WorkflowAction[],
  branchPath: WorkflowBranchPath | null,
  insertIndex: number,
  newAction: WorkflowAction,
): WorkflowAction[] => {
  if (!branchPath) {
    const next = [...actions];
    const bounded = Math.max(0, Math.min(insertIndex, next.length));
    next.splice(bounded, 0, newAction);
    return next;
  }

  return mapActionsDeep(actions, (action) => {
    if (String(action.id) !== String(branchPath.ownerActionId)) return action;
    const cfg = { ...(action.config || {}) };
    const spliceInto = (list: any[]) => {
      const next = Array.isArray(list) ? [...list] : [];
      const bounded = Math.max(0, Math.min(insertIndex, next.length));
      next.splice(bounded, 0, newAction);
      return next;
    };

    if (branchPath.branch === 'then') cfg.then_actions = spliceInto(cfg.then_actions);
    else if (branchPath.branch === 'else') cfg.else_actions = spliceInto(cfg.else_actions);
    else if (branchPath.branch === 'on_approve') cfg.on_approve_actions = spliceInto(cfg.on_approve_actions);
    else if (branchPath.branch === 'on_reject') cfg.on_reject_actions = spliceInto(cfg.on_reject_actions);
    else if (branchPath.branch === 'default') cfg.default_actions = spliceInto(cfg.default_actions);
    else if (branchPath.branch === 'case') {
      cfg.cases = (Array.isArray(cfg.cases) ? cfg.cases : []).map((c: any) =>
        String(c?.id || '') === String(branchPath.caseId)
          ? { ...c, actions: spliceInto(c?.actions) }
          : c,
      );
    }
    return { ...action, config: cfg };
  });
};

export const moveActionSiblingDeep = (
  actions: WorkflowAction[],
  targetId: string,
  direction: -1 | 1,
): WorkflowAction[] => {
  const reorder = (list: WorkflowAction[]) => {
    const idx = list.findIndex((item) => String(item.id) === String(targetId));
    if (idx < 0) return list;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return list;
    const next = [...list];
    const tmp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = tmp;
    return next;
  };

  if (actions.some((item) => String(item.id) === String(targetId))) {
    return reorder(actions);
  }

  return actions.map((action) => {
    const cfg = { ...(action.config || {}) };
    if (action.type === 'condition_branch') {
      cfg.then_actions = moveActionSiblingDeep(Array.isArray(cfg.then_actions) ? cfg.then_actions : [], targetId, direction);
      cfg.else_actions = moveActionSiblingDeep(Array.isArray(cfg.else_actions) ? cfg.else_actions : [], targetId, direction);
    } else if (action.type === 'request_approval') {
      cfg.on_approve_actions = moveActionSiblingDeep(Array.isArray(cfg.on_approve_actions) ? cfg.on_approve_actions : [], targetId, direction);
      cfg.on_reject_actions = moveActionSiblingDeep(Array.isArray(cfg.on_reject_actions) ? cfg.on_reject_actions : [], targetId, direction);
    } else if (action.type === 'switch_branch') {
      cfg.cases = (Array.isArray(cfg.cases) ? cfg.cases : []).map((c: any) => ({
        ...c,
        actions: moveActionSiblingDeep(Array.isArray(c?.actions) ? c.actions : [], targetId, direction),
      }));
      cfg.default_actions = moveActionSiblingDeep(Array.isArray(cfg.default_actions) ? cfg.default_actions : [], targetId, direction);
    }
    return { ...action, config: cfg };
  });
};

export const countActionsDeep = (actions: WorkflowAction[]): number => {
  let total = 0;
  for (const action of actions) {
    total += 1;
    if (action.type === 'condition_branch') {
      total += countActionsDeep(getNestedBranchList(action, 'then'));
      total += countActionsDeep(getNestedBranchList(action, 'else'));
    } else if (action.type === 'request_approval') {
      total += countActionsDeep(getNestedBranchList(action, 'on_approve'));
      total += countActionsDeep(getNestedBranchList(action, 'on_reject'));
    } else if (action.type === 'switch_branch') {
      const cases = Array.isArray(action?.config?.cases) ? action.config.cases : [];
      for (const c of cases) {
        total += countActionsDeep(Array.isArray(c?.actions) ? c.actions : []);
      }
      total += countActionsDeep(getNestedBranchList(action, 'default'));
    }
  }
  return total;
};

export const getWorkflowActionValidationIssues = (
  action: WorkflowAction | null | undefined,
): string[] => {
  if (!action || isActionDisabled(action)) return [];
  const cfg = (action.config || {}) as Record<string, any>;
  const issues: string[] = [];

  if (action.type === 'request_approval') {
    const hasApprovers = (Array.isArray(cfg.approver_assignees) && cfg.approver_assignees.length > 0)
      || (Array.isArray(cfg.approver_fields) && cfg.approver_fields.length > 0);
    if (!hasApprovers) issues.push('تاییدکننده‌ای انتخاب نشده است.');
  } else if (action.type === 'condition_branch') {
    const count = (Array.isArray(cfg.conditions_all) ? cfg.conditions_all.length : 0)
      + (Array.isArray(cfg.conditions_any) ? cfg.conditions_any.length : 0);
    if (count === 0) issues.push('شرطی برای شاخهٔ «اگر / وگرنه» تعریف نشده است.');
  } else if (action.type === 'switch_branch') {
    if (!Array.isArray(cfg.cases) || cfg.cases.length === 0) issues.push('حداقل یک مسیر برای مسیریابی اضافه کنید.');
  } else if (action.type === 'execute_workflow') {
    if (!String(cfg.target_workflow_id || '').trim()) issues.push('گردش کار مقصد انتخاب نشده است.');
  } else if (action.type === 'update_record' || action.type === 'update_related_record') {
    if (!String(cfg.field || '').trim()) issues.push('فیلد مقصد انتخاب نشده است.');
  } else if (action.type === 'run_ai_prompt') {
    if (!String(cfg.prompt_template || '').trim()) issues.push('دستور (پرامپت) هوش مصنوعی خالی است.');
  } else if (action.type === 'send_sms' || action.type === 'send_whatsapp_message') {
    if (!String(cfg.message || '').trim()) issues.push('متن پیام وارد نشده است.');
  } else if (action.type === 'send_email') {
    if (!String(cfg.subject || '').trim()) issues.push('موضوع ایمیل خالی است.');
  } else if (action.type === 'send_message') {
    const hasRecipients = (Array.isArray(cfg.recipient_fields) && cfg.recipient_fields.length > 0)
      || (Array.isArray(cfg.recipient_assignees) && cfg.recipient_assignees.length > 0)
      || (Array.isArray(cfg.manual_numbers) && cfg.manual_numbers.length > 0)
      || (Array.isArray(cfg.manual_emails) && cfg.manual_emails.length > 0)
      || (Array.isArray(cfg.manual_chat_ids) && cfg.manual_chat_ids.length > 0);
    if (!hasRecipients) issues.push('گیرنده‌ای انتخاب نشده است.');
  }

  return issues;
};

export const countWorkflowValidationIssuesDeep = (actions: WorkflowAction[]): number => {
  let count = 0;
  for (const action of actions) {
    count += getWorkflowActionValidationIssues(action).length;
    if (action.type === 'condition_branch') {
      count += countWorkflowValidationIssuesDeep(getNestedBranchList(action, 'then'));
      count += countWorkflowValidationIssuesDeep(getNestedBranchList(action, 'else'));
    } else if (action.type === 'request_approval') {
      count += countWorkflowValidationIssuesDeep(getNestedBranchList(action, 'on_approve'));
      count += countWorkflowValidationIssuesDeep(getNestedBranchList(action, 'on_reject'));
    } else if (action.type === 'switch_branch') {
      const cases = Array.isArray(action?.config?.cases) ? action.config.cases : [];
      for (const c of cases) {
        count += countWorkflowValidationIssuesDeep(Array.isArray(c?.actions) ? c.actions : []);
      }
      count += countWorkflowValidationIssuesDeep(getNestedBranchList(action, 'default'));
    }
  }
  return count;
};

export type WorkflowPaletteCategory = {
  id: string;
  title: string;
  accentColor: string;
  types: WorkflowActionType[];
};

export const WORKFLOW_PALETTE_CATEGORIES: WorkflowPaletteCategory[] = [
  {
    id: 'control',
    title: 'کنترل جریان و تایید',
    accentColor: '#d97706',
    types: ['condition_branch', 'switch_branch', 'request_approval', 'execute_workflow'],
  },
  {
    id: 'communication',
    title: 'ارتباطات و پیام‌رسانی',
    accentColor: '#2563eb',
    types: ['send_message', 'send_instagram_message', 'reply_instagram_comment', 'publish_story'],
  },
  {
    id: 'ai',
    title: 'هوش مصنوعی (AI Agent)',
    accentColor: '#7c3aed',
    types: ['run_ai_prompt'],
  },
  {
    id: 'records',
    title: 'داده‌ها و رکوردها',
    accentColor: '#059669',
    types: ['update_record', 'update_related_record', 'create_standalone_record', 'create_related_record', 'lock_record'],
  },
  {
    id: 'process',
    title: 'فرآیندها و مراحل',
    accentColor: '#0891b2',
    types: ['send_to_next_stages', 'send_to_specific_stage', 'activate_next_process_stage', 'activate_specific_process_stage', 'copy_process_template', 'execute_process'],
  },
];

export const AI_AGENT_TOOL_OPTIONS = [
  { value: 'read_records', label: 'خواندن و جستجوی رکوردها', description: 'مشاهده جزئیات رکورد جاری و مرتبط' },
  { value: 'search_knowledge', label: 'جستجو در دانش سازمانی و دستورالعمل‌ها', description: 'استفاده از اسناد مجاز سازمان' },
  { value: 'update_record', label: 'پیشنهاد / به‌روزرسانی فیلدهای رکورد', description: 'ویرایش کنترل‌شدهٔ فیلدها' },
  { value: 'create_record', label: 'ایجاد رکورد جدید', description: 'ساخت فعالیت، یادداشت یا رکورد مرتبط' },
  { value: 'send_message', label: 'تولید و ارسال پیام', description: 'پیشنویس یا ارسال پاسخ به مخاطب' },
] as const;
