// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../supabase/functions/main/index.ts', import.meta.url), 'utf8');
const { code } = transformSync(source, { loader: 'ts' });

async function workerOptions(headers: Record<string, string>, service = 'workflow-interval-runner',
  env: Record<string, string> = { SUPABASE_SERVICE_ROLE_KEY: 'internal', WORKFLOW_CRON_SECRET: 'scheduled' }) {
  let handler!: (req: Request) => Promise<Record<string, unknown>>;
  runInNewContext(code, {
    URL, Response,
    Deno: {
      env: { get: (name: string) => env[name], toObject: () => env },
      serve: (fn: typeof handler) => { handler = fn; },
    },
    EdgeRuntime: { userWorkers: { create: (options: object) => ({ fetch: () => options }) } },
  });
  return handler(new Request('https://internal/' + service, { method: 'POST', headers }));
}

describe('workflow queue worker isolation', () => {
  it('uses a fresh, bounded worker for either internal credential', async () => {
    for (const headers of [{ authorization: 'Bearer internal' }, { 'x-cron-secret': 'scheduled' }] as Record<string, string>[]) {
      expect(await workerOptions(headers)).toMatchObject({
        forceCreate: true, workerTimeoutMs: 120000, cpuTimeSoftLimitMs: 5000, cpuTimeHardLimitMs: 10000,
      });
    }
  });
  it('keeps defaults for invalid or absent credentials and unrelated functions', async () => {
    for (const options of await Promise.all([
      workerOptions({ authorization: 'Bearer ordinary', 'x-cron-secret': 'wrong' }),
      workerOptions({}, 'workflow-interval-runner', {}),
      workerOptions({ authorization: 'Bearer internal' }, 'other'),
    ])) {
      expect(options).toMatchObject({ forceCreate: false, workerTimeoutMs: 60000 });
      expect(options).not.toHaveProperty('cpuTimeHardLimitMs');
    }
  });
});
