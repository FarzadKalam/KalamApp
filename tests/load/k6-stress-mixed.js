import http from 'k6/http';
import ws from 'k6/ws';
import { check, group, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

/**
 * Multi-layer mixed stress test for KalamApp / TazeSystem (read-only & safe).
 * Concurrently tests:
 *   1. Web shell (Nginx) + Auth health (GoTrue) + REST gateway (PostgREST)
 *   2. Real PostgreSQL queries (CMS + notification_inbox_items RLS gate)
 *   3. Deno Edge Functions (sitemap running 4 parallel DB queries + web-push auth gate)
 *   4. Supabase Realtime WebSockets (phx_join + heartbeat held open concurrently)
 */

const BASE_URL = (__ENV.BASE_URL || 'https://app.tazesystem.ir').replace(/\/$/, '');
const API_URL = (__ENV.API_URL || 'https://api.tazesystem.ir').replace(/\/$/, '');
const ANON_KEY = __ENV.ANON_KEY || '';
const WS_URL = API_URL.replace(/^http/, 'ws') + `/realtime/v1/websocket?apikey=${encodeURIComponent(ANON_KEY)}&vsn=1.0.0`;

const wsConnected = new Counter('realtime_ws_connected');
const wsReplyOk = new Counter('realtime_ws_phx_reply_ok');
const wsJoinLatency = new Trend('realtime_ws_join_ms');
const edgeSitemapLatency = new Trend('edge_sitemap_ms');
const dbQueryLatency = new Trend('db_query_ms');

const authHeaders = ANON_KEY
  ? { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` }
  : {};

const allowAuthGate = http.expectedStatuses(200, 401, 403);
const allowNotifAuthGate = http.expectedStatuses(200, 401, 403);

export const options = {
  scenarios: {
    web_and_api: {
      executor: 'ramping-vus',
      exec: 'webAndApi',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 30 },
        { duration: '45s', target: 100 },
        { duration: '30s', target: 100 },
        { duration: '20s', target: 0 },
      ],
    },
    db_queries: {
      executor: 'ramping-vus',
      exec: 'dbQueries',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 20 },
        { duration: '45s', target: 60 },
        { duration: '30s', target: 60 },
        { duration: '20s', target: 0 },
      ],
    },
    edge_functions: {
      executor: 'ramping-vus',
      exec: 'edgeFunctions',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 10 },
        { duration: '45s', target: 30 },
        { duration: '30s', target: 30 },
        { duration: '20s', target: 0 },
      ],
    },
    realtime_ws: {
      executor: 'ramping-vus',
      exec: 'realtimeWs',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 20 },
        { duration: '45s', target: 60 },
        { duration: '30s', target: 60 },
        { duration: '20s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    'http_req_duration{name:auth_health}': ['p(95)<2000'],
    'http_req_duration{name:rest_health}': ['p(95)<2000'],
    'http_req_duration{name:version_json}': ['p(95)<2000'],
    db_query_ms: ['p(95)<2500'],
    edge_sitemap_ms: ['p(95)<5000'],
    realtime_ws_join_ms: ['p(95)<3000'],
  },
};

export function webAndApi() {
  group('Web + Auth + REST', () => {
    const vRes = http.get(`${BASE_URL}/version.json`, { tags: { name: 'version_json' } });
    check(vRes, { 'version.json 200': (r) => r.status === 200 });

    const aRes = http.get(`${API_URL}/auth/v1/health`, {
      headers: ANON_KEY ? { apikey: ANON_KEY } : {},
      tags: { name: 'auth_health' },
    });
    check(aRes, { 'auth health 200': (r) => r.status === 200 });

    if (ANON_KEY) {
      const rRes = http.head(`${API_URL}/rest/v1/`, {
        headers: authHeaders,
        tags: { name: 'rest_health' },
      });
      check(rRes, { 'rest head <500': (r) => r.status > 0 && r.status < 500 });
    }
  });
  sleep(1);
}

export function dbQueries() {
  if (!ANON_KEY) {
    sleep(1);
    return;
  }
  group('PostgreSQL queries + notification RLS', () => {
    const batch = http.batch([
      ['GET', `${API_URL}/rest/v1/cms_blog_posts?select=id,slug,title&limit=10`, null, { headers: authHeaders, tags: { name: 'q_blog' } }],
      ['GET', `${API_URL}/rest/v1/cms_tutorial_posts?select=id,slug,title&limit=10`, null, { headers: authHeaders, tags: { name: 'q_tutorials' } }],
      ['GET', `${API_URL}/rest/v1/cms_categories?select=id,name&limit=20`, null, { headers: authHeaders, tags: { name: 'q_categories' } }],
      ['GET', `${API_URL}/rest/v1/notification_inbox_items?select=id&limit=1`, null, { headers: authHeaders, tags: { name: 'q_notifications_rls' }, responseCallback: allowNotifAuthGate }],
    ]);
    for (const r of batch) {
      dbQueryLatency.add(r.timings.duration);
    }
    check(batch[0], { 'cms_blog_posts <500': (r) => r.status > 0 && r.status < 500 });
    check(batch[1], { 'cms_tutorial_posts <500': (r) => r.status > 0 && r.status < 500 });
    check(batch[2], { 'cms_categories <500': (r) => r.status > 0 && r.status < 500 });
    check(batch[3], { 'notifications RLS no leak/5xx': (r) => r.status === 401 || r.status === 403 || (r.status === 200 && (r.body || '').trim() === '[]') });
  });
  sleep(1);
}

export function edgeFunctions() {
  group('Edge Functions (sitemap + push auth gate)', () => {
    const sRes = http.get(`${API_URL}/functions/v1/sitemap`, { tags: { name: 'edge_sitemap' } });
    edgeSitemapLatency.add(sRes.timings.duration);
    check(sRes, { 'sitemap 200': (r) => r.status === 200 });

    const pRes = http.post(`${API_URL}/functions/v1/web-push`, '{}', {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'edge_web_push_gate' },
      responseCallback: allowAuthGate,
    });
    check(pRes, { 'web-push rejects unauth (401/403)': (r) => r.status === 401 || r.status === 403 });
  });
  sleep(2);
}

export function realtimeWs() {
  if (!ANON_KEY) {
    sleep(1);
    return;
  }
  const start = Date.now();
  const res = ws.connect(WS_URL, { tags: { name: 'realtime_ws' } }, (socket) => {
    socket.on('open', () => {
      wsConnected.add(1);
      socket.send(
        JSON.stringify({
          topic: 'realtime:loadtest-probe',
          event: 'phx_join',
          payload: { config: { broadcast: { self: false }, presence: { key: '' } } },
          ref: '1',
        })
      );
      socket.setTimeout(() => {
        socket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: '2' }));
      }, 2000);
      socket.setTimeout(() => {
        socket.close();
      }, 4500);
    });

    let joined = false;
    socket.on('message', (msg) => {
      try {
        const data = JSON.parse(msg);
        if (data.event === 'phx_reply' && data.payload && data.payload.status === 'ok') {
          wsReplyOk.add(1);
          if (!joined && data.ref === '1') {
            joined = true;
            wsJoinLatency.add(Date.now() - start);
          }
        }
      } catch (_) {
        // Ignore non-JSON frames
      }
    });
  });

  check(res, { 'realtime ws upgraded 101': (r) => r && r.status === 101 });
  sleep(1);
}
