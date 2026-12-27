// Stands in for api.js in the web demo. Prices are simulated; the dividend
// adjustment and returns use the same code as the real server.
import { COMPANIES, simulate, simulateResearch } from '../../server/demo/companies.js';
import { addAdjustedClose } from '../../server/src/lib/adjust.js';
import { newYorkTime } from '../../server/src/lib/dates.js';
import { buildResearch } from '../../server/src/lib/research.js';
import { calculateReturns } from '../../server/src/lib/returns.js';

const today = newYorkTime().date;
const cache = new Map();

function load(ticker) {
  const company = Object.hasOwn(ALL, ticker) ? ALL[ticker] : null;
  if (!company) throw new Error(`The demo has no data for ${ticker}.`);
  if (!cache.has(ticker)) {
    const { bars, dividends } = simulate(ticker, company, today);
    cache.set(ticker, addAdjustedClose(
      bars.map((b) => ({ date: b.date, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })),
      dividends.map((d) => ({ exDate: d.date, amount: d.amount })),
    ));
  }
  return { company, bars: cache.get(ticker) };
}
const positive = (x) => (x > 0 ? x : null);

const INDEX_NAMES = { '^SPX': 'Simulated large-cap index', '^IXIC': 'Simulated technology index', '^DJI': 'Simulated blue-chip index' };
const INDEX_SEEDS = { '^SPX': [4600, 0.1, 0.15], '^IXIC': [15000, 0.12, 0.2], '^DJI': [35000, 0.08, 0.14] };
const ALL = {
  ...COMPANIES,
  ...Object.fromEntries(Object.entries(INDEX_SEEDS).map(([t, [start, drift, vol]]) => [t, { name: INDEX_NAMES[t], index: true, start, drift, vol, dividend: 0 }])),
};

export const api = {
  status: async () => ({ demo: true, polygon: true, ratios: true }),
  search: async (query) => {
    const q = query.trim().toLowerCase();
    return Object.entries(COMPANIES)
      .filter(([t, c]) => t.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      .map(([ticker, c]) => ({ ticker, name: c.name, type: c.etf ? 'ETF' : 'CS' }));
  },
  quotes: async (tickers) => {
    const known = tickers.filter((t) => Object.hasOwn(ALL, t));
    const quotes = Object.fromEntries(known.map((t) => {
      const [before, last] = load(t).bars.slice(-2);
      return [t, { price: last.close, change: last.close - before.close, changePct: last.close / before.close - 1, date: last.date, live: false }];
    }));
    return { quotes, missing: tickers.filter((t) => !quotes[t]) };
  },
  market: async () => ({
    date: load('NVLA').bars.at(-1).date,
    namesReady: true,
    rows: Object.entries(COMPANIES).map(([t, c]) => {
      const [before, last] = load(t).bars.slice(-2);
      return [t, c.name, c.etf ? 'ETF' : 'STOCK', last.close, last.close / before.close - 1];
    }),
  }),
  fundamentals: async (ticker) => {
    const { company: c, bars } = load(ticker);
    if (c.index) return { name: c.name, type: 'INDEX', exchange: null, sector: null, marketCap: null, pe: null, pb: null, source: null, asOf: null, note: null };
    return {
      name: c.name, type: c.etf ? 'ETF' : 'STOCK', exchange: 'Demo', sector: c.sector ?? null,
      marketCap: c.shares ? c.shares * bars.at(-1).close : null,
      pe: positive(c.pe), pb: positive(c.pb), source: null, asOf: null,
      note: c.etf ? 'P/E and P/B do not apply to funds' : c.pe > 0 ? null : 'No P/E (earnings figure is negative or unavailable)',
    };
  },
  research: async (ticker) => {
    const { company: c, bars } = load(ticker);
    const price = bars.at(-1).close;
    const type = c.etf ? 'ETF' : 'STOCK';
    const data = c.etf
      ? { grades: null, targets: null, estimates: [], annual: [], ratioHistory: [], current: {}, segments: [], earnings: [] }
      : simulateResearch(ticker, c, price, today);
    return {
      ticker, type, about: null, covered: true, asOf: bars.at(-1).date,
      ...buildResearch({
        ...data, current: { ...data.current, pe: positive(c.pe), pb: positive(c.pb) },
        type, sector: c.sector, beta: 1.1, currency: 'USD', price, bars, returns: calculateReturns(bars), today,
      }),
    };
  },
  history: async (ticker) => {
    const { bars, company } = load(ticker);
    return { ticker, bars, dividendAdjusted: !company.index, source: 'simulation', asOf: bars.at(-1).date, returns: calculateReturns(bars) };
  },
};
