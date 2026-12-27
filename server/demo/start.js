// `npm run demo`: runs the real server against simulated data. No keys needed.
import { createMockUpstream } from './mockUpstream.js';

const url = await createMockUpstream({ delayMs: 120 }).start();
Object.assign(process.env, {
  DEMO: '1',
  CACHE_DIR: 'none',
  POLYGON_API_KEY: 'demo',
  POLYGON_BASE_URL: url,
  POLYGON_CALLS_PER_MINUTE: '0',
  FMP_API_KEY: 'demo',
  FMP_BASE_URL: `${url}/fmp`,
  SEC_CONTACT_EMAIL: 'demo@example.com',
  SEC_BASE_URL: `${url}/sec`,
});
await import('../src/index.js');
