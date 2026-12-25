// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  createGoalDataRuntime,
  executeGoalOperation,
  resolveGoalManagePermissionsServer,
} from './ai-goal-data';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const GOAL_ID = '33333333-3333-4333-8333-333333333333';

describe('ai-goal-data permissions & CRUD', () => {
  it('enforces __goals and per-module goal permissions fail-closed', () => {
    expect(resolveGoalManagePermissionsServer({
      __goals: { view: true, edit: true },
      invoices: { view: true, fields: { __goals_view: true, __goals_create: false, __goals_edit: true } },
    }, 'invoices')).toEqual({
      canViewGoal: true,
      canCreateGoal: false,
      canEditGoal: true,
    });

    expect(resolveGoalManagePermissionsServer({
      __goals: { view: false, edit: true },
      invoices: { view: true },
    }, 'invoices')).toEqual({
      canViewGoal: false,
      canCreateGoal: false,
      canEditGoal: false,
    });
  });

  it('validates constraints and rejects unauthorized prepare_goal', async () => {
    const read = vi.fn(async () => [{ id: GOAL_ID, name: 'هدف قدیمی' }]);
    const runtime = createGoalDataRuntime({
      access: {
        orgId: ORG_ID,
        userId: USER_ID,
        roleId: null,
        allowedRoleIds: [],
        allowedUserIds: [USER_ID],
        modules: [{ id: 'invoices', table: 'invoices', label: 'فاکتور فروش', recordScope: 'all', fields: [] }],
      },
      canRead: () => true,
      read,
      fieldAllowed: () => true,
      permissions: {
        __goals: { view: true, edit: true },
        invoices: { view: true, fields: { __goals_create: true, __goals_edit: false } },
      },
    });

    const denied = await runtime.execute('prepare_goal', {
      operation: 'update',
      moduleId: 'invoices',
      goalId: GOAL_ID,
      name: 'هدف جدید',
    });
    expect(denied).toMatchObject({ allowed: false });

    const ok = await runtime.execute('prepare_goal', {
      operation: 'create',
      moduleId: 'invoices',
      name: 'فروش ماهانه تیم',
      goalScope: 'team',
      periodUnit: 'month',
      subperiodUnit: 'week',
      metricType: 'sum',
      metricFieldKey: 'total_invoice_amount',
      targetValue: 500000000,
    });
    expect(ok).toMatchObject({ prepared: true, requiresConfirmation: true });
    expect(runtime.pendingOperations).toHaveLength(1);

    await expect(runtime.execute('prepare_goal', {
      operation: 'create',
      moduleId: 'invoices',
      name: 'هدف نامعتبر',
      periodUnit: 'century',
    })).rejects.toThrow();
  });

  it('executes create and update scoped strictly to org_id', async () => {
    const restSelect = vi.fn(async () => [{ id: GOAL_ID }]);
    const restInsert = vi.fn(async () => [{ id: GOAL_ID }]);
    const restPatch = vi.fn(async () => [{ id: GOAL_ID }]);
    const authContext = {
      orgId: ORG_ID,
      userId: USER_ID,
      permissions: { __goals: { view: true, edit: true }, invoices: { view: true } },
    };

    const created = await executeGoalOperation({
      supabaseUrl: 'https://test.local',
      serviceRoleKey: 'svc',
      authContext,
      proposed: {
        operation: 'create',
        module_id: 'invoices',
        name: 'هدف جدید',
        goal_scope: 'personal',
        period_unit: 'month',
        subperiod_unit: 'week',
        metric_type: 'count',
        target_value: 20,
      },
      restSelect,
      restInsert,
      restPatch,
    });
    expect(created.status).toBe(200);
    expect(restInsert).toHaveBeenCalledWith(
      'https://test.local',
      'svc',
      'goals',
      [expect.objectContaining({ org_id: ORG_ID, module_id: 'invoices', created_by: USER_ID })],
    );

    const updated = await executeGoalOperation({
      supabaseUrl: 'https://test.local',
      serviceRoleKey: 'svc',
      authContext,
      proposed: {
        operation: 'update',
        module_id: 'invoices',
        goal_id: GOAL_ID,
        name: 'هدف ویرایش‌شده',
        target_value: 30,
      },
      restSelect,
      restInsert,
      restPatch,
    });
    expect(updated.status).toBe(200);
    expect(restPatch).toHaveBeenCalledWith(
      'https://test.local',
      'svc',
      'goals',
      { id: `eq.${GOAL_ID}`, org_id: `eq.${ORG_ID}` },
      expect.objectContaining({ name: 'هدف ویرایش‌شده', updated_by: USER_ID }),
    );
  });
});
