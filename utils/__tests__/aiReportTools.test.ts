import { describe, expect, it } from 'vitest';
import { heuristicSelectAgentsAndCapabilities } from '../../supabase/functions/_shared/ai-agent-kernel';
import {
  buildReportProposalSummaryLines,
  canEditReportsPermission,
  canViewAllReportsPermission,
  canViewReportsPermission,
  createReportToolRuntime,
  isAllowedReportModule,
  isReportVisibleToActor,
  normalizeReportDefinitionConfigPayload,
} from '../../supabase/functions/_shared/ai-report-tools';

describe('ai-report-tools', () => {
  it('enforces __reports RBAC permissions accurately', () => {
    expect(canViewReportsPermission(undefined)).toBe(true);
    expect(canViewReportsPermission({ __reports: { view: false } })).toBe(false);
    expect(canViewReportsPermission({ __reports: { view: true, fields: { hub_page: false } } })).toBe(false);
    expect(canViewAllReportsPermission({ __reports: { view: true, fields: { all_reports: false } } })).toBe(false);
    expect(canEditReportsPermission({ __reports: { view: true, edit: false } })).toBe(false);
    expect(canEditReportsPermission({ __reports: { view: true, edit: true, fields: { builder_page: false } } })).toBe(false);
    expect(canEditReportsPermission({ __reports: { view: true, edit: true, fields: { builder_page: true } } })).toBe(true);
  });

  it('blocks SaaS admin and accounting-excluded modules from report tools', () => {
    expect(isAllowedReportModule('invoices')).toBe(true);
    expect(isAllowedReportModule('customers')).toBe(true);
    expect(isAllowedReportModule('saas_orgs')).toBe(false);
    expect(isAllowedReportModule('saas_support_tickets')).toBe(false);
    expect(isAllowedReportModule('journal_entries')).toBe(false);
  });

  it('checks report visibility for non-all_reports roles using viewer lists or creator', () => {
    const report = {
      org_id: 'org-1',
      created_by: 'user-owner',
      config: {
        viewer_user_ids: ['user-viewer'],
        viewer_role_ids: ['role-sales'],
        schedule: { enabled: true, recipient_user_ids: ['user-sched'] },
      },
    };
    const restrictedPerms = { __reports: { view: true, fields: { all_reports: false } } };
    expect(isReportVisibleToActor(report, { orgId: 'org-2', userId: 'user-owner', permissions: {} })).toBe(false);
    expect(isReportVisibleToActor(report, { orgId: 'org-1', userId: 'user-other', roleId: 'role-other', permissions: restrictedPerms })).toBe(false);
    expect(isReportVisibleToActor(report, { orgId: 'org-1', userId: 'user-viewer', roleId: 'role-other', permissions: restrictedPerms })).toBe(true);
    expect(isReportVisibleToActor(report, { orgId: 'org-1', userId: 'user-other', roleId: 'role-sales', permissions: restrictedPerms })).toBe(true);
    expect(isReportVisibleToActor(report, { orgId: 'org-1', userId: 'user-sched', roleId: 'role-other', permissions: restrictedPerms })).toBe(true);
  });

  it('runs instant ad-hoc report_preview cleanly without leaking raw UUIDs and prepares report definitions', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const userId = '22222222-2222-4222-8222-222222222222';
    const uuidStatus = '33333333-3333-4333-8333-333333333333';

    const runtime = createReportToolRuntime({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      authContext: {
        orgId,
        userId,
        roleId: null,
        permissions: {
          __reports: { view: true, edit: true, fields: { hub_page: true, builder_page: true, all_reports: true } },
          invoices: { view: true },
        },
      },
      grounding: {
        freeChatMode: false,
        planContext: { available: true, features: { advanced_reports: true } },
        companySettings: { currency_label: 'تومان' },
        agentStates: { lead_orchestrator: { canUse: true, canView: true, canChat: true } },
      },
      selectedAgents: ['lead_orchestrator'],
      accessModules: [
        {
          id: 'invoices',
          table: 'invoices',
          label: 'فاکتور فروش',
          recordScope: 'all',
          fields: [
            { key: 'status', label: 'وضعیت', type: 'status' },
            { key: 'total_invoice_amount', label: 'مبلغ کل', type: 'price' },
          ],
        },
      ],
      readPermittedModuleRows: async () => [
        { id: 'r1', status: 'paid', total_invoice_amount: 150000 },
        { id: 'r2', status: 'paid', total_invoice_amount: 250000 },
        { id: 'r3', status: uuidStatus, total_invoice_amount: 50000 },
      ],
    });

    expect(runtime).not.toBeNull();
    const previewRes: any = await runtime!.execute('run_report_preview', {
      moduleId: 'invoices',
      title: 'جمع فروش بر اساس وضعیت',
      groupBy: 'status',
      metricType: 'sum',
      metricField: 'total_invoice_amount',
      defaultOutput: 'bar',
    });

    expect(previewRes.success).toBe(true);
    expect(previewRes.isInstant).toBe(true);
    expect(runtime!.reportCards.length).toBe(1);
    const card = runtime!.reportCards[0];
    expect(card.defaultMode).toBe('bar');
    expect(card.rows[0].value).toBe(400000);
    // Ensure UUID status never leaks raw UUID into display labels
    expect(card.rows.map((r) => r.label).join(' ')).not.toContain(uuidStatus);
    expect(card.rows[1].label).toBe('وضعیت ثبت‌شده');

    const prepRes: any = await runtime!.execute('prepare_report_definition', {
      operation: 'create',
      name: 'گزارش فاکتورهای پرداخت‌شده',
      module_id: 'invoices',
      config: normalizeReportDefinitionConfigPayload({
        metric_type: 'sum',
        metric_fields: ['total_invoice_amount'],
        group_bys: [{ field: 'status', direction: 'asc' }],
        output_modes: ['table', 'bar'],
      }),
    });
    expect(prepRes.readyForApproval).toBe(true);
    expect(runtime!.pendingOperations.length).toBe(1);
    expect(buildReportProposalSummaryLines({
      operation: 'create',
      name: 'گزارش فاکتورهای پرداخت‌شده',
      moduleId: 'invoices',
      moduleLabel: 'فاکتور فروش',
      config: runtime!.pendingOperations[0].config,
    }).length).toBe(5);
  });

  it('routes natural report queries to lead_orchestrator first and pushes DB filters from sales_leads preview', async () => {
    const routed = heuristicSelectAgentsAndCapabilities({
      message: 'گزارش فاکتورهای مانده دار یک ماه گذشته رو بهم بده',
    });
    expect(routed.agents[0]).toBe('lead_orchestrator');
    expect(routed.capabilities).not.toContain('record_creation');

    const capturedFilters: any[] = [];
    const salesRuntime = createReportToolRuntime({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      authContext: {
        orgId: '11111111-1111-4111-8111-111111111111',
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: null,
        permissions: {
          __reports: { view: true, edit: true, fields: { hub_page: true, builder_page: true, all_reports: true } },
          invoices: { view: true },
        },
      },
      grounding: {
        freeChatMode: false,
        planContext: { available: true, features: { advanced_reports: true } },
        companySettings: { currency_label: 'تومان' },
        agentStates: { sales_leads: { canUse: true, canView: true, canChat: true } },
      },
      selectedAgents: ['sales_leads'],
      accessModules: [
        {
          id: 'invoices',
          table: 'invoices',
          label: 'فاکتور فروش',
          recordScope: 'all',
          fields: [
            { key: 'invoice_date', label: 'تاریخ فاکتور', type: 'date' },
            { key: 'remaining_balance', label: 'مانده', type: 'price' },
          ],
        },
      ],
      readPermittedModuleRows: async (_mod, _cols, _limit, dbFilters) => {
        capturedFilters.push(...(dbFilters || []));
        return [{ id: 'inv-1', invoice_date: '2026-12-10', remaining_balance: 90000 }];
      },
    });

    expect(salesRuntime).not.toBeNull();
    expect(salesRuntime!.tools.some((t: any) => t?.function?.name === 'run_report_preview')).toBe(true);
    const res: any = await salesRuntime!.execute('run_report_preview', {
      moduleId: 'invoices',
      title: 'فاکتورهای ماند‌ه‌دار یک ماه گذشته',
      conditionsAll: [
        { field: 'invoice_date', operator: 'last_30_days' },
        { field: 'remaining_balance', operator: 'gt', value: 1 },
      ],
      metricType: 'sum',
      metricField: 'remaining_balance',
    });
    expect(res.success).toBe(true);
    expect(capturedFilters.some((f) => f.field === 'invoice_date' && f.operator === 'gte')).toBe(true);
    expect(capturedFilters.some((f) => f.field === 'remaining_balance' && f.operator === 'gt' && f.value === 1)).toBe(true);

    // Colloquial query without the word 'گزارش' must also prioritize lead_orchestrator when allowed
    expect(heuristicSelectAgentsAndCapabilities({ message: 'چقدر از مشتری‌ها طلبکاریم؟' }).agents[0]).toBe('lead_orchestrator');
    // Sales-only role without lead_orchestrator cleanly falls back to allowed agent (sales_leads)
    expect(heuristicSelectAgentsAndCapabilities({
      message: 'چقدر از مشتری‌ها طلبکاریم؟',
      allowedAgents: ['sales_leads'],
    }).agents).toEqual(['sales_leads']);
  });
});
