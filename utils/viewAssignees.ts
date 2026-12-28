import { parseIdentityToken } from './identityDirectory';
import { CURRENT_USER_ASSIGNEE_VALUE } from './moduleBuiltInViews';

type DirectoryUser = { id: string; role_id?: string | null };

export function resolveViewAssignees(
  values: string[], users: DirectoryUser[], roles: { id: string }[], viewerId: string | null,
) {
  const assigneeIds = new Set<string>();
  const assigneeRoleIds = new Set<string>();
  const addRole = (role: string | null | undefined) => {
    if (!role) return;
    assigneeRoleIds.add(role);
    // Legacy modules store the assigned role in assignee_id.
    assigneeIds.add(role);
    for (const user of users) if (user.role_id === role && user.id) assigneeIds.add(user.id);
  };
  for (const value of values) {
    if (value === CURRENT_USER_ASSIGNEE_VALUE) {
      if (viewerId) assigneeIds.add(viewerId);
    } else if (value === '__current_role__') {
      if (viewerId) addRole(users.find(user => user.id === viewerId)?.role_id);
    } else {
      const { kind, id } = parseIdentityToken(value);
      if (kind === 'user' && id) assigneeIds.add(id);
      else if (kind === 'role') addRole(id);
      else if (!kind && users.some(user => user.id === value)) assigneeIds.add(value);
      else if (!kind && roles.some(role => role.id === value)) addRole(value);
    }
  }
  return { assigneeIds: [...assigneeIds], assigneeRoleIds: [...assigneeRoleIds] };
}
