export const CUSTOMER_PORTAL_ROOT = '/portal';
export const CUSTOMER_PORTAL_ENTRY = `${CUSTOMER_PORTAL_ROOT}/`;

export const isCustomerPortalPath = (pathname: string) =>
  pathname === CUSTOMER_PORTAL_ROOT || pathname.startsWith(CUSTOMER_PORTAL_ENTRY);
