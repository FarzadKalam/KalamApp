// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { readRecipientMembers } from '../supabase/functions/workflow-interval-runner/recipient-members';
import { normalizeWorkflowRecipientFieldValues, parseWorkflowRecipientFieldReference } from '../shared/workflowMessagingContract';

describe('workflow recipients in an organization', () => {
  const org = randomUUID(), user = randomUUID(), role = randomUUID(), other = randomUUID();
  const membership = { org_id: org, user_id: user, role_id: role, is_active: true };
  it('resolves the creator field to an active member and excludes foreign or disabled accounts', async () => {
    const field = parseWorkflowRecipientFieldReference('__workflow_note_recipient__user::created_by');
    const record: Record<string, string> = { created_by: user };
    const [token] = normalizeWorkflowRecipientFieldValues(record[field.fieldKey], field.strategy);
    expect(token).toBe('user_' + user);
    const read = vi.fn().mockResolvedValueOnce([
      membership, { ...membership, user_id: other, org_id: randomUUID() },
      { ...membership, user_id: other, is_active: false },
    ]).mockResolvedValueOnce([{ id: user }, { id: other }]);
    expect(await readRecipientMembers(read, org, [String(token).slice(5), other], [])).toEqual([{ id: user }]);
    expect(read.mock.calls[0][0]).toContain('org_id=eq.' + org + '&is_active=eq.true');
    expect(read.mock.calls[1][0]).not.toContain(other);
    expect(read.mock.calls[1][0]).not.toContain('mobile');
  });
  it('expands role members once and respects disabled profiles', async () => {
    const read = vi.fn().mockResolvedValueOnce([membership, membership, { ...membership, user_id: other }])
      .mockResolvedValueOnce([{ id: user }, { id: other, is_active: false }]);
    expect(await readRecipientMembers(read, org, [], [role], true)).toEqual([{ id: user }]);
    expect(read.mock.calls[0][0]).toContain('role_id.in.(' + role + ')');
    expect(read.mock.calls[1][0]).toContain('mobile_1');
  });
  it('refuses invalid scopes, unverified membership and lookup failures', async () => {
    const read = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
    expect(await readRecipientMembers(read, '', [user], [])).toEqual([]);
    expect(await readRecipientMembers(read, org, ['invalid'], [])).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(await readRecipientMembers(read, org, [user], [])).toEqual([]);
    await expect(readRecipientMembers(read, org, [user], [])).rejects.toThrow('offline');
  });
});
