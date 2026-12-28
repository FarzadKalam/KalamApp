// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { resolveViewAssignees } from './viewAssignees';

const users = [{ id: 'a', role_id: 'team' }, { id: 'b', role_id: 'team' }, { id: 'c' }];
const resolve = (values: string[], viewer: string | null = 'a') =>
  resolveViewAssignees(values, users, [{ id: 'team' }], viewer);

describe('saved view assignees', () => {
  it('matches new tokens, old tokens and raw directory IDs without broadening the filter', () => {
    expect(resolve(['user:a', 'user_a', 'a']).assigneeIds).toEqual(['a']);
    expect(resolve(['role:team'])).toEqual(resolve(['role_team']));
    expect(resolve(['role:team']).assigneeIds).not.toContain('c');
  });
  it('uses the viewer at evaluation time', () => {
    expect(resolve(['__current_user__'], 'c').assigneeIds).toEqual(['c']);
    expect(resolve(['__current_user__'], null).assigneeIds).toEqual([]);
    expect(resolve(['__current_role__'])).toEqual(resolve(['role:team']));
  });
});
