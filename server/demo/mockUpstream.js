// A stand-in for Polygon, FMP and SEC EDGAR that answers in their documented
// formats. The demo and the tests use it. Companies and prices are invented.

import http from 'node:http';
import { newYorkTime, addDays, subtractMonths } from '../src/lib/dates.js';
import { COMPANIES, simulate, simulateResearch } from './companies.js';

/**
 * @param options.polygonYears  history the simulated Polygon plan allows
 * @param options.live          simulated Alpaca snapshots, or a function returning [status, body]
 * @param options.truncate      shorten long requests instead of refusing them, as the free plan does
 * @param options.snapshots     whether the plan includes snapshots
 * @param options.fmp           (endpoint, symbol) => status/body override, or undefined
 * @param options.delayMs       response delay
 */
export function createMockUpstream({ today = newYorkTime().date, live, polygonYears = 10, truncate = false, snapshots = false, fmp, listDates = {}, delayMs = 0 } = {}) {
  const data = Object.fromEntries(Object.entries(COMPANIES).map(([t, c]) => [t, simulate(t, c, today)]));
  const requests = [];

  function answer(url, headers) {
    const parts = url.pathname.split('/').filter(Boolean);
    const q = url.searchParams;
    const ok = (body) => [200, body];
    const denied = [403, { status: 'NOT_AUTHORIZED' }];

    if (parts[0] === 'sec') {
      const c = Object.values(COMPANIES).find((x) => url.pathname.includes(`CIK${x.cik}`));
      if (!c) return [404, {}];
      if (!headers['user-agent']?.includes('@')) return [403, {}];
      const end = addDays(today, -60);
      const usd = (row) => ({ units: { USD: [{ filed: addDays(end, 30), form: '10-K', ...row }] } });
      return ok({ facts: { 'us-gaap': {
        NetIncomeLoss: usd({ start: addDays(end, -364), end, val: 5e9 }),
        StockholdersEquity: usd({ end, val: 2e10 }),
      } } });
    }

    if (parts[0] === 'alpaca') {
      if (headers['apca-api-key-id'] !== 'demo' || headers['apca-api-secret-key'] !== 'demo') return [403, {}];
      if (q.get('feed') !== 'iex') return [403, {}];
      return typeof live === 'function' ? live() : ok(live ?? {});
    }

    if (parts[0] === 'fmp') {
      if (headers.apikey !== 'demo') return [401, {}];
      const symbol = q.get('symbol');
      const endpoint = parts.slice(1).join('/');
      const override = fmp?.(endpoint, symbol);
      if (override) return override;
      if (symbol.startsWith('^')) { // indexes move with the simulated market fund
        const all = data.BRDX.bars;
        if (endpoint === 'quote') return ok([{ symbol, price: all.at(-1).c * 8, previousClose: all.at(-2).c * 8, timestamp: Date.parse(`${all.at(-1).date}T20:00:00Z`) / 1000 }]);
        return ok(all.filter((b) => b.date >= q.get('from')).map((b) => ({ date: b.date, open: b.o * 8, high: b.h * 8, low: b.l * 8, close: b.c * 8, volume: b.v })));
      }
      const c = COMPANIES[symbol];
      if (!c) return ok([]);
      const { bars, dividends } = data[symbol];
      if (endpoint === 'profile') {
        return ok([{ symbol, companyName: c.name, sector: c.sector ?? '', exchange: 'DEMO', cik: c.cik ?? null,
          marketCap: c.shares ? Math.round(c.shares * bars.at(-1).c) : 0, isEtf: Boolean(c.etf), isAdr: false, isFund: false, beta: 1.1, description: 'An invented company.' }]);
      }
      const research = c.etf ? null : simulateResearch(symbol, c, bars.at(-1).c, today);
      if (endpoint === 'ratios-ttm') {
        const x = research?.current ?? {};
        return ok([{ symbol, priceToEarningsRatioTTM: c.pe, priceToBookRatioTTM: c.pb, priceToFreeCashFlowRatioTTM: 1 / x.fcfYield,
          debtToEquityRatioTTM: x.debtToEquity, interestCoverageRatioTTM: x.interestCoverage ?? 0, currentRatioTTM: x.currentRatio }]);
      }
      const rows = research && {
        'grades-consensus': () => [research.grades],
        'price-target-consensus': () => [{ targetLow: research.targets.low, targetMedian: research.targets.median, targetHigh: research.targets.high }],
        'analyst-estimates': () => research.estimates.map((e) => ({ date: e.date, epsAvg: e.eps, revenueAvg: e.revenue })).reverse(),
        'income-statement': () => research.annual.map((y) => ({ ...y, reportedCurrency: y.currency, epsDiluted: y.eps, weightedAverageShsOutDil: y.shares })),
        ratios: () => research.ratioHistory.map((r) => ({ date: r.date, priceToEarningsRatio: r.pe, priceToBookRatio: r.pb })),
        'revenue-product-segmentation': () => research.segments,
        earnings: () => research.earnings,
      }[endpoint];
      if (rows) return ok(rows());
      const within = bars.filter((b) => b.date >= q.get('from') && b.date <= q.get('to')).reverse();
      if (endpoint === 'historical-price-eod/full') {
        return ok(within.map((b) => ({ symbol, date: b.date, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })));
      }
      if (endpoint === 'historical-price-eod/dividend-adjusted') {
        return ok(within.map((b) => {
          const factor = dividends.filter((x) => x.date > b.date).reduce((f, x) => {
            const before = bars.findLast((y) => y.date < x.date);
            return f * (1 - x.amount / before.c);
          }, 1);
          return { symbol, date: b.date, adjClose: b.c * factor, volume: b.v };
        }));
      }
      return [404, {}];
    }

    // Polygon
    if (headers.authorization !== 'Bearer demo') return [401, { status: 'ERROR' }];
    const path = url.pathname;
    if (path === '/v3/reference/tickers') {
      const term = (q.get('search') ?? '').toLowerCase();
      return ok({ results: Object.entries(COMPANIES)
        .filter(([t, c]) => t.toLowerCase().includes(term) || c.name.toLowerCase().includes(term))
        .map(([ticker, c]) => ({ ticker, name: c.name, type: c.etf ? 'ETF' : 'CS' })) });
    }
    if (path.startsWith('/v3/reference/tickers/')) {
      const t = parts[3];
      const c = COMPANIES[t];
      if (!c) return [404, { status: 'NOT_FOUND' }];
      return ok({ results: { ticker: t, name: c.name, type: c.etf ? 'ETF' : 'CS', primary_exchange: 'DEMO', cik: c.cik, list_date: listDates[t],
        market_cap: c.shares && c.shares * data[t].bars.at(-1).c } });
    }
    if (path.startsWith('/v2/snapshot/')) {
      if (!snapshots) return denied;
      return ok({ tickers: q.get('tickers').split(',').filter((t) => data[t]).map((ticker) => {
        const [p, d] = data[ticker].bars.slice(-2);
        return { ticker, day: { c: d.c }, prevDay: { c: p.c }, updated: Date.parse(`${d.date}T19:00:00Z`) * 1e6 };
      }) });
    }
    if (path.startsWith('/v2/aggs/grouped/')) {
      const date = parts.at(-1);
      const results = Object.entries(data).flatMap(([T, x]) => {
        const b = x.bars.find((y) => y.date === date);
        return b ? [{ T, c: b.c }] : [];
      });
      return ok({ status: 'OK', resultsCount: results.length, results });
    }
    if (path.startsWith('/v2/aggs/ticker/')) {
      const [from, to] = parts.slice(-2);
      const earliest = subtractMonths(today, polygonYears * 12);
      if (from < earliest && !truncate) return denied;
      const rows = (data[parts[3]]?.bars ?? []).filter((b) => b.date >= from && b.date >= earliest && b.date <= to);
      return ok({ status: 'OK', results: rows.map(({ date, ...b }) => ({ t: Date.parse(`${date}T${date < '2026' ? '05' : '02'}:00:00Z`), ...b })) });
    }
    if (path === '/stocks/v1/dividends') {
      const rows = (data[q.get('ticker')]?.dividends ?? [])
        .filter((d) => d.date >= q.get('ex_dividend_date.gte') && d.date <= q.get('ex_dividend_date.lte'));
      // Two pages, with next_url on another host name as the real service may do.
      const second = q.get('cursor') === '2';
      const page = second ? rows.slice(5) : rows.slice(0, 5);
      const next = new URL(url);
      next.searchParams.set('cursor', '2');
      return ok({
        results: page.map((d) => ({ ex_dividend_date: d.date, cash_amount: d.amount, split_adjusted_cash_amount: d.amount, currency: 'USD' })),
        ...(!second && rows.length > 5 && { next_url: `https://other-host.invalid${next.pathname}${next.search}` }),
      });
    }
    return [404, {}];
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://mock');
    requests.push(url.pathname + url.search);
    const [status, body] = answer(url, req.headers);
    setTimeout(() => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    }, delayMs);
  });

  return {
    requests,
    data,
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      return `http://127.0.0.1:${server.address().port}`;
    },
    stop() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
