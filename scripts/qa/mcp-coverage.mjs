// Read-only live contract test. Never print tokens, records, or server error bodies.
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

export async function checkMcpCoverage(endpoint, token, request = fetch, delay = 100) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !token) {
    throw new Error('Provide an HTTPS MCP endpoint and a temporary read-only token.');
  }
  let id = 0;
  async function call(name, args = {}) {
    const message = { jsonrpc: '2.0', id: ++id, method: name ? 'tools/call' : 'tools/list',
      params: name ? { name, arguments: args } : {} };
    const response = await request(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify(message),
    });
    if (!response.ok) throw new Error('MCP HTTP ' + response.status);
    const { result } = await response.json();
    if (!result || result.isError) throw new Error('MCP tool failed');
    return name ? result.structuredContent : result;
  }
  const { tools } = await call();
  const context = await call('get_my_context');
  if (context.scopes.length !== 1 || context.scopes[0] !== 'mcp:read') throw new Error('Use a read-only token.');
  const { availableTools, links } = await call('get_workspace_guide');
  const names = new Set(tools.map(tool => tool.name));
  if (names.size !== availableTools.length || availableTools.some(name => !names.has(name))
    || links.some(link => !names.has(link.from) || !names.has(link.to))) throw new Error('Guide and catalog differ.');
  const { modules } = await call('list_modules');
  if (!modules.length || modules.length !== context.moduleCount) throw new Error('Unexpected module count.');
  const failures = [];
  const checks = [
    ['describe_module', result => result.fields?.length > 0],
    ['query_records', result => Array.isArray(result.records)],
    ['count_records', result => Number.isSafeInteger(result.count) && result.count >= 0],
  ];
  for (const { moduleId } of modules) {
    if (!/^[a-z][a-z0-9_]*$/.test(moduleId)) throw new Error('Invalid module key.');
    for (const [name, verify] of checks) {
      await wait(delay);
      try {
        const result = await call(name, { moduleId, ...(name === 'query_records' ? { pageSize: 1 } : {}) });
        if (!verify(result)) failures.push({ moduleId, name });
      } catch { failures.push({ moduleId, name }); }
    }
  }
  return { modules: modules.length, tools: names.size, checks: modules.length * checks.length, failures };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const summary = await checkMcpCoverage(process.env.MCP_SERVER_URL, process.env.MCP_READ_TOKEN);
    console.log(JSON.stringify(summary));
    if (summary.failures.length) process.exitCode = 1;
  } catch {
    console.error('Could not verify MCP. Check the HTTPS endpoint, read-only scope and catalog.');
    process.exitCode = 1;
  }
}
