// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createMcpActorRequest } from './mcp-actor-request';
import {
  buildAuthorizationServerMetadata,
  buildProtectedResourceMetadata,
  computePkceS256Challenge,
  detectMcpClientKind,
  isAllowedMcpRedirectUri,
  normalizeScopes,
  verifyPkceS256,
} from './mcp-oauth';
import {
  executeMcpTool,
  getMcpToolsDefinition,
  handleMcpJsonRpcMessage,
  type McpAuthContext,
  type McpStorageAdapter,
} from './mcp-runtime';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-000000000002';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000009';
const ROLE_ID = '00000000-0000-4000-8000-000000000003';
const SUB_USER_ID = '00000000-0000-4000-8000-000000000004';
const RECORD_ID = '00000000-0000-4000-8000-000000000010';
const OTHER_RECORD_ID = '00000000-0000-4000-8000-000000000011';

const makeAuth = (overrides: Partial<McpAuthContext> = {}): McpAuthContext => ({
  orgId: ORG_ID,
  orgName: 'شرکت نمونه تازه‌سیستم',
  userId: USER_ID,
  userName: 'سارا محمدی',
  userEmail: 'sara@example.com',
  roleId: ROLE_ID,
  roleName: 'کارشناس فروش',
  softwareRole: 'member',
  isOwner: false,
  permissions: {
    customers: {
      view: true,
      create: true,
      edit: true,
      delete: false,
      record_scope: 'all',
      fields: { mobile_2: false },
      field_actions: {
        email: { view: false },
        credit_limit: { view: true, create: false, edit: false, delete: false },
        first_name: { view: true, create: true, edit: true, delete: false },
      },
    },
    invoices: {
      view: false,
    },
  },
  allowedRoleIds: [ROLE_ID],
  allowedUserIds: [USER_ID, SUB_USER_ID],
  planContext: {
    available: true,
    isReadonly: false,
    features: {
      mcp_access: true,
      api_access: true,
    },
    enabledModules: {
      customers: true,
      products: true,
      invoices: true,
      tasks: false,
    },
    moduleOverrides: {},
  },
  scopes: ['mcp:read', 'mcp:write'],
  isReadonlyOrg: false,
  moduleSettings: {},
  ...overrides,
});

const makeStorage = (overrides: Partial<McpStorageAdapter> = {}): McpStorageAdapter => ({
  select: vi.fn(async () => []),
  count: vi.fn(async () => 0),
  insert: vi.fn(async (_table, rows) => rows.map((row, idx) => ({ id: RECORD_ID, system_code: `C-${idx + 1}`, ...row }))),
  patch: vi.fn(async (_table, _params, payload) => [{ id: RECORD_ID, org_id: ORG_ID, ...payload }]),
  remove: vi.fn(async () => [{ id: RECORD_ID }]),
  upsert: vi.fn(async (_table, rows) => rows),
  ...overrides,
});

describe('mcp-oauth helpers', () => {
  it('validates official ChatGPT/Codex, Gemini, Claude, and localhost CLI redirect URIs while rejecting unsafe URIs', () => {
    expect(isAllowedMcpRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect')).toBe(true);
    expect(isAllowedMcpRedirectUri('https://platform.openai.com/apps-manage/oauth')).toBe(true);
    expect(isAllowedMcpRedirectUri('https://oauth-redirect.googleusercontent.com/r/project-1')).toBe(true);
    expect(isAllowedMcpRedirectUri('https://vertexaisearch.cloud.google.com/oauth-callback')).toBe(true);
    expect(isAllowedMcpRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isAllowedMcpRedirectUri('http://127.0.0.1:43210/callback')).toBe(true);
    expect(isAllowedMcpRedirectUri('http://localhost:8085/oauth/cb')).toBe(true);

    expect(isAllowedMcpRedirectUri('https://evil.example.com/callback')).toBe(false);
    expect(isAllowedMcpRedirectUri('http://chatgpt.com/callback')).toBe(false);
    expect(isAllowedMcpRedirectUri('http://192.168.1.50:8080/callback')).toBe(false);
    expect(isAllowedMcpRedirectUri('https://user:pass@claude.ai/cb')).toBe(false);
    expect(isAllowedMcpRedirectUri('https://claude.ai/cb#fragment')).toBe(false);
  });

  it('verifies PKCE S256 challenges and detects client priorities', async () => {
    const verifier = 'a_valid_pkce_code_verifier_string_with_over_43_chars_12345';
    const challenge = await computePkceS256Challenge(verifier);
    expect(await verifyPkceS256(verifier, challenge)).toBe(true);
    expect(await verifyPkceS256('wrong_verifier_of_sufficient_length_123456789012345', challenge)).toBe(false);
    expect(await verifyPkceS256('short', challenge)).toBe(false);

    expect(detectMcpClientKind('OpenAI Codex CLI')).toBe('codex');
    expect(detectMcpClientKind('Custom', ['https://chatgpt.com/callback'])).toBe('chatgpt');
    expect(detectMcpClientKind('Google Gemini', ['https://oauth-redirect.googleusercontent.com/r/1'])).toBe('gemini');
    expect(detectMcpClientKind('Claude', ['https://claude.ai/api/mcp/auth_callback'])).toBe('claude');
    expect(detectMcpClientKind('My Tool')).toBe('custom');
    expect(normalizeScopes('unknown mcp:read')).toEqual(['mcp:read']);
  });

  it('builds RFC 9728 and RFC 8414 discovery payloads', () => {
    const base = 'https://api.tazesystem.ir/functions/v1/mcp-server';
    expect(buildProtectedResourceMetadata(base)).toMatchObject({
      resource: base,
      authorization_servers: [base],
      scopes_supported: ['mcp:read', 'mcp:write'],
    });
    expect(buildAuthorizationServerMetadata(base)).toMatchObject({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    });
  });
});

describe('mcp-runtime authorization and protocol', () => {
  it('denies execution when mcp_access plan feature is disabled', async () => {
    const auth = makeAuth({
      planContext: { available: true, features: { mcp_access: false }, enabledModules: { customers: true } },
    });
    await expect(executeMcpTool(auth, makeStorage(), 'list_modules', {})).rejects.toThrow('mcp_access'.length ? 'فعال نیست' : '');
  });

  it('exposes read-only tools when org is readonly or token lacks mcp:write', () => {
    const readOnlyTokenTools = getMcpToolsDefinition(makeAuth({ scopes: ['mcp:read'] })).map((t) => t.name);
    expect(readOnlyTokenTools).toContain('query_records');
    expect(readOnlyTokenTools).not.toContain('create_record');

    const readonlyOrgTools = getMcpToolsDefinition(makeAuth({ isReadonlyOrg: true })).map((t) => t.name);
    expect(readonlyOrgTools).not.toContain('update_record');
  });

  it('intersects plan modules with user permissions and strips blocked system modules', async () => {
    const auth = makeAuth();
    const listed = await executeMcpTool(auth, makeStorage(), 'list_modules', {});
    const moduleIds = listed.modules.map((m: any) => m.moduleId);
    expect(moduleIds).toContain('customers');
    // Denied by role permission
    expect(moduleIds).not.toContain('invoices');
    // Enabled in plan, omitted from non-owner role permissions -> denied
    expect(moduleIds).not.toContain('products');
    // Blocked system modules never exposed
    expect(moduleIds).not.toContain('profiles');
    expect(moduleIds).not.toContain('org_api_tokens');
  });

  it('grants fallback module access to org owners unless explicitly denied', async () => {
    const ownerAuth = makeAuth({
      isOwner: true,
      permissions: { invoices: { view: false } },
    });
    const listed = await executeMcpTool(ownerAuth, makeStorage(), 'list_modules', {});
    const moduleIds = listed.modules.map((m: any) => m.moduleId);
    expect(moduleIds).toContain('customers');
    expect(moduleIds).toContain('products');
    expect(moduleIds).not.toContain('invoices');
  });

  it('strips sensitive and role-hidden fields on get_record and enforces record_scope', async () => {
    const auth = makeAuth({
      permissions: {
        customers: {
          view: true,
          record_scope: 'own',
          fields: { mobile_2: false },
          field_actions: { email: { view: false } },
        },
      },
    });
    const storage = makeStorage({
      select: vi.fn(async (_table, params) => {
        if (params.id === `eq.${RECORD_ID}`) {
          return [{
            id: RECORD_ID,
            org_id: ORG_ID,
            assignee_type: 'user',
            assignee_id: USER_ID,
            first_name: 'علی',
            last_name: 'رضایی',
            mobile_1: '09120000000',
            mobile_2: '09129999999',
            email: 'hidden@example.com',
            webhook_secret: 'should_never_leak',
          }];
        }
        return [{
          id: OTHER_RECORD_ID,
          org_id: ORG_ID,
          assignee_type: 'user',
          assignee_id: OTHER_USER_ID,
          first_name: 'دیگر',
        }];
      }),
    });

    const res = await executeMcpTool(auth, storage, 'get_record', { moduleId: 'customers', id: RECORD_ID });
    expect(res.record.first_name).toBe('علی');
    expect(res.record.mobile_2).toBeUndefined();
    expect(res.record.email).toBeUndefined();
    expect(res.record.webhook_secret).toBeUndefined();

    await expect(
      executeMcpTool(auth, storage, 'get_record', { moduleId: 'customers', id: OTHER_RECORD_ID }),
    ).rejects.toThrow('محدودهٔ دسترسی');
  });

  it('enforces field create/edit/delete permissions and explicit delete permission on mutations', async () => {
    const auth = makeAuth();
    const storage = makeStorage({
      select: vi.fn(async (table) => {
        if (table === 'dynamic_options') return [];
        return [{
          id: RECORD_ID,
          org_id: ORG_ID,
          assignee_type: 'user',
          assignee_id: USER_ID,
          first_name: 'الهام',
          last_name: 'کاظمی',
        }];
      }),
    });

    // Denied credit_limit create
    await expect(
      executeMcpTool(auth, storage, 'create_record', {
        moduleId: 'customers',
        fields: { first_name: 'مریم', last_name: 'سلیمی', credit_limit: 5000000 },
      }),
    ).rejects.toThrow('credit_limit');

    // Denied protected org_id write
    await expect(
      executeMcpTool(auth, storage, 'create_record', {
        moduleId: 'customers',
        fields: { first_name: 'مریم', org_id: OTHER_USER_ID },
      }),
    ).rejects.toThrow('org_id');

    // Clearing first_name when field_actions.first_name.delete === false is blocked
    await expect(
      executeMcpTool(auth, storage, 'update_record', {
        moduleId: 'customers',
        id: RECORD_ID,
        fields: { first_name: '' },
      }),
    ).rejects.toThrow('first_name');

    // Valid edit succeeds
    const updated = await executeMcpTool(auth, storage, 'update_record', {
      moduleId: 'customers',
      id: RECORD_ID,
      fields: { first_name: 'نگار' },
    });
    expect(updated.updated).toBe(true);
    expect(updated.record.first_name).toBe('نگار');

    // Delete blocked when role.delete !== true
    await expect(
      executeMcpTool(auth, storage, 'delete_record', { moduleId: 'customers', id: RECORD_ID }),
    ).rejects.toThrow('حذف');
  });

  it('handles JSON-RPC initialize, notifications, tools/list, and tools/call', async () => {
    const auth = makeAuth();
    const storage = makeStorage();

    const init = await handleMcpJsonRpcMessage(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      auth,
      storage,
    );
    expect(init?.result?.protocolVersion).toBe('2025-11-25');
    expect(init?.result?.serverInfo?.name).toBe('tazesystem-mcp');

    const notif = await handleMcpJsonRpcMessage(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      auth,
      storage,
    );
    expect(notif).toBeNull();

    const toolsRes = await handleMcpJsonRpcMessage(
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      auth,
      storage,
    );
    expect(Array.isArray(toolsRes?.result?.tools)).toBe(true);

    const ctxRes = await handleMcpJsonRpcMessage(
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_my_context', arguments: {} } },
      auth,
      storage,
    );
    expect(ctxRes?.result?.isError).toBe(false);
    expect(ctxRes?.result?.structuredContent?.organization?.name).toBe('شرکت نمونه تازه‌سیستم');
  });
});

describe('MCP workspace data access', () => {
  it('scopes saved reports, filters the viewer list and omits the raw configuration', async () => {
    const base = makeAuth();
    const auth = makeAuth({
      permissions: { __reports: { view: true, fields: { all_reports: false } } },
      planContext: { ...base.planContext, features: { ...base.planContext.features, advanced_reports: true } },
    });
    const select = vi.fn(async () => [
      { id: RECORD_ID, name: 'مجاز', config: { viewer_role_ids: [ROLE_ID] } },
      { id: OTHER_RECORD_ID, name: 'خصوصی', config: { viewer_user_ids: [OTHER_USER_ID] } },
    ]);
    const result = await executeMcpTool(auth, makeStorage({ select }), 'list_reports');
    expect(select).toHaveBeenCalledWith('report_definitions', expect.objectContaining({ org_id: `eq.${ORG_ID}` }));
    expect(result.reports.map((row: any) => row.id)).toEqual([RECORD_ID]);
    expect(result.reports[0]).not.toHaveProperty('config');
  });

  it('denies process stages before querying them if the parent is inaccessible', async () => {
    const base = makeAuth();
    const auth = makeAuth({
      permissions: { process_templates: { view: true, record_scope: 'own' } },
      planContext: { ...base.planContext, enabledModules: { process_templates: true } },
    });
    const select = vi.fn(async () => [{ id: RECORD_ID, org_id: ORG_ID, assignee_id: OTHER_USER_ID }]);
    await expect(executeMcpTool(auth, makeStorage({ select }), 'list_process_stages',
      { parentId: RECORD_ID, kind: 'template' })).rejects.toThrow();
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('does not sign a file shortcut if its original record is outside the role scope', async () => {
    const select = vi.fn(async (table: string, params: Record<string, string | number>) => {
      if (table === 'customers') return params.id === `eq.${RECORD_ID}` ? [{ id: RECORD_ID, org_id: ORG_ID }] : [];
      if (table === 'file_entries') return [{ id: RECORD_ID, asset_id: RECORD_ID }];
      if (table === 'file_assets') return [{
        id: RECORD_ID, origin_module_id: 'customers', origin_record_id: OTHER_RECORD_ID, visibility: 'org',
        storage_bucket: 'images', storage_path: `record_files/customers/${OTHER_RECORD_ID}/sample.pdf`,
      }];
      return [];
    });
    const signRecordFile = vi.fn();
    const result = await executeMcpTool(makeAuth(), makeStorage({ select, signRecordFile }), 'list_record_files',
      { moduleId: 'customers', recordId: RECORD_ID });
    expect(result.files).toEqual([]);
    expect(signRecordFile).not.toHaveBeenCalled();
  });

  it('omits and rejects workspace reads for a write-only connection', async () => {
    const auth = makeAuth({ scopes: ['mcp:write'] });
    expect(getMcpToolsDefinition(auth).map(tool => tool.name)).not.toContain('list_record_files');
    await expect(executeMcpTool(auth, makeStorage(), 'list_record_files', { recordId: RECORD_ID })).rejects.toThrow();
  });
});

describe('delegated MCP tools', () => {
  it('runs a saved report as the current user and returns bounded groups', async () => {
    const base = makeAuth();
    const auth = makeAuth({
      permissions: { ...base.permissions, __reports: { view: true } },
      planContext: { ...base.planContext, features: { ...base.planContext.features, advanced_reports: true } },
    });
    const actorRequest = vi.fn(async (_actor, route) => route === 'rest'
      ? [{ id: RECORD_ID, module_id: 'customers' }]
      : { report: { id: RECORD_ID }, groups: Array.from({ length: 60 }, (_, i) => ({ i })) });
    const result = await executeMcpTool(auth, makeStorage({ actorRequest }), 'run_saved_report', { reportId: RECORD_ID });
    expect(actorRequest).toHaveBeenLastCalledWith(auth, 'function', 'report-runtime', {}, { reportId: RECORD_ID });
    expect(result.groups).toHaveLength(50);
    expect(result.groupsTruncated).toBe(true);
  });

  it('never reads message rows when the actor cannot read the parent conversation', async () => {
    const base = makeAuth();
    const auth = makeAuth({
      planContext: { ...base.planContext, features: { ...base.planContext.features, instagram_inbox: true } },
    });
    const actorRequest = vi.fn(async () => []);
    await expect(executeMcpTool(auth, makeStorage({ actorRequest }), 'list_conversation_messages',
      { channel: 'instagram', conversationId: RECORD_ID })).rejects.toThrow();
    expect(actorRequest).toHaveBeenCalledOnce();
    expect(actorRequest.mock.calls[0]).toEqual(expect.arrayContaining(['instagram_conversations']));
  });

  it('keeps a new Instagram reply rule inactive and attributed to the current user', async () => {
    const base = makeAuth();
    const auth = makeAuth({
      permissions: { ...base.permissions, __workflows: { view: true, edit: true }, instagram_interaction_events: { view: true } },
      planContext: { ...base.planContext, features: { ...base.planContext.features, instagram_inbox: true },
        enabledModules: { ...base.planContext.enabledModules, instagram_interaction_events: true } },
    });
    const actorRequest = vi.fn(async () => [{ id: RECORD_ID, is_active: false }]);
    await executeMcpTool(auth, makeStorage({ actorRequest }), 'create_instagram_direct_rule_draft', {
      name: 'پاسخ استوری', storyUrl: 'https://www.instagram.com/stories/example/12345/', message: 'سلام',
    });
    expect(actorRequest).toHaveBeenCalledWith(auth, 'rest', 'workflows', expect.any(Object),
      expect.objectContaining({ is_active: false, org_id: ORG_ID, created_by: USER_ID }), 'POST');
  });
});

describe('MCP actor request boundary', () => {
  it('uses a short-lived authenticated token and fixes the organization independently of tool input', async () => {
    const fetchMock = vi.fn(async () => new Response('[]', { status: 200 }));
    const request = createMcpActorRequest('https://example.test', 'anon-key', 'fixture-signing-key', fetchMock as typeof fetch);
    await request(makeAuth(), 'rest', 'instagram_messages', { org_id: 'eq.other', limit: 1 });
    const [url, init] = (fetchMock.mock.calls as unknown as [URL, RequestInit][])[0];
    const headers = new Headers(init.headers);
    const claims = JSON.parse(Buffer.from(headers.get('Authorization')!.split('.')[1], 'base64url').toString());
    expect(claims).toMatchObject({ sub: USER_ID, role: 'authenticated', aud: 'authenticated' });
    expect(claims.exp - claims.iat).toBe(60);
    expect(url.searchParams.get('org_id')).toBe(`eq.${ORG_ID}`);
    expect(headers.get('x-client-info')).toContain(ORG_ID);
    expect(init.redirect).toBe('error');
    await expect(request(makeAuth(), 'rest', 'integration_settings', {})).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('rejects a stale workflow toggle before attempting a patch', async () => {
    const base = makeAuth();
    const auth = makeAuth({ permissions: { ...base.permissions, __workflows: { view: true, edit: true } } });
    const actorRequest = vi.fn(async () => [{ id: RECORD_ID, module_id: 'customers',
      is_active: false, updated_at: '2026-12-30T12:00:00Z' }]);
    await expect(executeMcpTool(auth, makeStorage({ actorRequest }), 'set_workflow_active', {
      workflowId: RECORD_ID, active: true, expectedUpdatedAt: '2026-12-30T11:00:00Z',
    })).rejects.toThrow();
    expect(actorRequest).toHaveBeenCalledOnce();
  });
});

describe('MCP attachments and stage tools', () => {
  it('sends a record attachment only after resolving its authorized file reference', async () => {
    const base = makeAuth();
    const auth = makeAuth({ planContext: {
      ...base.planContext, features: { ...base.planContext.features, instagram_inbox: true },
    } });
    const select = vi.fn(async (table: string) => {
      if (table === 'customers') return [{ id: RECORD_ID, org_id: ORG_ID }];
      if (table === 'file_entries') return [{ id: OTHER_RECORD_ID, asset_id: OTHER_RECORD_ID }];
      if (table === 'file_assets') return [{ id: OTHER_RECORD_ID, origin_module_id: 'customers', origin_record_id: RECORD_ID,
        storage_bucket: 'tenant-private', storage_path: 'file', display_name: 'photo.png', mime_type: 'image/png', visibility: 'org' }];
      return [];
    });
    const actorRequest = vi.fn(async (_actor, route) => route === 'rest' ? [{ id: RECORD_ID }] : { success: true });
    const url = 'https://storage.example/storage/v1/object/sign/tenant-private/photo.png';
    const signRecordFile = vi.fn(async () => url);
    await executeMcpTool(auth, makeStorage({ select, actorRequest, signRecordFile, allowMessageMediaUrl: value => value === url }),
      'send_record_file', { channel: 'instagram', conversationId: RECORD_ID, moduleId: 'customers', recordId: RECORD_ID, fileId: OTHER_RECORD_ID });
    expect(actorRequest).toHaveBeenLastCalledWith(auth, 'function', 'instagram-boxapi', {}, expect.objectContaining({
      attachments: [expect.objectContaining({ url, mimeType: 'image/png' })],
    }));
  });

  it('rejects an attachment URL outside approved storage before calling the destination provider', async () => {
    const base = makeAuth();
    const auth = makeAuth({ planContext: {
      ...base.planContext, features: { ...base.planContext.features, instagram_inbox: true },
    } });
    const actorRequest = vi.fn(async (_actor, _route, table) => table === 'instagram_conversations'
      ? [{ id: RECORD_ID }] : [{ id: OTHER_RECORD_ID, message_type: 'image', attachment_url: 'https://outside.example/image.png' }]);
    await expect(executeMcpTool(auth, makeStorage({ actorRequest, allowMessageMediaUrl: () => false }), 'forward_conversation_attachment', {
      sourceChannel: 'instagram', sourceConversationId: RECORD_ID, messageId: OTHER_RECORD_ID,
      destinationChannel: 'instagram', destinationConversationId: RECORD_ID,
    })).rejects.toThrow();
    expect(actorRequest.mock.calls.some((call) => call[1] === 'function')).toBe(false);
  });

  it('rejects an upload with a forged PDF content type before writing any bytes', async () => {
    const uploadRecordFile = vi.fn();
    await expect(executeMcpTool(makeAuth(), makeStorage({
      select: vi.fn(async () => [{ id: RECORD_ID, org_id: ORG_ID }]), uploadRecordFile,
    }), 'upload_record_file', { moduleId: 'customers', recordId: RECORD_ID, name: 'fake.pdf',
      mimeType: 'application/pdf', base64: Buffer.from('not pdf').toString('base64') })).rejects.toThrow();
    expect(uploadRecordFile).not.toHaveBeenCalled();
  });
});

describe('MCP guided changes',()=>{
  const base=makeAuth();
  const auth=makeAuth({permissions:{...base.permissions,process_templates:{view:true,edit:true},process_runs:{view:true,edit:true},
    tasks:{view:true,edit:true},__workflows:{view:true,edit:true},__settings_tabs:{view:true,edit:true}},
    planContext:{...base.planContext,features:{...base.planContext.features,multi_lane_processes:true,instagram_inbox:true},
      enabledModules:{...base.planContext.enabledModules,process_templates:true,process_runs:true,tasks:true}}});
  it('rejects stale or cyclic graph changes and preserves existing identities',async()=>{
    const saveTemplateGraph=vi.fn(async()=>({saved:true}));
    const store=makeStorage({saveTemplateGraph,select:async table=>table==='process_templates'
      ? [{id:RECORD_ID,org_id:ORG_ID,module_id:'customers',updated_at:'v1'}]
      : [{id:OTHER_RECORD_ID,stage_name:'شروع',process_node_key:'a',process_lane_key:'lane_1',updated_at:'s1'}]});
    const data=await executeMcpTool(auth,store,'get_process_graph',{templateId:RECORD_ID});
    await expect(executeMcpTool(auth,store,'save_process_graph',{...data,version:'old'})).rejects.toThrow();
    await expect(executeMcpTool(auth,store,'save_process_graph',{...data,triggers:[{key:'loop',name:'دور',sourceNodeKey:'a',
      targetLaneKeys:['lane_1'],manualEnabled:true}]})).rejects.toThrow();
    expect(saveTemplateGraph).not.toHaveBeenCalled();
    data.stages.push({nodeKey:'b',laneKey:'lane_1',name:'پایان'});
    await executeMcpTool(auth,store,'save_process_graph',data);
    expect(saveTemplateGraph).toHaveBeenCalledWith(expect.objectContaining({p_actor:USER_ID,p_org:ORG_ID,p_stages:data.stages}));
  });
  it('passes custom stage status to the authenticated atomic task operation only after validation',async()=>{
    const actorRequest=vi.fn(async()=>({status:'proof'}));
    const store=makeStorage({actorRequest,select:async table=>({
      process_runs:[{id:RECORD_ID,org_id:ORG_ID,status:'active',module_id:'customers',record_id:RECORD_ID}],
      customers:[{id:RECORD_ID,org_id:ORG_ID}],process_run_stages:[{id:OTHER_RECORD_ID,task_id:USER_ID}],
      tasks:[{id:USER_ID,org_id:ORG_ID,process_run_id:RECORD_ID,process_run_stage_id:OTHER_RECORD_ID,status:'todo',updated_at:'v1',
        recurrence_info:{process_task_status_options:[{value:'proof'}],process_task_custom_fields:[{key:'proof_text',type:'text'}]}}],
    }[table]||[])});
    const input={runId:RECORD_ID,stageId:OTHER_RECORD_ID};
    const options=await executeMcpTool(auth,store,'get_process_stage_options',input);
    expect(options.statuses[0].value).toBe('proof');
    const valid={...input,status:'proof',expectedUpdatedAt:options.updatedAt,customValues:{proof_text:'تأیید'}};
    await expect(executeMcpTool(auth,store,'set_process_stage_status',{...valid,customValues:{unlisted:true}})).rejects.toThrow();
    await executeMcpTool(auth,store,'set_process_stage_status',valid);
    expect(actorRequest).toHaveBeenCalledOnce();
    expect(actorRequest).toHaveBeenCalledWith(auth,'rpc','apply_ai_process_task_change',{},expect.objectContaining({p_custom_values:valid.customValues}));
  });
  it('only applies the confirmed matching workflow and rejects a changed record',async()=>{
    const row={id:RECORD_ID,org_id:ORG_ID,first_name:'سارا',updated_at:'v1'};
    const store=makeStorage({select:async table=>table==='customers'?[row]:[],actorRequest:async()=>[{
      id:OTHER_RECORD_ID,updated_at:'w1',module_id:'customers',is_active:true,scope_type:'standard',trigger_type:'on_upsert',
      conditions_all:[{field:'first_name',operator:'eq',value:'سارا'}],conditions_any:[],
      actions:[{type:'update_record',config:{target_scope:'current_record',field:'last_name',value:'حسینی'}}],
    }]});
    const params={workflowId:OTHER_RECORD_ID,recordId:RECORD_ID};
    const preview=await executeMcpTool(auth,store,'preview_record_workflow',params);
    expect(preview.matches).toBe(true);
    expect(store.patch).not.toHaveBeenCalled();
    const confirmed={...params,confirmation:preview.confirmation};
    await executeMcpTool(auth,store,'run_record_workflow',confirmed);
    row.updated_at='v2';
    await expect(executeMcpTool(auth,store,'run_record_workflow',confirmed)).rejects.toThrow();
    expect(store.patch).toHaveBeenCalledOnce();
  });
  it('redacts provider secrets and prevents stale Instagram settings writes',async()=>{
    const actorRequest=vi.fn(async()=>[{id:RECORD_ID,updated_at:'v2',is_active:true,settings:{token:'private',default_buttons:[]}}]);
    const store=makeStorage({actorRequest});
    const result=await executeMcpTool(auth,store,'list_instagram_direct_settings');
    expect(JSON.stringify(result)).not.toContain('private');
    await expect(executeMcpTool(auth,store,'save_instagram_direct_settings',{accountId:RECORD_ID,expectedUpdatedAt:'v1',buttons:[],catalogId:null})).rejects.toThrow();
    expect(actorRequest).toHaveBeenCalledTimes(2);
    const names=getMcpToolsDefinition({...auth,scopes:['mcp:read']}).map(t=>t.name);
    expect(names).toContain('get_process_graph');
    for (const name of ['save_process_graph','run_record_workflow','save_instagram_direct_settings']) expect(names).not.toContain(name);
  });
  it('embeds legacy PDFs only from the authorized storage path without duplicating content',async()=>{
    const store=makeStorage({fileOrigin:'https://api.example.org',select:async table=>table==='customers'?[{id:RECORD_ID,org_id:ORG_ID}]
      :table==='record_files'?[{id:OTHER_RECORD_ID,file_url:'https://api.example.org/storage/v1/object/public/images/record_files/customers/'+RECORD_ID+'/a.pdf',mime_type:'application/pdf'}]:[],
      signRecordFile:async()=> 'https://api.example.org/temporary',readBinaryFile:async()=>'JVBERi0='});
    const result:any=await handleMcpJsonRpcMessage({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'open_record_media',
      arguments:{moduleId:'customers',recordId:RECORD_ID,fileId:OTHER_RECORD_ID}}},auth,store);
    expect(result.result.content[0].resource.blob).toBe('JVBERi0=');
    expect(result.result.structuredContent).not.toHaveProperty('base64');
  });
});

describe('MCP physical schema',()=>{
  it('intersects fields with real columns, retaining role checks and excluding virtual defaults',async()=>{
    const auth=makeAuth({recordColumns:{customers:{columns:['id','org_id','first_name','mobile_2','email'],readOnly:false}}});
    const store=makeStorage();
    const module=await executeMcpTool(auth,store,'describe_module',{moduleId:'customers'});
    expect(module.fields.map((f:any)=>f.key)).toEqual(['first_name']);
    await executeMcpTool(auth,store,'query_records',{moduleId:'customers'});
    expect(store.select).toHaveBeenLastCalledWith('customers',expect.objectContaining({select:'id,first_name'}));
    await expect(executeMcpTool(auth,store,'query_records',{moduleId:'customers',fields:['system_code']})).rejects.toThrow();
  });
  it('reports read-only sources as such and runs the query as the actor',async()=>{
    const auth=makeAuth({recordColumns:{customers:{columns:['id','org_id','first_name'],readOnly:true}}});
    const actorRequest=vi.fn(async()=>[]);
    const store=makeStorage({actorRequest});
    const listing=await executeMcpTool(auth,store,'list_modules');
    expect(listing.modules[0].canEdit).toBe(false);
    await executeMcpTool(auth,store,'query_records',{moduleId:'customers'});
    expect(actorRequest).toHaveBeenCalledOnce();
    await expect(executeMcpTool(auth,store,'update_record',{moduleId:'customers',id:RECORD_ID,fields:{first_name:'نام'}})).rejects.toThrow();
    expect(store.patch).not.toHaveBeenCalled();
  });
});

it('guides agents using only enabled channels and available tool links',async()=>{
  const base=makeAuth();
  const auth=makeAuth({scopes:['mcp:read'],planContext:{...base.planContext,features:{...base.planContext.features,instagram_inbox:true}}});
  const tools=getMcpToolsDefinition(auth);
  const listing:any=tools.find(tool=>tool.name==='list_message_conversations');
  expect(listing.inputSchema.properties.channel.enum).toEqual(['instagram']);
  const guide=await executeMcpTool(auth,makeStorage(),'get_workspace_guide');
  expect(guide.channels).toEqual(['instagram']);
  expect(guide.links.every((link:any)=>guide.availableTools.includes(link.from) && guide.availableTools.includes(link.to))).toBe(true);
  expect(guide.links).toContainEqual({from:'query_records',output:'records[].reference',to:'get_record',input:'id'});
});

describe('approved idea production in MCP',()=>{
  const base=makeAuth();
  const modules=Object.fromEntries(['content_calendars','content_calendar_ideas','tasks','process_runs','process_templates']
    .map(key=>[key,true]));
  const auth=makeAuth({isOwner:true,planContext:{...base.planContext,enabledModules:modules,
    features:{...base.planContext.features,content_calendar:true}}});
  const input={calendar_id:RECORD_ID,items:[{idea_id:OTHER_RECORD_ID}]};
  function fixture() {
    const calendar={id:RECORD_ID,org_id:ORG_ID,name:'تقویم',status:'active',updated_at:'v1',start_date:'2026-10-01',end_date:'2026-12-31'};
    const idea:Record<string,any>={id:OTHER_RECORD_ID,org_id:ORG_ID,content_calendar_id:RECORD_ID,status:'approved',
      updated_at:'v1',content_type:'video',name:'معرفی',target_date:'2026-11-20',priority:'high',description:'متن ایده',hook:'تیتر'};
    const commitCalendarIdeas=vi.fn(async(params:any)=>({scheduled:params.p_groups.length}));
    const select=vi.fn(async(table:string)=>table==='content_calendars'?[calendar]:table==='content_calendar_ideas'?[idea]:[]);
    return {idea,calendar,select,commitCalendarIdeas,store:makeStorage({select,commitCalendarIdeas})};
  }
  it('previews a preset without mutation, then commits exactly the reviewed production',async()=>{
    const {store,select,commitCalendarIdeas}=fixture();
    const args={...input,items:[{...input.items[0],preset_key:'video_production'}]};
    const preview=await executeMcpTool(auth,store,'preview_calendar_ideas',args);
    expect(select).toHaveBeenCalledWith('content_calendar_ideas',expect.objectContaining({
      org_id:'eq.'+ORG_ID,content_calendar_id:'eq.'+RECORD_ID,status:'eq.approved',related_task_id:'is.null'}));
    expect(preview).toMatchObject({totalIdeas:1,totalTasks:3,publishes:false,groups:[{
      start_date:'2026-11-20T10:00:00',due_date:'2026-11-20T11:00:00',copyBrief:true}]});
    expect(commitCalendarIdeas).not.toHaveBeenCalled();
    const result=await executeMcpTool(auth,store,'commit_calendar_ideas',{...args,confirmation:preview.confirmation});
    expect(result.scheduled).toBe(1);
    const payload=commitCalendarIdeas.mock.calls[0][0];
    expect(payload.p_actor).toBe(USER_ID);
    expect(payload.p_groups[0].idea).toMatchObject({id:OTHER_RECORD_ID,priority:'high',brief:expect.stringContaining('متن ایده')});
  });
  it('requires current approval and rejects cross-user confirmation, changed schedules and repeated ideas',async()=>{
    const {store,idea,commitCalendarIdeas}=fixture();
    const {confirmation}=await executeMcpTool(auth,store,'preview_calendar_ideas',input);
    await expect(executeMcpTool({...auth,userId:OTHER_USER_ID},store,'commit_calendar_ideas',{...input,confirmation})).rejects.toThrow();
    await expect(executeMcpTool(auth,store,'preview_calendar_ideas',{...input,items:[...input.items,...input.items]})).rejects.toThrow();
    idea.updated_at='v2';
    await expect(executeMcpTool(auth,store,'commit_calendar_ideas',{...input,confirmation})).rejects.toThrow();
    for (const override of [{status:'raw'},{status:'scheduled'},{related_task_id:USER_ID},{org_id:OTHER_USER_ID},
      {content_calendar_id:OTHER_USER_ID},{target_date:null},{target_date:'2027-01-01'}]) {
      const f=fixture();
      Object.assign(f.idea,override);
      await expect(executeMcpTool(auth,f.store,'preview_calendar_ideas',input)).rejects.toThrow();
    }
    expect(commitCalendarIdeas).not.toHaveBeenCalled();
  });
  it('schedules an undated idea explicitly and does not copy inaccessible text',async()=>{
    const {idea,store,commitCalendarIdeas}=fixture();
    idea.target_date=null;
    const actor={...auth,permissions:{content_calendar_ideas:{view:true,edit:true,fields:{description:false}}}};
    const args={...input,items:[{idea_id:idea.id,start_date:'2026-12-12T10:00',due_date:'2026-12-13T11:00',stages:[{name:'نگارش'},{name:'تدوین'}]}]};
    const preview=await executeMcpTool(actor,store,'preview_calendar_ideas',args);
    expect(preview.totalTasks).toBe(2);
    await executeMcpTool(actor,store,'commit_calendar_ideas',{...args,confirmation:preview.confirmation});
    expect(commitCalendarIdeas.mock.calls[0][0].p_groups[0].idea.brief).toBeNull();
  });
  it('hides and refuses both actions when plan, token, or link field permission is absent',async()=>{
    const {store,select}=fixture();
    for(const actor of [{...auth,scopes:['mcp:read'] as McpAuthContext['scopes']},{...auth,isReadonlyOrg:true},
      {...auth,planContext:{...auth.planContext,enabledModules:{...modules,tasks:false}}},
      {...auth,permissions:{content_calendar_ideas:{view:true,edit:true,field_actions:{related_task_id:{edit:false}}}}}]) {
      expect(getMcpToolsDefinition(actor).filter(t=>t.name.endsWith('_calendar_ideas'))).toHaveLength(0);
      await expect(executeMcpTool(actor,store,'preview_calendar_ideas',input)).rejects.toThrow();
    }
    expect(select).not.toHaveBeenCalled();
  });
});
