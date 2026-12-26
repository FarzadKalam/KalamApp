import { describe, expect, it } from 'vitest';
import { canAccessConnectionSection, SETTINGS_PERMISSION_KEY } from './permissions';

describe('canAccessConnectionSection', () => {
  it('allows all connection sections by default for backward compatibility', () => {
    expect(canAccessConnectionSection(null, 'woocommerce', 'view')).toBe(true);
    expect(canAccessConnectionSection({}, 'sms', 'edit')).toBe(true);
    expect(
      canAccessConnectionSection(
        { [SETTINGS_PERMISSION_KEY]: { view: true, edit: true, fields: { connections: true } } },
        'woocommerce',
        'edit',
      ),
    ).toBe(true);
  });

  it('denies all sections when parent connections tab or settings view is disabled', () => {
    expect(
      canAccessConnectionSection(
        { [SETTINGS_PERMISSION_KEY]: { view: true, edit: true, fields: { connections: false } } },
        'woocommerce',
        'view',
      ),
    ).toBe(false);
    expect(
      canAccessConnectionSection(
        { [SETTINGS_PERMISSION_KEY]: { view: false, edit: true, fields: { connections: true } } },
        'sms',
        'view',
      ),
    ).toBe(false);
  });

  it('restricts individual sections independently without affecting others', () => {
    const perms = {
      [SETTINGS_PERMISSION_KEY]: {
        view: true,
        edit: true,
        fields: {
          connections: true,
          connection_woocommerce: false,
          connection_sms: true,
          connection_email: false,
        },
      },
    };
    expect(canAccessConnectionSection(perms, 'woocommerce', 'view')).toBe(false);
    expect(canAccessConnectionSection(perms, 'woocommerce', 'edit')).toBe(false);
    expect(canAccessConnectionSection(perms, 'email', 'view')).toBe(false);
    expect(canAccessConnectionSection(perms, 'sms', 'view')).toBe(true);
    expect(canAccessConnectionSection(perms, 'sms', 'edit')).toBe(true);
  });

  it('respects view-only settings permission on edit actions', () => {
    const perms = {
      [SETTINGS_PERMISSION_KEY]: {
        view: true,
        edit: false,
        fields: { connections: true, connection_woocommerce: true },
      },
    };
    expect(canAccessConnectionSection(perms, 'woocommerce', 'view')).toBe(true);
    expect(canAccessConnectionSection(perms, 'woocommerce', 'edit')).toBe(false);
  });
});
