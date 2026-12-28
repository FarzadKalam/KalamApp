type ReadRows = (path: string) => Promise<Record<string, any>[]>;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// A profile can belong to several organizations. Resolve roles and membership
// inside the workflow's organization before reading any contact information.
export async function readRecipientMembers(
  read: ReadRows, orgId: string, userIds: string[], roleIds: string[], includePhones = false,
) {
  const users = new Set(userIds.filter(id => uuid.test(id)));
  const roles = new Set(roleIds.filter(id => uuid.test(id)));
  if (!uuid.test(orgId) || (!users.size && !roles.size)) return [];
  const filters = [
    users.size && `user_id.in.(${[...users].join(',')})`,
    roles.size && `role_id.in.(${[...roles].join(',')})`,
  ].filter(Boolean);
  const memberships = await read(
    `user_organization_memberships?org_id=eq.${orgId}&is_active=eq.true&or=(${filters.join(',')})&select=org_id,user_id,role_id,is_active`,
  );
  const ids = new Set(memberships.filter(row => row.org_id === orgId && row.is_active === true
    && uuid.test(row.user_id) && (users.has(row.user_id) || roles.has(row.role_id))).map(row => row.user_id));
  if (!ids.size) return [];
  const select = includePhones ? 'id,is_active,mobile_1,mobile_2,mobile' : 'id,is_active';
  const profiles = await read(`profiles?id=in.(${[...ids].join(',')})&select=${select}`);
  return profiles.filter(profile => profile.is_active !== false && ids.has(profile.id));
}
