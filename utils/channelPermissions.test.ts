import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHANNEL_ALLOWED_ENTITIES,
  canAccessChannelMessage,
  filterNotificationUnreadSummaryByPermissions,
  getChannelConditionFields,
  resolveChannelPermission,
  stripDisabledEntityConditions,
  syncLegacyFieldsFromChannelPolicy,
} from './channelPermissions';
import { EMPTY_NOTIFICATION_UNREAD_SUMMARY } from './notificationUnreadSummary';

describe('unified channel permissions', () => {
  it('derives backward-compatible policies from legacy __communications and voip_call_reports', () => {
    const legacy = {
      __communications: {
        view: true,
        edit: true,
        fields: {
          use_sms: true,
          use_voip: true,
          use_bot_channels: false,
          use_email: true,
          send_email: false,
          manage_groups: true,
        },
      },
      voip_call_reports: {
        view: true,
        record_scope: 'team',
        view_conditions: { conditions_all: [{ id: 'c1', field: 'extension', operator: 'eq', value: '101' }], conditions_any: [] },
      },
    };
    expect(resolveChannelPermission(legacy as any, 'sms')).toMatchObject({ enabled: true, view_inbound: true, view_outbound: true, notify: true, app_notify: true, scope: 'all' });
    expect(resolveChannelPermission(legacy as any, 'voip')).toMatchObject({ enabled: true, scope: 'team' });
    expect(resolveChannelPermission(legacy as any, 'whatsapp').enabled).toBe(false);
    expect(resolveChannelPermission(legacy as any, 'bot_group').enabled).toBe(false);
    expect(resolveChannelPermission(legacy as any, 'email')).toMatchObject({ enabled: true, send: false });
    expect(resolveChannelPermission(legacy as any, 'internal_groups')).toMatchObject({ enabled: true, manage: true });
  });

  it('enforces inbound-only SMS and separates notify permission from inbox view', () => {
    const perms = {
      __communications: {
        view: true,
        edit: true,
        channel_policies: {
          sms: {
            enabled: true,
            view_inbound: true,
            view_outbound: false,
            send: false,
            manage: false,
            notify: false,
            include_unmatched: false,
            scope: 'own',
            view_conditions: {
              conditions_all: [{ id: 't1', field: 'tags', operator: 'contains', value: 'VIP' }],
              conditions_any: [],
            },
          },
        },
      },
    };
    const viewer = { userId: 'u1', roleId: 'r1' };
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c1', assigneeId: 'u1', tags: ['VIP'], viewer })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'outbound', recordId: 'c1', assigneeId: 'u1', tags: ['VIP'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', forNotify: true, recordId: 'c1', assigneeId: 'u1', tags: ['VIP'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', forAppNotify: true, recordId: 'c1', assigneeId: 'u1', tags: ['VIP'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c1', assigneeId: 'u2', tags: ['VIP'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c1', assigneeId: 'u1', tags: ['عادی'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: null, tags: ['VIP'], viewer })).toBe(false);
  });

  it('keeps legacy fields synchronized when saving channel policies', () => {
    const next = syncLegacyFieldsFromChannelPolicy(
      { use_sms: true, use_email: true, send_email: true },
      'sms',
      { enabled: false, view_inbound: false, view_outbound: false, send: false, manage: false, notify: false, app_notify: false, include_unmatched: false, scope: 'all', allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES }, view_conditions: { conditions_all: [], conditions_any: [] } },
    );
    expect(next.use_sms).toBe(false);
    expect(next.use_email).toBe(true);
  });

  it('scopes VoIP calls by user extension/operator_code even for unknown callers without CRM records', () => {
    const perms = {
      __communications: {
        view: true,
        edit: true,
        channel_policies: {
          voip: {
            enabled: true,
            view_inbound: true,
            view_outbound: true,
            send: true,
            manage: false,
            notify: true,
            app_notify: true,
            include_unmatched: true,
            scope: 'own',
            allowed_entities: { ...DEFAULT_CHANNEL_ALLOWED_ENTITIES },
            view_conditions: { conditions_all: [], conditions_any: [] },
          },
        },
      },
    };
    const viewer = { userId: 'u1', roleId: 'r1', voipExtension: '100', voipOperatorCode: '821063' };
    expect(canAccessChannelMessage(perms as any, 'voip', {
      direction: 'inbound',
      recordId: null,
      extra: { extension: '100' },
      viewer,
    })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'voip', {
      direction: 'inbound',
      recordId: null,
      extra: { extension: '821063' },
      viewer,
    })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'voip', {
      direction: 'inbound',
      recordId: null,
      extra: { extension: '101' },
      viewer,
    })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'voip', {
      direction: 'inbound',
      recordId: null,
      assigneeId: 'u1',
      extra: { extension: '' },
      viewer,
    })).toBe(true);
  });

  it('evaluates multi-rule OR groups where each rule has its own direction, scope and AND/OR conditions', () => {
    const perms = {
      __communications: {
        view: true,
        edit: true,
        channel_policies: {
          sms: {
            enabled: true,
            view_inbound: true,
            view_outbound: true,
            send: true,
            manage: false,
            notify: true,
            include_unmatched: true,
            scope: 'all',
            view_conditions: { conditions_all: [], conditions_any: [] },
            rules: [
              {
                id: 'r1',
                label: 'دریافتی‌های خودم',
                direction: 'inbound',
                scope: 'own',
                include_unmatched: false,
                notify: true,
                view_conditions: { conditions_all: [], conditions_any: [] },
              },
              {
                id: 'r2',
                label: 'ارسالی‌های خودم',
                direction: 'outbound',
                scope: 'own',
                include_unmatched: false,
                notify: false,
                view_conditions: { conditions_all: [], conditions_any: [] },
              },
              {
                id: 'r3',
                label: 'دریافتی فوری',
                direction: 'inbound',
                scope: 'all',
                include_unmatched: true,
                notify: true,
                view_conditions: {
                  conditions_all: [{ id: 'c1', field: 'tags', operator: 'contains', value: 'فوری' }],
                  conditions_any: [],
                },
              },
              {
                id: 'r4',
                label: 'دریافتی مشتریان VIP',
                direction: 'inbound',
                scope: 'all',
                include_unmatched: false,
                notify: true,
                view_conditions: {
                  conditions_all: [{ id: 'c2', field: 'tags', operator: 'contains', value: 'VIP' }],
                  conditions_any: [],
                },
              },
            ],
          },
        },
      },
    };
    const viewer = { userId: 'u1', roleId: 'r1' };
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c1', assigneeId: 'u1', tags: ['عادی'], viewer })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'outbound', recordId: 'c1', assigneeId: 'u1', tags: ['عادی'], viewer })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c2', assigneeId: 'u2', tags: ['فوری'], viewer })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c3', assigneeId: 'u2', tags: ['VIP'], viewer })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'outbound', recordId: 'c3', assigneeId: 'u2', tags: ['VIP'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c4', assigneeId: 'u2', tags: ['عادی'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'outbound', forNotify: true, recordId: 'c1', assigneeId: 'u1', viewer })).toBe(false);
  });

  it('separates app_notify from in-app notify at both channel and rule level', () => {
    const perms = {
      __communications: {
        view: true,
        edit: true,
        channel_policies: {
          whatsapp: {
            enabled: true,
            view_inbound: true,
            view_outbound: true,
            send: true,
            manage: false,
            notify: false,
            app_notify: true,
            include_unmatched: true,
            scope: 'all',
            view_conditions: { conditions_all: [], conditions_any: [] },
          },
          sms: {
            enabled: true,
            view_inbound: true,
            view_outbound: true,
            send: true,
            manage: false,
            notify: true,
            app_notify: true,
            include_unmatched: true,
            scope: 'all',
            view_conditions: { conditions_all: [], conditions_any: [] },
            rules: [
              {
                id: 'r_app_only',
                label: 'فقط اعلان اپلیکیشن',
                direction: 'inbound',
                scope: 'all',
                include_unmatched: true,
                notify: false,
                app_notify: true,
                view_conditions: { conditions_all: [], conditions_any: [] },
              },
            ],
          },
        },
      },
    };
    expect(canAccessChannelMessage(perms as any, 'whatsapp', { direction: 'inbound', forNotify: true })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'whatsapp', { direction: 'inbound', forAppNotify: true })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', forNotify: true })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', forAppNotify: true })).toBe(true);
  });

  it('enforces allowed_entities for customers/suppliers/employees and filters condition fields accordingly', () => {
    const restrictedEntities = { customers: true, suppliers: false, employees: false };
    const fields = getChannelConditionFields('sms', restrictedEntities);
    expect(fields.some((f) => f.key.startsWith('customer.'))).toBe(true);
    expect(fields.some((f) => f.key.startsWith('supplier.'))).toBe(false);
    expect(fields.some((f) => f.key.startsWith('employee.'))).toBe(false);
    const modField = fields.find((f) => f.key === 'module_id');
    expect(modField?.options?.map((o) => o.value)).toEqual(['customers', 'leads']);

    const stripped = stripDisabledEntityConditions(
      {
        conditions_all: [
          { id: '1', field: 'customer.city', operator: 'eq', value: 'تهران' },
          { id: '2', field: 'supplier.city', operator: 'eq', value: 'شیراز' },
          { id: '3', field: 'employee.department', operator: 'eq', value: 'فروش' },
        ],
        conditions_any: [{ id: '4', field: 'tags', operator: 'contains', value: 'VIP' }],
      },
      restrictedEntities,
    );
    expect(stripped.conditions_all.map((c: any) => c.field)).toEqual(['customer.city']);
    expect(stripped.conditions_any.map((c: any) => c.field)).toEqual(['tags']);

    const perms = {
      __communications: {
        view: true,
        edit: true,
        channel_policies: {
          sms: {
            enabled: true,
            view_inbound: true,
            view_outbound: true,
            send: true,
            manage: false,
            notify: true,
            app_notify: true,
            include_unmatched: true,
            scope: 'all',
            allowed_entities: restrictedEntities,
            view_conditions: {
              conditions_all: [
                { id: 'c1', field: 'customer.credit_limit', operator: 'gte', value: '1000' },
                { id: 'c2', field: 'customer.is_vip', operator: 'is_true', value: '' },
              ],
              conditions_any: [],
            },
          },
        },
      },
    };
    expect(canAccessChannelMessage(perms as any, 'sms', {
      direction: 'inbound',
      moduleId: 'suppliers',
      recordId: 's1',
      extra: { supplier_id: 's1' },
    })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', {
      direction: 'inbound',
      moduleId: 'customers',
      recordId: 'c1',
      extra: { customer: { credit_limit: 5000, is_vip: true } },
    })).toBe(true);
    expect(canAccessChannelMessage(perms as any, 'sms', {
      direction: 'inbound',
      moduleId: 'customers',
      recordId: 'c1',
      extra: { customer: { credit_limit: 500, is_vip: true } },
    })).toBe(false);
  });

  it('filters notification unread summary by channel permissions and visible counts for narrowed rules', () => {
    const raw = {
      ...EMPTY_NOTIFICATION_UNREAD_SUMMARY,
      instagram_messages: 7,
      sms_messages: 5,
      voip_calls: 3,
      bot_messages: 9,
      bot_group_messages: 4,
      bot_direct_messages: 5,
      notes: 6,
      tasks: 2,
      responsibilities: 1,
    };

    const perms = {
      __communications: {
        view: true,
        edit: true,
        channel_policies: {
          instagram: { enabled: true, view_inbound: true, view_outbound: true, send: true, manage: false, notify: false, app_notify: true, include_unmatched: true, scope: 'all', view_conditions: { conditions_all: [], conditions_any: [] } },
          sms: { enabled: false, view_inbound: false, view_outbound: false, send: false, manage: false, notify: false, app_notify: false, include_unmatched: false, scope: 'all', view_conditions: { conditions_all: [], conditions_any: [] } },
          voip: { enabled: true, view_inbound: true, view_outbound: true, send: true, manage: false, notify: true, app_notify: true, include_unmatched: true, scope: 'own', view_conditions: { conditions_all: [], conditions_any: [] } },
          bot_group: { enabled: true, view_inbound: true, view_outbound: true, send: true, manage: false, notify: true, app_notify: true, include_unmatched: true, scope: 'all', view_conditions: { conditions_all: [], conditions_any: [] } },
          bot_direct: { enabled: false, view_inbound: false, view_outbound: false, send: false, manage: false, notify: false, app_notify: false, include_unmatched: false, scope: 'all', view_conditions: { conditions_all: [], conditions_any: [] } },
        },
      },
    };

    const notifyFiltered = filterNotificationUnreadSummaryByPermissions(raw, perms as any, {
      forNotify: true,
      visibleCountsBySection: { voip_calls: 1 },
    });
    expect(notifyFiltered.instagram_messages).toBe(0);
    expect(notifyFiltered.sms_messages).toBe(0);
    expect(notifyFiltered.voip_calls).toBe(1);
    expect(notifyFiltered.bot_group_messages).toBe(4);
    expect(notifyFiltered.bot_direct_messages).toBe(0);
    expect(notifyFiltered.bot_messages).toBe(4);
    expect(notifyFiltered.tasks).toBe(2);
    expect(notifyFiltered.responsibilities).toBe(1);

    const rootDenied = filterNotificationUnreadSummaryByPermissions(raw, { __communications: { view: false } } as any);
    expect(rootDenied.instagram_messages).toBe(0);
    expect(rootDenied.notes).toBe(0);
    expect(rootDenied.sms_messages).toBe(0);
    expect(rootDenied.tasks).toBe(2);
  });
});
