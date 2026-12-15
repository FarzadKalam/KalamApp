import { describe, expect, it } from 'vitest';
import {
  canActorResolveApproval,
  canActorViewAgentRun,
  canActorViewApproval,
  normalizeApprovalScope,
} from './ai-approval-policy.ts';

describe('ai-approval-policy', () => {
  const managerActor = {
    userId: 'manager-1',
    roleId: 'role-admin',
    canManageAgents: true,
    canViewAgent: () => true,
    canEditAgent: () => true,
  };

  const employeeActor = {
    userId: 'user-a',
    roleId: 'role-sales',
    canManageAgents: false,
    canViewAgent: () => true,
    canEditAgent: () => false,
  };

  const otherEmployeeActor = {
    userId: 'user-b',
    roleId: 'role-sales',
    canManageAgents: false,
    canViewAgent: () => true,
    canEditAgent: () => false,
  };

  it('keeps interactive_chat approvals strictly private to the initiator (even from managers)', () => {
    const chatApproval = {
      id: 'act-1',
      approval_scope: 'interactive_chat',
      channel: 'web',
      agent_key: 'sales_leads',
      created_by: 'user-a',
      thread_id: 'thread-1',
    };

    expect(normalizeApprovalScope(chatApproval)).toBe('interactive_chat');
    expect(canActorViewApproval(chatApproval, employeeActor)).toBe(true);
    expect(canActorResolveApproval(chatApproval, employeeActor)).toBe(true);

    // Other users and even org managers must NOT see or resolve private chat approvals
    expect(canActorViewApproval(chatApproval, otherEmployeeActor)).toBe(false);
    expect(canActorResolveApproval(chatApproval, otherEmployeeActor)).toBe(false);
    expect(canActorViewApproval(chatApproval, managerActor)).toBe(false);
    expect(canActorResolveApproval(chatApproval, managerActor)).toBe(false);
  });

  it('allows explicitly shared thread participants to view (but not resolve) interactive_chat approvals', () => {
    const chatApproval = {
      id: 'act-2',
      approval_scope: 'interactive_chat',
      created_by: 'user-a',
      thread_id: 'thread-shared',
      agent_key: 'lead_orchestrator',
    };

    const sharedViewer = {
      ...otherEmployeeActor,
      accessibleSharedThreadIds: new Set(['thread-shared']),
    };

    expect(canActorViewApproval(chatApproval, sharedViewer)).toBe(true);
    expect(canActorResolveApproval(chatApproval, sharedViewer)).toBe(false);
  });

  it('routes autonomous_action approvals only to targeted approvers or agent managers', () => {
    const autoApproval = {
      id: 'act-auto-1',
      approval_scope: 'autonomous_action',
      source_type: 'background_agent',
      channel: 'background',
      agent_key: 'sales_leads',
      created_by: null,
      approver_user_ids: ['user-a'],
      approver_role_ids: [],
    };

    expect(normalizeApprovalScope(autoApproval)).toBe('autonomous_action');
    expect(canActorViewApproval(autoApproval, employeeActor)).toBe(true);
    expect(canActorResolveApproval(autoApproval, employeeActor)).toBe(true);

    // Unrelated employee cannot see or resolve it
    expect(canActorViewApproval(autoApproval, otherEmployeeActor)).toBe(false);
    expect(canActorResolveApproval(autoApproval, otherEmployeeActor)).toBe(false);

    // Agent manager can see and resolve autonomous actions
    expect(canActorViewApproval(autoApproval, managerActor)).toBe(true);
    expect(canActorResolveApproval(autoApproval, managerActor)).toBe(true);
  });

  it('hides expired autonomous approvals', () => {
    const expired = {
      id: 'act-exp',
      approval_scope: 'autonomous_action',
      agent_key: 'sales_leads',
      approver_user_ids: ['user-a'],
      expires_at: '2025-01-01T00:00:00Z',
    };
    expect(canActorViewApproval(expired, employeeActor, Date.parse('2026-01-01T00:00:00Z'))).toBe(false);
    expect(canActorResolveApproval(expired, employeeActor, Date.parse('2026-01-01T00:00:00Z'))).toBe(false);
  });

  it('keeps interactive_chat agent runs private from managers', () => {
    const interactiveRun = {
      id: 'run-1',
      execution_policy: 'interactive_chat',
      agent_key: 'sales_leads',
      initiated_by: 'user-a',
    };
    expect(canActorViewAgentRun(interactiveRun, employeeActor)).toBe(true);
    expect(canActorViewAgentRun(interactiveRun, managerActor)).toBe(false);
    expect(canActorViewAgentRun(interactiveRun, otherEmployeeActor)).toBe(false);
  });
});
