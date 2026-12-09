import { describe, expect, it } from 'vitest';
import { FieldType } from '../types';
import { getPrimaryStatusField, getStatusOptionIconKey, getStatusOptionSwatchColor } from './moduleStatusStrip';

describe('moduleStatusStrip', () => {
  it('uses the status field as primary by default and ignores other STATUS fields', () => {
    const fields = [
      { key: 'rank', type: FieldType.STATUS },
      { key: 'status', type: FieldType.SELECT },
      { key: 'status', type: FieldType.STATUS },
    ];
    expect(getPrimaryStatusField(fields, 'tasks')).toBe(fields[2]);
    expect(getPrimaryStatusField([{ key: 'rank', type: FieldType.STATUS }], 'tasks')).toBeNull();
    expect(getPrimaryStatusField(undefined, 'tasks')).toBeNull();
  });

  it('uses rank as the primary field for customers', () => {
    const fields = [
      { key: 'status', type: FieldType.STATUS },
      { key: 'rank', type: FieldType.STATUS },
    ];
    expect(getPrimaryStatusField(fields, 'customers')).toBe(fields[1]);
    expect(getPrimaryStatusField([{ key: 'status', type: FieldType.STATUS }], 'customers')).toBeNull();
  });

  it('maps named option colors to task-style hex swatches', () => {
    expect(getStatusOptionSwatchColor('x', { color: 'red' })).toBe('#ef4444');
    expect(getStatusOptionSwatchColor('x', { color: 'cyan' })).toBe('#06b6d4');
    expect(getStatusOptionSwatchColor('x', { color: '#123456' })).toBe('#123456');
    expect(getStatusOptionSwatchColor('x', {})).toBe('#9ca3af');
  });

  it('derives icons from explicit icon, club level ladder, or label', () => {
    expect(getStatusOptionIconKey('done', { label: 'تکمیل شده', icon: 'check' }, 'tasks')).toBe('check');
    expect(getStatusOptionIconKey('done', { label: 'تکمیل شده' }, 'tasks')).toBe('approve');
    expect(getStatusOptionIconKey('zzz', { label: 'نامشخص' }, 'tasks')).toBe('circle');
    expect(getStatusOptionIconKey('vip', { label: 'VIP' }, 'customers')).toBe('crown');
    expect(getStatusOptionIconKey('gold', { label: 'طلایی' }, 'customers')).toBe('trophy');
    expect(getStatusOptionIconKey('platinum_custom', { label: 'سفارشی' }, 'customers')).toBe('star');
  });
});
