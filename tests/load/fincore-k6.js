import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '10s', target: 10 },
    { duration: '20s', target: 25 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1200'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const AUTH_COOKIE = __ENV.FINCORE_SESSION || '';

export default function () {
  const healthRes = http.get(`${BASE_URL}/api/v1/health`);
  check(healthRes, {
    'health status is 200': (r) => r.status === 200,
  });

  if (AUTH_COOKIE) {
    const headers = {
      'Content-Type': 'application/json',
      Cookie: `fincore_session=${AUTH_COOKIE}`,
    };

    const listRes = http.get(`${BASE_URL}/api/v1/payments?limit=10`, { headers });
    check(listRes, {
      'payments list 200': (r) => r.status === 200,
    });
  }

  sleep(0.5);
}
