const url = String(process.env.DEPLOY_SUPABASE_URL || '').replace(/\/+$/, '');
const token = String(process.env.DEPLOY_SUPABASE_ANON_KEY || '');
if (!url || !token) throw new Error('Missing condition runtime smoke-test configuration');

const headers = { apikey: token, authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const verifyChecklistHistory = process.env.VERIFY_TASK_CHECKLIST_HISTORY_RELEASE === 'true';
const workflowChecklistBuild = 'workflow-interval-runner-4.59.0';
if (verifyChecklistHistory || process.env.VERIFY_TASK_CHECKLISTS_RELEASE === 'true') {
  const checks = [
    ['rest/v1/task_checklist_presets?select=id&limit=1', null, [401, 403], data => data?.code === '42501'],
    ...(verifyChecklistHistory ? [
      ['functions/v1/workflow-interval-runner', {}, [401], data => data?.error === 'Unauthorized' && data?.build === workflowChecklistBuild],
      ['functions/v1/activity-performance', null, [405], data => data?.error === 'method_not_allowed'],
    ] : [
      ['functions/v1/ai-assistant', null, [405], data => data?.build === 'ai-assistant-4.58.0'],
      ['functions/v1/goal-progress', { items: [] }, [200], data => data?.items && !Object.keys(data.items).length],
      ['functions/v1/mcp-server/.well-known/oauth-protected-resource', null, [200], data => data?.scopes_supported?.includes('mcp:read')],
    ]),
  ];
  for (const [path, body, statuses, matches] of checks) {
    const response = await fetch(`${url}/${path}`, {
      method: body === null ? 'GET' : 'POST',
      headers,
      body: body === null ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => null);
    if (!statuses.includes(response.status) || !matches(data)) throw new Error(`${path}: unexpected HTTP ${response.status} or response shape`);
    console.log('Verified ' + path);
  }
  process.exit(0);
}

if (process.env.VERIFY_CONTENT_CALENDAR_PRESETS_RELEASE === 'true') {
  const response = await fetch(url + '/functions/v1/ai-assistant', { headers, signal: AbortSignal.timeout(15_000) });
  const data = await response.json().catch(() => null);
  if (response.status !== 405 || data?.build !== 'ai-assistant-4.16.0') {
    throw new Error('Content calendar assistant build check failed: HTTP ' + response.status);
  }
  for (const [path, params] of [
    ['content_calendar_presets?select=preset_key&limit=1', null],
    ['rpc/apply_ai_content_calendar_draft_change', {
      p_calendar_id: '00000000-0000-0000-0000-000000000001', p_existing: null, p_next: [],
    }],
  ]) {
    const result = await fetch(url + '/rest/v1/' + path, {
      method: params ? 'POST' : 'GET', headers,
      body: params ? JSON.stringify(params) : undefined, signal: AbortSignal.timeout(15_000),
    });
    const outcome = await result.json().catch(() => null);
    if (![401, 403].includes(result.status) || outcome?.code !== '42501') {
      throw new Error('Content calendar anonymous access check failed: ' + path + ' HTTP ' + result.status);
    }
    console.log('Verified protected access for ' + path);
  }
  console.log('Verified functions/v1/ai-assistant build ai-assistant-4.16.0');
  process.exit(0);
}

if (process.env.VERIFY_PROCESS_ASSIGNMENT_RELEASE === 'true') {
  const response = await fetch(url + '/functions/v1/ai-assistant', {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (response.status !== 405 || data?.build !== 'ai-assistant-4.14.2') {
    throw new Error('AI assistant release check failed: HTTP ' + response.status);
  }
  console.log('Verified functions/v1/ai-assistant build ai-assistant-4.14.2');
  process.exit(0);
}
const verifyAiProvider = process.env.VERIFY_AI_PROVIDER_RELEASE === 'true';
const verifyClubInvoices = process.env.VERIFY_CLUB_INVOICE_RELEASE === 'true';
const verifyAiMessaging = process.env.VERIFY_AI_MESSAGING_RELEASE === 'true' || verifyClubInvoices;
const verifyCustomerPortal = process.env.VERIFY_CUSTOMER_PORTAL_RELEASE === 'true';
const verifyReportLabels = process.env.VERIFY_REPORT_LABELS_RELEASE === 'true';
const workflowProviderBuild = 'workflow-interval-runner-2026-11-29-provider-routing';
const workflowClubBuild = 'workflow-interval-runner-2026-11-30-customer-club';
const workflowMessagingBuild = 'workflow-interval-runner-2026-11-30-channel-drafts';
const cases = [
  ['rest/v1/rpc/record_scope_condition_matches', {
    p_record: { entries: [{ amount: 10 }, { amount: 20, deleted: true }] },
    p_condition: { field: 'entries', operator: 'table_all', value: [{ field: 'amount', operator: 'eq', value: 10 }] },
  }, [401, 403], (data) => data?.code === '42501'],
  ['functions/v1/goal-progress', { items: [] }, 200, (data) => !!data?.items && !Object.keys(data.items).length],
  ['functions/v1/report-runtime', {}, 400, (data) => data?.error === 'invalid_report'],
  ['functions/v1/workflow-interval-runner', {}, 401, (data) =>
    data?.error === 'Unauthorized' && (verifyAiMessaging ? data?.build === workflowMessagingBuild : verifyCustomerPortal ? data?.build === workflowClubBuild : verifyAiProvider
      ? data?.build === workflowProviderBuild
      : [workflowChecklistBuild, workflowMessagingBuild, workflowClubBuild, workflowProviderBuild, 'workflow-interval-runner-2026-11-26-saas-and-table-conditions',
        'workflow-interval-runner-2026-11-22-table-conditions'].includes(data?.build))],
];

if (verifyCustomerPortal) {
  cases.push(
    ['rest/v1/customer_portal_sessions?select=expires_at', null, [401, 403], data => data?.code === '42501'],
    ['rest/v1/rpc/customer_portal_api', { p_slug: 'release-smoke-placeholder', p_session: '', p_action: 'home', p_data: {} }, [401, 403], data => data?.code === '42501'],
    ['functions/v1/customer-portal', { slug: 'release-smoke-placeholder', action: 'brand' }, 200, data => data?.error === 'unavailable'],
  );
}

if (process.env.VERIFY_PORTAL_BARCODE_RELEASE === 'true') {
  cases.push(
    ['rest/v1/customer_mobile_claims?select=customer_count', null, [401, 403], data => data?.code === '42501'],
    ['rest/v1/rpc/customer_portal_api', { p_slug: 'app.tazesystem.ir', p_session: '', p_action: 'brand', p_data: {} }, [401, 403], data => data?.code === '42501'],
    ['functions/v1/customer-portal', { action: 'brand' }, 400, data => data?.error === 'invalid_data'],
    ['functions/v1/customer-portal', { action: 'brand' }, 200, (data, response) => data?.error === 'unavailable' && /no-store/.test(response.headers.get('cache-control') || ''), { Origin: 'https://app.tazesystem.ir' }],
  );
}

if (verifyClubInvoices) {
  const absentId = '00000000-0000-0000-0000-000000000001';
  cases.push(
    ['rest/v1/rpc/invoice_club_checkout', { p_customer: absentId }, [401, 403], data => data?.code === '42501'],
    ['rest/v1/rpc/invoice_taxpayer_financials', { p_invoice: absentId }, [401, 403], data => data?.code === '42501'],
    ['rest/v1/rpc/get_public_invoice_club_discount', { p_system_code: 'INVALID!' }, 200, data => data === null],
    ['functions/v1/taxpayer_system', null, 405, data => data?.build === 'taxpayer-system-2026-11-30-combined-invoice-discounts'],
  );
}

if (verifyReportLabels) {
  cases.push(
    ['rest/v1/rpc/get_report_user_identities', { p_user_ids: ['00000000-0000-0000-0000-000000000001'] }, [401, 403], data => data?.code === '42501'],
    ['functions/v1/goal-progress', { items: [] }, 200, (data, response) =>
      !!data?.items && response.headers.get('x-kalam-function-build') === 'goal-progress-2026-11-30-report-labels'],
    ['functions/v1/report-runtime', {}, 400, (data, response) =>
      data?.error === 'invalid_report' && response.headers.get('x-kalam-function-build') === 'report-runtime-2026-11-30-persian-labels'],
  );
}

if (verifyAiProvider) {
  cases.push(
    ['rest/v1/saas_ai_provider_routing?select=provider', null, [401, 403], data => data?.code === '42501'],
    ['rest/v1/org_ai_provider_preferences?select=provider', null, [401, 403], data => data?.code === '42501'],
    ['functions/v1/ai-assistant', null, 405, data => data?.build === 'ai-assistant-2026-11-29-provider-routing'],
    ['functions/v1/bot-webhook?channel=telegram', {}, 401, data => data?.build === 'bot-webhook-2026-11-29-provider-routing'],
  );
}

if (verifyAiMessaging) {
  cases.push(
    ['functions/v1/ai-assistant', null, 405, data => data?.build === 'ai-assistant-2026-11-30-channel-drafts'],
    ['functions/v1/bot-webhook?channel=telegram', {}, 401, data => data?.build === 'bot-webhook-2026-11-30-customer-response'],
  );
}

if (process.env.VERIFY_AI_CALENDAR_RELEASE === 'true') {
  const dummy = '00000000-0000-0000-0000-000000000001';
  cases.push(
    ['rest/v1/rpc/activate_saas_ai_provider_key', { p_provider: 'avalai', p_key_id: dummy }, [401, 403], (data) => data?.code === '42501'],
    ['rest/v1/rpc/append_ai_content_calendar_draft', { p_calendar_id: dummy, p_draft: { id: dummy } }, [401, 403], (data) => data?.code === '42501'],
    ['rest/v1/rpc/create_ai_content_calendar_template', { p_template_id: dummy, p_name: '', p_description: '', p_stages: [] }, [401, 403], (data) => data?.code === '42501'],
  );
}

const mcpResponse = await fetch(`${url}/functions/v1/mcp-server/.well-known/oauth-protected-resource`, {
  signal: AbortSignal.timeout(15_000),
});
const mcpMetadata = await mcpResponse.json().catch(() => null);
if (
  mcpResponse.status !== 200 ||
  !String(mcpMetadata?.resource || '').startsWith('https://') ||
  !Array.isArray(mcpMetadata?.scopes_supported) ||
  !mcpMetadata.scopes_supported.includes('mcp:read')
) {
  throw new Error(`functions/v1/mcp-server metadata failed: HTTP ${mcpResponse.status} ${JSON.stringify(mcpMetadata)}`);
}
console.log('Verified functions/v1/mcp-server/.well-known/oauth-protected-resource');

for (const [path, params, status, accepts, requestHeaders] of cases) {
  const response = await fetch(`${url}/${path}`, {
    method: params === null ? 'GET' : 'POST',
    headers: { ...headers, ...requestHeaders },
    body: params === null ? undefined : JSON.stringify(params),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (![status].flat().includes(response.status) || !accepts(data, response)) throw new Error(`${path}: unexpected HTTP ${response.status} or response shape`);
  console.log(`Verified ${path}`);
}
