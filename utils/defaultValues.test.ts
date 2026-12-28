// @vitest-environment node
import { expect, it } from 'vitest';
import { FieldType } from '../types';
import { getImplicitCreateDefaultValue } from './defaultValues';

it('respects saved default choices, including false, zero, multiple values and status overrides', () => {
  const status = { type: FieldType.STATUS, options: [{ value: 'draft' }], defaultValue: 'ready' };
  expect(getImplicitCreateDefaultValue({ ...status, defaultValueMode: 'custom' })).toBe('ready');
  expect(getImplicitCreateDefaultValue({ ...status, defaultValueMode: 'none' })).toBeUndefined();
  expect(getImplicitCreateDefaultValue({ ...status, defaultValueMode: 'system' })).toBe('draft');
  for (const value of [false, 0, ['a', 'b']]) {
    expect(getImplicitCreateDefaultValue({ defaultValueMode: 'custom', defaultValue: value })).toEqual(value);
  }
  expect(getImplicitCreateDefaultValue({ type: FieldType.DATE, defaultValueMode: 'none' })).toBeUndefined();
});
