// Stands in for api.js in the standalone page of saved real data. A few tickers
// have everything; every other US security has saved closing prices only.
import { calculateReturns } from '../../server/src/lib/returns.js';
import { normalizeTicker } from '../../server/src/lib/symbols.js';
import saved from '../snapshot/data.json';
import market from '../snapshot/market.json';

const featured = Object.keys(saved.stocks);
const researched = featured.filter((t) => saved.stocks[t].research);
const full = { ...saved.stocks, ...saved.indexes };
const latest = market.dates.at(-1);
const listed = new Map(market.rows.map((r) => [r[0], r]));
const count = new Intl.NumberFormat('en-US').format(market.rows.filter((r) => r[3].some((c) => c > 0)).length);

function find(raw) {
  const ticker = normalizeTicker(raw);
  if (full[ticker]) return { all: full[ticker] };
  if (!listed.has(ticker)) throw new Error(`${raw} is not a US-listed security in this saved page.`);
  const [, name, kind, closes] = listed.get(ticker);
  const bars = market.dates.map((date, i) => ({ date, close: closes[i], adjClose: closes[i] })).filter((b) => b.close > 0);
  return { name, kind, bars };
}

/** The last close, and its change if the session before it is also saved. */
function quoteOf(raw) {
  const { all, bars } = find(raw);
  if (all) return all.quote;
  const last = bars.at(-1);
  if (!last) return null;
  const before = last.date === latest && bars.at(-2)?.date === market.dates.at(-2) ? bars.at(-2).close : null;
  return {
    price: last.close, date: last.date, live: false,
    change: before && last.close - before, changePct: before && last.close / before - 1,
  };
}

export const api = {
  status: async () => ({
    demo: false, polygon: true, ratios: true, tickers: featured, snapshot: latest,
    coverage: `This page does not update. ${count} US securities have prices; ${featured.length} also have daily history, and P/E and P/B where they apply.`,
  }),
  search: async (query) => {
    const q = query.trim().toLowerCase();
    const rank = ([t, name]) => (t.toLowerCase() === q ? 0 : full[t] ? 1 : t.toLowerCase().startsWith(q) ? 2 : name?.toLowerCase().startsWith(q) ? 3 : 4);
    const indexes = Object.entries(saved.indexes).map(([t, x]) => [t, x.fundamentals.name, 'INDEX']);
    return [...indexes, ...market.rows]
      .filter(([t, name]) => t.toLowerCase().startsWith(q) || name?.toLowerCase().includes(q))
      .map((r) => [rank(r), r])
      .sort((a, b) => a[0] - b[0] || a[1][0].length - b[1][0].length)
      .slice(0, 12)
      .map(([, [ticker, name, type]]) => ({ ticker, name: name ?? ticker, type }));
  },
  market: async () => ({
    date: latest,
    namesReady: true,
    rows: market.rows.map(([t, name, kind]) => {
      const q = quoteOf(t);
      const current = q?.date === latest;
      return [t, name, kind, current ? q.price : null, current ? q.changePct : null];
    }),
  }),
  quotes: async (list) => {
    const quotes = {};
    for (const t of list) {
      try {
        const quote = quoteOf(t);
        if (quote) quotes[t] = quote;
      } catch { /* reported as missing */ }
    }
    return { quotes, missing: list.filter((t) => !quotes[t]) };
  },
  fundamentals: async (ticker) => {
    const { all, name, kind } = find(ticker);
    return all?.fundamentals ?? {
      name: name ?? ticker, type: kind, exchange: null, sector: null, marketCap: null, pe: null, pb: null, source: null, asOf: null,
      note: 'This saved page has weekly closing prices only for this security. The full app adds more',
    };
  },
  research: async (ticker) => {
    const { all } = find(ticker);
    if (!all?.research) throw new Error(`Research for ${ticker} is not in this saved page. It covers ${researched.join(', ')}.`);
    return all.research;
  },
  history: async (ticker) => {
    const { all, bars } = find(ticker);
    if (!all) {
      if (!bars.length) throw new Error(`No saved prices for ${ticker}. It may not have traded recently.`);
      return { ticker, bars, weekly: true, dividendAdjusted: false, source: 'Polygon', asOf: bars.at(-1).date, returns: calculateReturns(bars) };
    }
    if (!all.history) throw new Error(`Price history for ${ticker} could not be saved. Only its last close is here.`);
    return {
      ...all.history,
      bars: all.history.bars.map(([date, open, high, low, close, adjClose, volume]) => ({ date, open, high, low, close, adjClose, volume })),
    };
  },
};
