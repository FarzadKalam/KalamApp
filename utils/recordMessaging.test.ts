import { describe, expect, it } from 'vitest';
import {
  AI_READY_TEXT_SCOPE,
  GENERAL_MESSAGE_READY_TEXT_SCOPE,
  getDefaultSelectedPhoneFieldKeys,
  getMessageReadyTextScopeModuleId,
  getModulePhoneFields,
  getPhoneFieldMobileRecipients,
  getReadyTextScopeModuleId,
  WORKFLOW_AUTOMATION_READY_TEXT_SCOPE,
} from './recordMessaging';

describe('ready text scopes', () => {
  it('keeps form ready texts strictly inside their own module', () => {
    expect(getReadyTextScopeModuleId('customers', 'field')).toBe('customers');
    expect(getReadyTextScopeModuleId('employees', 'field')).toBe('employees');
    expect(getReadyTextScopeModuleId('suppliers', 'field')).toBe('suppliers');
  });

  it('separates module message scopes, including contact SMS messages', () => {
    expect(getMessageReadyTextScopeModuleId('customers')).toBe('__message__:customers');
    expect(getMessageReadyTextScopeModuleId('employees')).toBe('__message__:employees');
    expect(getMessageReadyTextScopeModuleId('suppliers')).toBe('__message__:suppliers');
    expect(getMessageReadyTextScopeModuleId(null)).toBe(GENERAL_MESSAGE_READY_TEXT_SCOPE);
  });

  it('uses one independent scope for all AI prompts', () => {
    expect(getMessageReadyTextScopeModuleId(null, 'ai')).toBe(AI_READY_TEXT_SCOPE);
    expect(getMessageReadyTextScopeModuleId('customers', 'ai')).toBe(AI_READY_TEXT_SCOPE);
  });

  it('uses one independent scope for every workflow and automation action', () => {
    expect(getMessageReadyTextScopeModuleId('customers', 'workflow_automation'))
      .toBe(WORKFLOW_AUTOMATION_READY_TEXT_SCOPE);
    expect(getMessageReadyTextScopeModuleId('invoices', 'workflow_automation'))
      .toBe(WORKFLOW_AUTOMATION_READY_TEXT_SCOPE);
  });

  it('does not collide AI, workflow, general, and module message categories', () => {
    const scopes = new Set([
      getMessageReadyTextScopeModuleId(null, 'ai'),
      getMessageReadyTextScopeModuleId(null, 'workflow_automation'),
      getMessageReadyTextScopeModuleId(null),
      getMessageReadyTextScopeModuleId('customers'),
    ]);

    expect(scopes.size).toBe(4);
  });
});

describe('bulk SMS phone field selection helpers', () => {
  const employeeRecords = [
    {
      id: 'emp-1',
      mobile_1: '09121111111',
      mobile_2: '09122222222',
      phone: '02144444444',
      family_contact_phone: '09123333333',
      acquaintance_contact_phone: '09124444444',
    },
    {
      id: 'emp-2',
      mobile_1: '+989125555555',
      mobile_2: '09121111111',
      family_contact_phone: '09126666666',
    },
  ];

  it('lists employee phone fields with Persian labels', () => {
    const fields = getModulePhoneFields('employees');
    const keys = fields.map((f) => f.key);
    expect(keys).toContain('mobile_1');
    expect(keys).toContain('mobile_2');
    expect(keys).toContain('family_contact_phone');
    expect(keys).toContain('acquaintance_contact_phone');
    expect(fields.find((f) => f.key === 'mobile_1')?.label).toBe('موبایل');
    expect(fields.find((f) => f.key === 'family_contact_phone')?.label).toContain('خانواده');
  });

  it('defaults only to the primary mobile field and excludes secondary and family numbers', () => {
    const defaults = getDefaultSelectedPhoneFieldKeys('employees', employeeRecords);
    expect(defaults).toEqual(['mobile_1']);
    expect(getPhoneFieldMobileRecipients(employeeRecords, defaults)).toEqual([
      '09121111111',
      '09125555555',
    ]);
  });

  it('adds and deduplicates numbers only for toggled phone fields', () => {
    expect(
      getPhoneFieldMobileRecipients(employeeRecords, ['mobile_1', 'mobile_2'])
    ).toEqual(['09121111111', '09122222222', '09125555555']);

    expect(
      getPhoneFieldMobileRecipients(employeeRecords, ['family_contact_phone'])
    ).toEqual(['09123333333', '09126666666']);

    expect(getPhoneFieldMobileRecipients(employeeRecords, [])).toEqual([]);
  });
});
