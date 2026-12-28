console.log('main function started');

const VERIFY_JWT = Deno.env.get('VERIFY_JWT') === 'true';
const DEFAULT_WORKER_TIMEOUT_MS = 60 * 1000;
// A minute tick may scan several pages and send multiple notifications. A
// terminated worker leaves claims behind until the queue's stale-job sweep.
const WORKFLOW_LIMITS = {
  workerTimeoutMs: 120_000,
  cpuTimeSoftLimitMs: 5_000,
  cpuTimeHardLimitMs: 10_000,
  forceCreate: true,
};

function isInternalWorkflowRequest(req: Request, service: string) {
  if (service !== 'workflow-interval-runner' || !['POST', 'GET'].includes(req.method)) return false;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const secret = Deno.env.get('WORKFLOW_CRON_SECRET')?.trim();
  return Boolean((key && req.headers.get('authorization') === `Bearer ${key}`)
    || (secret && req.headers.get('x-cron-secret') === secret));
}

// A reused AI worker can accept a request near the middle of its lifetime.
// Leave a full chat deadline and time to save the answer after retirement.
const AI_ASSISTANT_WORKER_TIMEOUT_MS = 180 * 1000;
// تولید تصویر ممکن است چند دقیقه زمان ببرد. این سقف فقط برای worker داخلی
// تصویر است و مسیرهای عادی Edge Function را کوتاه و محافظت‌شده نگه می‌دارد.
const AI_IMAGE_WORKER_TIMEOUT_MS = 15 * 60 * 1000;

function getAuthToken(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (!authHeader) throw new Error('Missing authorization header');
  const [bearer, token] = authHeader.split(' ');
  if (bearer !== 'Bearer') throw new Error("Auth header is not 'Bearer {token}'");
  return token;
}

function isTrustedAiImageWorkerRequest(req: Request, serviceName: string) {
  if (serviceName === 'ai-image-worker') return true;
  if (serviceName !== 'ai-assistant') return false;

  const serviceRoleKey = String(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const token = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  return token === serviceRoleKey
    && req.headers.get('x-kalam-internal') === 'ai-image-worker';
}

// The wall clock belongs to the isolate. A poll can otherwise consume most
// of the next generation's budget. Do not copy large attachments in the router.
async function needsFreshChatWorker(req: Request, service: string) {
  if (service !== 'ai-assistant' || req.method !== 'POST' || !req.body) return false;
  const size = Number(req.headers.get('content-length'));
  if (!size || size > 65536) return true;
  try {
    const body = await req.clone().json();
    return ['chat', 'chat_stream', 'run_task_bundle', 'chat_with_file', 'analyze_file', 'upload_file', 'send_file'].includes(body?.action);
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'OPTIONS' && VERIFY_JWT) {
    try {
      getAuthToken(req);
    } catch (e) {
      return new Response(JSON.stringify({ msg: String(e) }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const url = new URL(req.url);
  const pathParts = url.pathname.split('/');
  const serviceName = pathParts[1];

  if (!serviceName) {
    return new Response(JSON.stringify({ msg: 'missing function name in request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const servicePath = `/home/deno/functions/${serviceName}`;
  const envVarsObj = Deno.env.toObject();
  const envVars = Object.keys(envVarsObj).map((key) => [key, envVarsObj[key]]);
  const workerTimeoutMs = isTrustedAiImageWorkerRequest(req, serviceName)
    ? AI_IMAGE_WORKER_TIMEOUT_MS
    : serviceName === 'ai-assistant' ? AI_ASSISTANT_WORKER_TIMEOUT_MS : DEFAULT_WORKER_TIMEOUT_MS;

  try {
    const worker = await EdgeRuntime.userWorkers.create({
      servicePath,
      forceCreate: await needsFreshChatWorker(req, serviceName),
      memoryLimitMb: 150,
      workerTimeoutMs,
      ...(isInternalWorkflowRequest(req, serviceName) ? WORKFLOW_LIMITS : {}),
      noModuleCache: false,
      importMapPath: null,
      envVars,
    });
    return await worker.fetch(req);
  } catch (e) {
    return new Response(JSON.stringify({ msg: String(e) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
