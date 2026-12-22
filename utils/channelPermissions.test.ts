import { describe, expect, it } from 'vitest';
import {
  canAccessChannelMessage,
  resolveChannelPermission,
  syncLegacyFieldsFromChannelPolicy,
} from './channelPermissions';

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
    expect(resolveChannelPermission(legacy as any, 'sms')).toMatchObject({ enabled: true, view_inbound: true, view_outbound: true, notify: true, scope: 'all' });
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
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c1', assigneeId: 'u2', tags: ['VIP'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: 'c1', assigneeId: 'u1', tags: ['عادی'], viewer })).toBe(false);
    expect(canAccessChannelMessage(perms as any, 'sms', { direction: 'inbound', recordId: null, tags: ['VIP'], viewer })).toBe(false);
  });

  it('keeps legacy fields synchronized when saving channel policies', () => {
    const next = syncLegacyFieldsFromChannelPolicy(
      { use_sms: true, use_email: true, send_email: true },
      'sms',
      { enabled: false, view_inbound: false, view_outbound: false, send: false, manage: false, notify: false, include_unmatched: false, scope: 'all', view_conditions: { conditions_all: [], conditions_any: [] } },
    );
    expect(next.use_sms).toBe(false);
    expect(next.use_email).toBe(true);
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
});
