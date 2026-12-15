import { describe, expect, it } from 'vitest';
import { heuristicSelectAgentsAndCapabilities } from '../../supabase/functions/_shared/ai-agent-kernel';
import {
  buildWorkflowProposalSummaryLines,
  canEditWorkflowsPermission,
  canViewWorkflowsPermission,
  createWorkflowToolRuntime,
  isAllowedWorkflowModule,
} from '../../supabase/functions/_shared/ai-workflow-tools';

describe('ai-workflow-tools', () => {
  it('enforces __workflows RBAC permissions strictly', () => {
    expect(canViewWorkflowsPermission(undefined)).toBe(true);
    expect(canViewWorkflowsPermission({ __workflows: { view: false, edit: true } })).toBe(false);
    expect(canEditWorkflowsPermission({ __workflows: { view: false, edit: true } })).toBe(false);
    expect(canEditWorkflowsPermission({ __workflows: { view: true, edit: false } })).toBe(false);
    expect(canEditWorkflowsPermission({ __workflows: { view: true, edit: true } })).toBe(true);
  });

  it('blocks SaaS admin modules in workflows', () => {
    expect(isAllowedWorkflowModule('tasks')).toBe(true);
    expect(isAllowedWorkflowModule('projects')).toBe(true);
    expect(isAllowedWorkflowModule('saas_orgs')).toBe(false);
    expect(isAllowedWorkflowModule('saas_support_tickets')).toBe(false);
  });

  it('disables workflow tools when __workflows view is denied, and prepares create/duplicate proposals when permitted', async () => {
    const deniedRuntime = createWorkflowToolRuntime({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      authContext: {
        orgId: '11111111-1111-4111-8111-111111111111',
        userId: '22222222-2222-4222-8222-222222222222',
        permissions: { __workflows: { view: false, edit: false }, tasks: { view: true } },
      },
      grounding: {
        freeChatMode: false,
        agentStates: { project_process: { canUse: true, canView: true, canChat: true } },
      },
      selectedAgents: ['project_process'],
      accessModules: [{ id: 'tasks', table: 'tasks', label: 'فعالیت‌ها', recordScope: 'all', fields: [] }],
    });
    expect(deniedRuntime?.tools.length).toBe(0);

    const runtime = createWorkflowToolRuntime({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      authContext: {
        orgId: '11111111-1111-4111-8111-111111111111',
        userId: '22222222-2222-4222-8222-222222222222',
        permissions: { __workflows: { view: true, edit: true }, tasks: { view: true } },
      },
      grounding: {
        freeChatMode: false,
        planContext: { available: true },
        agentStates: { project_process: { canUse: true, canView: true, canChat: true } },
      },
      selectedAgents: ['project_process'],
      accessModules: [{ id: 'tasks', table: 'tasks', label: 'فعالیت‌ها', recordScope: 'all', fields: [] }],
    });

    expect(runtime?.tools.length).toBe(3);

    // Must block SaaS-only workflow action
    await expect(
      runtime!.execute('prepare_workflow', {
        operation: 'create',
        name: 'تست غیرمجاز',
        module_id: 'tasks',
        trigger_type: 'on_create',
        actions: [{ type: 'send_saas_invoice', config: {} }],
      }),
    ).rejects.toThrow();

    const prepRes: any = await runtime!.execute('prepare_workflow', {
      operation: 'create',
      name: 'یادآوری فعالیت جدید',
      module_id: 'tasks',
      trigger_type: 'on_create',
      execution_mode: 'first_match',
      conditions_all: [{ field: 'priority', operator: 'eq', value: 'high' }],
      actions: [{ type: 'send_note', config: { text: 'لطفاً پیگیری شود.' } }],
      is_active: true,
    });
    expect(prepRes.readyForApproval).toBe(true);
    expect(runtime!.pendingOperations.length).toBe(1);
    expect(buildWorkflowProposalSummaryLines({
      operation: 'create',
      name: 'یادآوری فعالیت جدید',
      moduleId: 'tasks',
      moduleLabel: 'فعالیت‌ها',
      triggerType: 'on_create',
      executionMode: 'first_match',
      conditionsAll: [{ field: 'priority', operator: 'eq', value: 'high' }],
      conditionsAny: [],
      actions: [{ type: 'send_note', config: {} }],
      isActive: true,
    }).length).toBe(5);
  });

  it('allows lead_orchestrator to access workflows when project_process & __workflows are permitted, and blocks read-only write tool', () => {
    const wfRoute = heuristicSelectAgentsAndCapabilities({
      message: 'وقتی فاکتور تایید شد خودکار پیامک بفرست',
    });
    expect(wfRoute.agents).toContain('project_process');
    expect(wfRoute.capabilities).not.toContain('record_creation');

    const leadReadOnlyWf = createWorkflowToolRuntime({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      authContext: {
        orgId: '11111111-1111-4111-8111-111111111111',
        userId: '22222222-2222-4222-8222-222222222222',
        permissions: { __workflows: { view: true, edit: false }, tasks: { view: true } },
      },
      grounding: {
        freeChatMode: false,
        agentStates: {
          lead_orchestrator: { canUse: true, canView: true, canChat: true },
          project_process: { canUse: true, canView: true, canChat: true },
        },
      },
      selectedAgents: ['lead_orchestrator'],
      accessModules: [{ id: 'tasks', table: 'tasks', label: 'فعالیت‌ها', recordScope: 'all', fields: [] }],
    });
    expect(leadReadOnlyWf).not.toBeNull();
    expect(leadReadOnlyWf!.tools.map((t: any) => t.function.name)).toEqual(['list_workflows', 'get_workflow_definition']);

    const leadBlockedProjectAgent = createWorkflowToolRuntime({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      authContext: {
        orgId: '11111111-1111-4111-8111-111111111111',
        userId: '22222222-2222-4222-8222-222222222222',
        permissions: { __workflows: { view: true, edit: true }, tasks: { view: true } },
      },
      grounding: {
        freeChatMode: false,
        agentStates: {
          lead_orchestrator: { canUse: true, canView: true, canChat: true },
          project_process: { canUse: false, canView: false, canChat: false },
        },
      },
      selectedAgents: ['lead_orchestrator'],
      accessModules: [],
    });
    expect(leadBlockedProjectAgent).toBeNull();
  });
});
