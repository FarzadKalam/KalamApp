import http from 'k6/http';
import { check, group, sleep } from 'k6';

/**
 * Smoke, load & stress test for KalamApp / TazeSystem.
 * Prefer STAGING once real customers are active.
 *
 * Usage:
 *   k6 run -e BASE_URL=https://app.tazesystem.ir -e API_URL=https://api.tazesystem.ir tests/load/k6-smoke-and-load.js
 *   PROFILE=load k6 run -e BASE_URL=... -e API_URL=... -e ANON_KEY=... -e TEST_JWT=... tests/load/k6-smoke-and-load.js
 */

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
const API_URL = (__ENV.API_URL || '').replace(/\/$/, '');
const ANON_KEY = __ENV.ANON_KEY || '';
const TEST_JWT = __ENV.TEST_JWT || '';
const PROFILE = (__ENV.PROFILE || 'smoke').toLowerCase();

const profiles = {
  smoke: {
    vus: 2,
    duration: '20s',
  },
  load: {
    stages: [
      { duration: '30s', target: 15 },
      { duration: '1m', target: 50 },
      { duration: '30s', target: 100 },
      { duration: '30s', target: 0 },
    ],
  },
  stress: {
    stages: [
      { duration: '30s', target: 50 },
      { duration: '45s', target: 150 },
      { duration: '45s', target: 250 },
      { duration: '30s', target: 0 },
    ],
  },
};

export const options = {
  ...(profiles[PROFILE] || profiles.smoke),
  thresholds: {
    http_req_failed: ['rate<0.02'],
    'http_req_duration{name:version_json}': ['p(95)<1500'],
    'http_req_duration{name:auth_health}': ['p(95)<1500'],
    'http_req_duration{name:rest_health}': ['p(95)<1500'],
  },
};

export default function () {
  group('Web shell (Nginx)', () => {
    const res = http.get(`${BASE_URL}/version.json`, { tags: { name: 'version_json' } });
    check(res, {
      'version.json responds 200': (r) => r.status === 200,
    });
  });

  if (API_URL) {
    group('Auth service health (Kong + GoTrue)', () => {
      const headers = ANON_KEY ? { apikey: ANON_KEY } : {};
      const res = http.get(`${API_URL}/auth/v1/health`, { headers, tags: { name: 'auth_health' } });
      check(res, {
        'auth health responds 200': (r) => r.status === 200,
      });
    });
  }

  if (API_URL && ANON_KEY) {
    group('REST API gateway (Kong + PostgREST)', () => {
      const headers = {
        apikey: ANON_KEY,
        Authorization: `Bearer ${TEST_JWT || ANON_KEY}`,
      };
      // Use HEAD to measure Kong + PostgREST latency without downloading the full OpenAPI schema on every request.
      const res = http.head(`${API_URL}/rest/v1/`, { headers, tags: { name: 'rest_health' } });
      check(res, {
        'rest head responds < 500': (r) => r.status > 0 && r.status < 500,
      });
    });
  }

  sleep(1);
}
