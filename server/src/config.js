import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(here, '../..');

dotenv.config({ path: path.join(rootDir, '.env'), quiet: true });

function number(name, fallback) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number of 0 or more (got "${raw}")`);
  }
  return value;
}

const text = (name, fallback = '') => process.env[name]?.trim() || fallback;

export const config = {
  port: number('PORT', 3001),
  demo: process.env.DEMO === '1',
  polygonKey: text('POLYGON_API_KEY'),
  polygonBaseUrl: text('POLYGON_BASE_URL', 'https://api.polygon.io').replace(/\/+$/, ''),
  callsPerMinute: number('POLYGON_CALLS_PER_MINUTE', 5),
  fmpKey: text('FMP_API_KEY'),
  fmpBaseUrl: text('FMP_BASE_URL', 'https://financialmodelingprep.com/stable').replace(/\/+$/, ''),
  alpacaKeyId: text('ALPACA_KEY_ID'),
  alpacaSecretKey: text('ALPACA_SECRET_KEY'),
  alpacaBaseUrl: text('ALPACA_BASE_URL', 'https://data.alpaca.markets').replace(/\/+$/, ''),
  secContactEmail: text('SEC_CONTACT_EMAIL'),
  secBaseUrl: text('SEC_BASE_URL', 'https://data.sec.gov').replace(/\/+$/, ''),
  // null = memory only (used by the demo and the tests)
  cacheDir: process.env.CACHE_DIR === 'none' ? null : path.join(rootDir, 'server/.cache'),
};
