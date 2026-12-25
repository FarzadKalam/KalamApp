import http from 'k6/http';
import { check, group, sleep } from 'k6';

/**
 * Smoke & baseline load test for KalamApp / TazeSystem.
 * Run against STAGING first — never point heavy load at production without approval.
 *
 * Usage:
 *   k6 run -e BASE_URL=https://staging.tazesystem.ir -e API_URL=https://staging-api.tazesystem.ir tests/load/k6-smoke-and-load.js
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
};

export const options = {
  ...(profiles[PROFILE] || profiles.smoke),
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500'],
  },
};

export default function () {
  group('Public web shell', () => {
    const res = http.get(`${BASE_URL}/version.json`, { tags: { name: 'version_json' } });
    check(res, {
      'version.json responds 200': (r) => r.status === 200,
    });
  });

  if (API_URL && ANON_KEY) {
    group('API gateway health', () => {
      const headers = {
        apikey: ANON_KEY,
        Authorization: `Bearer ${TEST_JWT || ANON_KEY}`,
      };
      const res = http.get(`${API_URL}/rest/v1/`, { headers, tags: { name: 'rest_root' } });
      check(res, {
        'rest root responds < 500': (r) => r.status > 0 && r.status < 500,
      });
    });
  }

  sleep(1);
}
