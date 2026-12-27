// The only file that knows about data providers. To swap one, rewrite the
// matching section below; `createMarketData` must keep returning the same shapes.
//
//   Polygon.io (Massive)     search, prices, history, dividends
//   Financial Modeling Prep  company profile, P/E, P/B, analyst data, long history
//   Alpaca                   live prices while the market is open (optional)
//   SEC EDGAR                backup for P/E and P/B, from filed statements

import { createCache } from '../lib/cache.js';
import { createRateLimiter } from '../lib/rateLimiter.js';
import { ApiError, getJson } from '../lib/http.js';
import { addDays, daysBetween, isWeekend, newYorkTime, subtractMonths } from '../lib/dates.js';
import { addAdjustedClose, splitAdjustDividends } from '../lib/adjust.js';
import { calculateReturns } from '../lib/returns.js';
import { buildResearch } from '../lib/research.js';
import { INDEXES } from '../lib/symbols.js';
import { comparePeriods, extractStatements, ratiosFrom } from '../lib/fundamentals.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const isPlanGap = (error) => error.code === 'NOT_IN_PLAN' || error.code === 'NOT_FOUND';
const positive = (value) => (Number.isFinite(value) && value > 0 ? value : null);

export function createMarketData(config, { now = Date.now, retryMs = 1000 } = {}) {
  const cached = createCache({ dir: config.cacheDir, now });
  const today = () => newYorkTime(now()).date;

  // ---------------------------------------------------------------- Polygon

  const polygonLimit = createRateLimiter({ limit: config.callsPerMinute });

  function polygon(pathAndQuery, { urgent = false } = {}) {
    if (!config.polygonKey) {
      throw new ApiError(503, 'NO_KEY', 'POLYGON_API_KEY is not set. Add it to .env and restart.');
    }
    return getJson(config.polygonBaseUrl + pathAndQuery, {
      name: 'Polygon',
      // Sent as a header so the key never appears in a URL or a log.
      headers: { Authorization: `Bearer ${config.polygonKey}` },
      beforeAttempt: () => polygonLimit.take({ urgent }),
      retryMs,
    });
  }

  /** Follow next_url, but only its path: the key goes to the configured host only. */
  async function polygonAll(pathAndQuery, options) {
    const rows = [];
    let next = pathAndQuery;
    for (let page = 0; next; page++) {
      if (page === 20) throw new ApiError(502, 'UPSTREAM_ERROR', 'Polygon returned too many pages.');
      const body = await polygon(next, options);
      rows.push(...(body.results ?? []));
      next = null;
      if (body.next_url) {
        const url = new URL(body.next_url);
        next = url.pathname + url.search;
      }
    }
    return rows;
  }

  async function polygonSearch(query) {
    const params = new URLSearchParams({ search: query, market: 'stocks', active: 'true', limit: '50' });
    const body = await polygon(`/v3/reference/tickers?${params}`, { urgent: true });
    const upper = query.toUpperCase();
    const rank = (r) => (r.ticker === upper ? 0 : r.ticker.startsWith(upper) ? 1 : 2);
    return (body.results ?? [])
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 8)
      .map((r) => ({ ticker: r.ticker, name: r.name, type: r.type ?? null }));
  }

  const EXCHANGES = { XNYS: 'NYSE', XNAS: 'NASDAQ', ARCX: 'NYSE Arca', XASE: 'NYSE American', BATS: 'Cboe BZX' };

  async function polygonProfile(ticker) {
    const { results: r } = await polygon(`/v3/reference/tickers/${encodeURIComponent(ticker)}`);
    return {
      name: r.name,
      type: ['ETF', 'ETV', 'ETN', 'ETS', 'FUND'].includes(r.type) ? 'ETF' : r.type?.startsWith('ADR') ? 'ADR' : 'STOCK',
      exchange: EXCHANGES[r.primary_exchange] ?? r.primary_exchange ?? null,
      sector: r.sic_description ?? null,
      cik: r.cik ?? null,
      marketCap: positive(r.market_cap),
    };
  }

  const kindOf = (type) => (['ETF', 'ETV', 'ETN', 'ETS', 'FUND'].includes(type) ? 'ETF'
    : ['CS', 'ADRC', 'OS', 'GDR', 'NYRS'].includes(type) ? 'STOCK' : 'OTHER');

  /** Every active US-listed security: { AAPL: [name, kind] }. About 13 calls. */
  function polygonDirectory() {
    return cached('directory', { ttl: 7 * DAY, disk: true }, async () => {
      const rows = await polygonAll('/v3/reference/tickers?market=stocks&active=true&limit=1000&sort=ticker&order=asc');
      return Object.fromEntries(rows.map((r) => [r.ticker, [r.name ?? null, kindOf(r.type)]]));
    });
  }

  /** Current prices. Null when the plan has no snapshots (the free plan). */
  async function polygonSnapshot(tickers) {
    try {
      const body = await polygon(
        `/v2/snapshot/locale/us/markets/stocks/tickers?tickers=${encodeURIComponent(tickers.join(','))}`,
        { urgent: true },
      );
      const quotes = {};
      for (const s of body.tickers ?? []) {
        // Before the open the day bar is empty: use the last full session instead.
        if (!(s.day?.c > 0) || !(s.prevDay?.c > 0)) continue;
        quotes[s.ticker] = {
          price: s.day.c,
          previousClose: s.prevDay.c,
          date: s.updated ? newYorkTime(s.updated / 1e6).date : today(),
          live: true,
        };
      }
      return quotes;
    } catch (error) {
      if (error.code === 'NOT_IN_PLAN') return null;
      throw error;
    }
  }

  /** Every US close for one date in one call. Null if there was no session. */
  function polygonCloses(date) {
    const recent = daysBetween(date, today()) <= 1;
    return cached(
      `closes:${date}`,
      { disk: true, ttl: (closes) => (closes && !recent ? 12 * HOUR : closes ? HOUR : recent ? 20 * MINUTE : DAY) },
      async () => {
        try {
          const body = await polygon(
            `/v2/aggs/grouped/locale/us/market/stocks/${date}?adjusted=true`, { urgent: true });
          if (!body.results?.length) return null;
          return Object.fromEntries(body.results.map((r) => [r.T, r.c]));
        } catch (error) {
          // The free plan refuses the current day until its data is final.
          if (error.code === 'NOT_IN_PLAN' && recent) return null;
          throw error;
        }
      },
    );
  }

  async function lastTwoSessions() {
    const clock = newYorkTime(now());
    let date = clock.minutes >= 16 * 60 + 15 ? clock.date : addDays(clock.date, -1);
    const sessions = [];
    for (let tries = 0; sessions.length < 2 && tries < 10; date = addDays(date, -1), tries++) {
      if (isWeekend(date)) continue;
      const closes = await polygonCloses(date);
      if (closes) sessions.push({ date, closes });
    }
    if (sessions.length < 2) throw new ApiError(502, 'NO_DATA', 'Polygon returned no recent closing prices.');
    return sessions;
  }

  // Plans differ in how far back they go, and refuse a request that starts too
  // early. Try the full window first and remember which one works.
  const windows = [
    (d) => addDays(subtractMonths(d, 60), -14), // room for a holiday at the 5Y mark
    (d) => subtractMonths(d, 60),
    (d) => addDays(subtractMonths(d, 24), 3),
  ];
  let firstWindow = 0;

  async function polygonBars(ticker) {
    const symbol = encodeURIComponent(ticker);
    const end = today();
    let rows;
    for (let i = firstWindow; ; i++) {
      try {
        rows = await polygonAll(
          `/v2/aggs/ticker/${symbol}/range/1/day/${windows[i](end)}/${end}?adjusted=true&sort=asc&limit=50000`,
          { urgent: true });
        firstWindow = i;
        break;
      } catch (error) {
        if (error.code !== 'NOT_IN_PLAN' || i === windows.length - 1) throw error;
      }
    }
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', `No price history found for ${ticker}.`);
    // Daily bars are stamped 02:00, 04:00 or 05:00 UTC on the session's own date.
    // Converting to New York time would move the 02:00 ones to the day before.
    return rows.map((r) => ({
      date: new Date(r.t).toISOString().slice(0, 10), open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v,
    }));
  }

  async function withPolygonDividends(ticker, bars) {
    try {
      const dividends = await polygonDividends(ticker, bars[0].date, bars.at(-1).date);
      return { bars: addAdjustedClose(bars, dividends), dividendAdjusted: true, source: 'Polygon' };
    } catch (error) {
      console.warn(`Dividends unavailable for ${ticker}: ${error.message}`);
      return { bars: addAdjustedClose(bars, []), dividendAdjusted: false, source: 'Polygon' };
    }
  }

  async function polygonDividends(ticker, from, to) {
    const symbol = encodeURIComponent(ticker);
    const range = `ticker=${symbol}&ex_dividend_date.gte=${from}&ex_dividend_date.lte=${to}&limit=1000`;
    const urgent = { urgent: true };
    const usd = (rows) => {
      if (rows.some((r) => r.currency && r.currency.toUpperCase() !== 'USD')) {
        throw new ApiError(502, 'UPSTREAM_ERROR', 'dividends are paid in another currency');
      }
      return rows;
    };
    try {
      const rows = usd(await polygonAll(`/stocks/v1/dividends?${range}`, urgent));
      if (rows.every((r) => Number.isFinite(r.split_adjusted_cash_amount))) {
        return rows.map((r) => ({ exDate: r.ex_dividend_date, amount: r.split_adjusted_cash_amount }));
      }
    } catch (error) {
      if (!isPlanGap(error)) throw error;
    }
    // Older endpoints: amounts as paid, so restate them for later splits.
    const dividends = usd(await polygonAll(`/v3/reference/dividends?${range}`, urgent));
    if (!dividends.length) return [];
    const splits = await polygonAll(
      `/v3/reference/splits?ticker=${symbol}&execution_date.gte=${from}&execution_date.lte=${to}&limit=1000`, urgent);
    return splitAdjustDividends(
      dividends.map((d) => ({ exDate: d.ex_dividend_date, amount: d.cash_amount })),
      splits.map((s) => ({ date: s.execution_date, from: s.split_from, to: s.split_to })),
    );
  }

  // ------------------------------------------------ Financial Modeling Prep

  async function fmp(endpoint, params) {
    const body = await getJson(`${config.fmpBaseUrl}/${endpoint}?${new URLSearchParams(params)}`, {
      name: 'Financial Modeling Prep',
      headers: { apikey: config.fmpKey },
      retryMs,
    });
    // FMP can report a used-up quota with a normal status code.
    if (!Array.isArray(body)) {
      const limited = /limit/i.test(body?.['Error Message'] ?? '');
      throw new ApiError(503, limited ? 'RATE_LIMITED' : 'UPSTREAM_ERROR', limited
        ? 'Financial Modeling Prep daily call limit reached.'
        : 'Financial Modeling Prep returned an unexpected response.');
    }
    if (!body.length) throw new ApiError(404, 'NOT_FOUND', 'Financial Modeling Prep has no data for this symbol.');
    return body;
  }

  const fmpSymbol = (ticker) => ticker.replace('.', '-'); // BRK.B is BRK-B here

  async function fmpProfile(ticker) {
    const [r] = await fmp('profile', { symbol: fmpSymbol(ticker) });
    if (!r.companyName) throw new ApiError(502, 'UPSTREAM_ERROR', 'Incomplete company profile.');
    return {
      name: r.companyName,
      type: r.isEtf || r.isFund ? 'ETF' : r.isAdr ? 'ADR' : 'STOCK',
      exchange: r.exchange ?? null,
      sector: r.sector || null,
      cik: r.cik ?? null,
      marketCap: positive(r.marketCap ?? r.mktCap),
      beta: r.beta ?? null,
      about: r.description || null,
    };
  }

  async function fmpRatios(ticker) {
    const [r] = await fmp('ratios-ttm', { symbol: fmpSymbol(ticker) });
    if (r.priceToEarningsRatioTTM === undefined || r.priceToBookRatioTTM === undefined) {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Financial Modeling Prep response is missing the ratios.');
    }
    return {
      pe: positive(r.priceToEarningsRatioTTM),
      pb: positive(r.priceToBookRatioTTM),
      source: 'FMP',
      asOf: today(),
    };
  }

  /** Research inputs. A part the plan does not include comes back empty. */
  async function fmpResearch(ticker) {
    const symbol = fmpSymbol(ticker);
    let refused = 0;
    const part = async (endpoint, params, shape, empty) => {
      try {
        return shape(await fmp(endpoint, { symbol, ...params }));
      } catch (error) {
        if (!isPlanGap(error)) throw error; // over quota or offline: do not cache a gap
        if (error.code === 'NOT_IN_PLAN') refused += 1;
        return empty;
      }
    };
    const year = { period: 'annual', limit: 5 };
    const newestFirst = (rows) => rows.sort((a, b) => (a.date < b.date ? 1 : -1));
    const [grades, targets, estimates, annual, ratioHistory, current, segments, earnings] = await Promise.all([
      part('grades-consensus', {}, ([r]) => r, null),
      part('price-target-consensus', {}, ([r]) => (r.targetMedian > 0
        ? { low: r.targetLow, median: r.targetMedian, high: r.targetHigh } : null), null),
      part('analyst-estimates', { period: 'annual', limit: 10 }, (rows) => newestFirst(rows).reverse()
        .map((r) => ({ date: r.date, eps: r.epsAvg, revenue: r.revenueAvg })), []),
      part('income-statement', year, (rows) => newestFirst(rows).map((r) => ({
        date: r.date, currency: r.reportedCurrency, revenue: r.revenue, operatingIncome: r.operatingIncome,
        netIncome: r.netIncome, eps: r.epsDiluted, shares: r.weightedAverageShsOutDil,
      })), []),
      part('ratios', year, (rows) => rows.map((r) => ({ date: r.date, pe: r.priceToEarningsRatio, pb: r.priceToBookRatio })), []),
      part('ratios-ttm', {}, ([r]) => ({
        fcfYield: r.priceToFreeCashFlowRatioTTM ? 1 / r.priceToFreeCashFlowRatioTTM : null,
        debtToEquity: r.debtToEquityRatioTTM,
        interestCoverage: positive(r.interestCoverageRatioTTM), // FMP uses 0 for "not reported"
        currentRatio: r.currentRatioTTM,
      }), {}),
      part('revenue-product-segmentation', {}, (rows) => newestFirst(rows).slice(0, 2)
        .map((r) => ({ date: r.date, data: r.data })), []),
      part('earnings', { limit: 5 }, (rows) => newestFirst(rows)
        .map((r) => ({ date: r.date, epsActual: r.epsActual, epsEstimated: r.epsEstimated })), []),
    ]);
    return { covered: refused < 4, grades, targets, estimates, annual, ratioHistory, current, segments, earnings };
  }

  async function fmpHistory(ticker) {
    const end = today();
    const params = { symbol: fmpSymbol(ticker), from: windows[0](end), to: end };
    const [prices, adjusted] = await Promise.all([
      fmp('historical-price-eod/full', params),
      fmp('historical-price-eod/dividend-adjusted', params),
    ]);
    const adjClose = new Map(adjusted.map((r) => [r.date, r.adjClose]));
    const bars = prices
      .filter((r) => r.close > 0 && adjClose.get(r.date) > 0)
      .map((r) => ({
        date: r.date, open: r.open, high: r.high, low: r.low, close: r.close,
        volume: r.volume, adjClose: adjClose.get(r.date),
      }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    if (bars.length < prices.length * 0.98) {
      throw new ApiError(502, 'UPSTREAM_ERROR', 'Financial Modeling Prep history is incomplete.');
    }
    return { bars, dividendAdjusted: true, source: 'FMP' };
  }

  // FMP's free plan allows about 250 calls a day, so refresh indexes sparingly.
  const indexesOpen = () => {
    const { date, minutes } = newYorkTime(now());
    return !isWeekend(date) && minutes >= 9 * 60 + 30 && minutes < 16 * 60 + 30;
  };
  function fmpIndexQuote(ticker) {
    return cached(`index:${ticker}`, { ttl: indexesOpen() ? 30 * MINUTE : 6 * HOUR, disk: true }, async () => {
      const [r] = await fmp('quote', { symbol: INDEXES[ticker].fmp });
      const at = r.timestamp * 1000;
      return { price: r.price, previousClose: r.previousClose, date: newYorkTime(at).date, live: false };
    });
  }

  async function fmpIndexHistory(ticker) {
    const end = today();
    const rows = await fmp('historical-price-eod/full', { symbol: INDEXES[ticker].fmp, from: windows[0](end), to: end });
    const bars = rows
      .filter((r) => r.close > 0)
      .map((r) => ({ date: r.date, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume, adjClose: r.close }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    return { bars, dividendAdjusted: false, source: 'FMP' };
  }

  // ----------------------------------------------------------------- Alpaca

  /**
   * Latest trades, all symbols in one call. The free plan covers the IEX exchange
   * only: real trades, but a small share of the market, so the change is measured
   * from the official close, not from IEX's own.
   */
  async function alpacaTrades(tickers) {
    const params = new URLSearchParams({ symbols: tickers.join(','), feed: 'iex' });
    const body = await getJson(`${config.alpacaBaseUrl}/v2/stocks/snapshots?${params}`, {
      name: 'Alpaca',
      headers: { 'APCA-API-KEY-ID': config.alpacaKeyId, 'APCA-API-SECRET-KEY': config.alpacaSecretKey },
      retryMs,
      timeoutMs: 5_000,
    });
    const trades = {};
    for (const [ticker, s] of Object.entries(body.snapshots ?? body)) {
      if (!(s?.latestTrade?.p > 0)) continue;
      trades[ticker] = {
        price: s.latestTrade.p,
        time: s.latestTrade.t,
        date: newYorkTime(Date.parse(s.latestTrade.t)).date,
        closes: [s.dailyBar, s.prevDailyBar].filter((b) => b?.c > 0).map((b) => ({ date: b.t.slice(0, 10), close: b.c })),
      };
    }
    return trades;
  }

  // -------------------------------------------------------------- SEC EDGAR

  function secStatements(profile) {
    if (!config.secContactEmail || !profile.cik || profile.type !== 'STOCK') return null;
    const cik = String(profile.cik).padStart(10, '0');
    return cached(`sec:${cik}`, { ttl: 12 * HOUR, disk: true }, async () => {
      const facts = await getJson(`${config.secBaseUrl}/api/xbrl/companyfacts/CIK${cik}.json`, {
        name: 'SEC EDGAR',
        headers: { 'User-Agent': `stock-terminal ${config.secContactEmail}` },
        retryMs,
      });
      return { ...extractStatements(facts, today()), periods: comparePeriods(facts, today()) };
    });
  }

  async function secRatios(profile, ticker) {
    const statements = profile.marketCap ? await secStatements(profile) : null;
    if (!statements?.netIncome && !statements?.equity) return null;
    const [{ closes }] = await lastTwoSessions();
    return {
      ...ratiosFrom(statements, profile.marketCap, closes[ticker]),
      source: 'SEC filings',
      asOf: statements.netIncome?.end ?? statements.equity.end,
    };
  }

  // ------------------------------------------------- What the app calls

  function search(query) {
    const q = query.trim();
    if (!q) return Promise.resolve([]);
    return cached(`search:${q.toLowerCase()}`, { ttl: DAY }, () => polygonSearch(q));
  }

  let snapshotsAllowed = true;

  // Extended US trading hours. Outside them there is nothing new to fetch.
  const marketAwake = () => {
    const { date, minutes } = newYorkTime(now());
    return !isWeekend(date) && minutes >= 4 * 60 && minutes < 20 * 60;
  };

  /**
   * { quotes: { AAPL: { price, change, changePct, date, live, time } }, missing,
   *   refreshMs, notice }. `date` is the session the price belongs to; `time` is
   * when a live price traded; `notice` says why live prices are absent.
   */
  async function getQuotes(tickers) {
    const everything = [...new Set(tickers)].sort();
    const list = everything.filter((t) => !INDEXES[t]);
    const found = {};
    let notice = null;
    if (config.fmpKey) {
      await Promise.all(everything.filter((t) => INDEXES[t]).map(async (t) => {
        try {
          found[t] = await fmpIndexQuote(t);
        } catch (error) {
          console.warn(`Index ${t}: ${error.message}`); // must not block the other prices
        }
      }));
    }
    let live = false;

    if (list.length && !config.alpacaKeyId && snapshotsAllowed) {
      const snapshot = await cached(`snapshot:${list}`, { ttl: 20_000 }, () => polygonSnapshot(list));
      snapshotsAllowed = snapshot !== null; // a refusal costs a call: ask once
      Object.assign(found, snapshot);
    }

    if (list.some((t) => !found[t])) {
      const [last, previous] = await lastTwoSessions();
      for (const t of list) {
        if (!found[t] && last.closes[t] > 0) {
          found[t] = { price: last.closes[t], previousClose: previous.closes[t] ?? null, date: last.date, live: false };
        }
      }
      // Only symbols known to trade: one bad symbol can fail the whole request.
      const known = list.filter((t) => found[t]);
      if (config.alpacaKeyId && known.length) {
        try {
          const trades = await cached(`live:${known}`, { ttl: marketAwake() ? 4_000 : MINUTE }, () => alpacaTrades(known));
          live = true;
          for (const t of known) {
            const trade = trades[t];
            // Once a session's official close is out, it replaces the live price.
            if (!trade || trade.date <= last.date) continue;
            const newerClose = trade.closes.find((c) => c.date < trade.date && c.date > last.date);
            found[t] = {
              price: trade.price, previousClose: newerClose?.close ?? last.closes[t], date: trade.date, live: true, time: trade.time,
            };
          }
        } catch (error) {
          console.warn(`Live prices: ${error.message}`);
          notice = ['BAD_KEY', 'NOT_IN_PLAN'].includes(error.code)
            ? 'Alpaca rejected the live price keys, so these are closing prices. Check ALPACA_KEY_ID and ALPACA_SECRET_KEY.'
            : 'Live prices are unavailable right now, so these are closing prices.';
        }
      }
    }

    const quotes = {};
    for (const [t, { previousClose, ...q }] of Object.entries(found)) {
      quotes[t] = {
        ...q,
        change: previousClose ? q.price - previousClose : null,
        changePct: previousClose ? q.price / previousClose - 1 : null,
      };
    }
    return {
      quotes,
      missing: everything.filter((t) => !quotes[t]),
      refreshMs: live && marketAwake() ? 5_000 : MINUTE,
      notice,
    };
  }

  function getProfile(ticker) {
    return cached(`profile:${ticker}`, { ttl: DAY, disk: true }, async () => {
      if (config.fmpKey) {
        try {
          return await fmpProfile(ticker);
        } catch (error) {
          if (!isPlanGap(error)) console.warn(`FMP profile for ${ticker}: ${error.message}`);
        }
      }
      return polygonProfile(ticker);
    });
  }

  /** Name, type, market cap, P/E and P/B. `note` explains an absent ratio. */
  async function getFundamentals(ticker) {
    if (INDEXES[ticker]) {
      return { name: INDEXES[ticker].name, type: 'INDEX', exchange: null, sector: null, marketCap: null, pe: null, pb: null, source: null, asOf: null, note: 'P/E and P/B are not available for indexes' };
    }
    const profile = await getProfile(ticker);
    const { cik, beta, about, ...result } = profile;
    if (profile.type === 'ETF') {
      return { ...result, pe: null, pb: null, source: null, asOf: null, note: 'P/E and P/B do not apply to funds' };
    }
    const ratios = await cached(`ratios:${ticker}`, { ttl: (v) => (v ? 12 * HOUR : 30 * MINUTE), disk: true }, async () => {
      const sources = [config.fmpKey && (() => fmpRatios(ticker)), () => secRatios(profile, ticker)].filter(Boolean);
      for (const load of sources) {
        try {
          const value = await load();
          if (value) return value;
        } catch (error) {
          if (!isPlanGap(error)) console.warn(`Ratios for ${ticker}: ${error.message}`);
        }
      }
      return null;
    });
    if (!ratios) {
      const note = config.fmpKey || config.secContactEmail
        ? 'No ratio data available for this stock'
        : 'Set FMP_API_KEY in .env to show ratios';
      return { ...result, pe: null, pb: null, source: null, asOf: null, note };
    }
    const absent = [ratios.pe === null && 'P/E (earnings figure', ratios.pb === null && 'P/B (book value'].filter(Boolean);
    const note = absent.length ? `No ${absent.map((x) => `${x} is negative or unavailable)`).join(' or ')}` : null;
    return { ...result, ...ratios, note };
  }

  // True once Polygon has returned less history than FMP holds. From then on FMP
  // goes first, so charts do not wait on calls whose result would be discarded.
  let polygonIsShort = false;

  async function tryFmpHistory(ticker) {
    if (!config.fmpKey) return null;
    try {
      return await fmpHistory(ticker);
    } catch (error) {
      if (!isPlanGap(error)) console.warn(`FMP history for ${ticker}: ${error.message}`);
      return null;
    }
  }

  // Each series comes from one source: joining two could create a false jump.
  async function loadHistory(ticker) {
    if (INDEXES[ticker]) {
      if (!config.fmpKey) throw new ApiError(503, 'NO_KEY', 'Indexes need FMP_API_KEY in .env.');
      return fmpIndexHistory(ticker);
    }
    let backup = polygonIsShort ? await tryFmpHistory(ticker) : null;
    if (backup) return backup;

    let bars = null;
    let failure = null;
    try {
      bars = await polygonBars(ticker);
    } catch (error) {
      failure = error;
    }
    const wanted = subtractMonths(today(), 60);
    if (!polygonIsShort && (!bars || bars[0].date > wanted)) {
      backup = await tryFmpHistory(ticker);
      const longer = backup && bars && daysBetween(backup.bars[0].date, bars[0].date) > 10;
      if (longer) polygonIsShort = true;
      if (longer || (backup && !bars)) return backup;
    }
    if (!bars) throw failure;

    const history = await withPolygonDividends(ticker, bars);
    if (history.dividendAdjusted) return history;
    backup ??= await tryFmpHistory(ticker);
    return backup && daysBetween(backup.bars[0].date, bars[0].date) > -10 ? backup : history;
  }

  /** Daily bars (close and adjClose) with the returns calculated from them. */
  /**
   * Tickers get reused: SPCX was a fund before it was SpaceX, and providers return
   * both price histories joined together. A gap in trading is the sign of it, so
   * drop anything before the current company's listing date. A company that moved
   * to a used ticker keeps its old listing date, so a gap over 30 days always counts.
   */
  async function dropEarlierOwner(ticker, bars) {
    const gaps = bars.flatMap((b, i) => (i && daysBetween(bars[i - 1].date, b.date) > 10 ? [i] : []));
    if (!gaps.length) return bars;
    let listed = '';
    try {
      listed = (await polygon(`/v3/reference/tickers/${encodeURIComponent(ticker)}`)).results?.list_date ?? '';
    } catch (error) {
      console.warn(`Listing date for ${ticker}: ${error.message}`);
    }
    const start = gaps.findLast((i) => listed > bars[i - 1].date
      || daysBetween(bars[i - 1].date, bars[i].date) > 30);
    return start ? bars.slice(start) : bars;
  }

  function getHistory(ticker) {
    return cached(`history:${ticker}`, { ttl: HOUR, disk: true }, async () => {
      const history = await loadHistory(ticker);
      if (!INDEXES[ticker]) history.bars = await dropEarlierOwner(ticker, history.bars);
      return {
        ticker,
        ...history,
        asOf: history.bars.at(-1).date,
        returns: calculateReturns(history.bars),
      };
    });
  }

  /** Drivers, valuation, analyst ratings, risks and catalysts, each from data. */
  function getResearch(ticker) {
    if (INDEXES[ticker]) return Promise.reject(new ApiError(404, 'NOT_FOUND', 'Research covers stocks and funds, not indexes.'));
    return cached(`research:${ticker}`, { ttl: DAY, disk: true }, async () => {
      const [profile, fundamentals, history] = await Promise.all([
        getProfile(ticker), getFundamentals(ticker), getHistory(ticker),
      ]);
      const isFund = profile.type === 'ETF';
      const empty = { covered: isFund, grades: null, targets: null, estimates: [], annual: [], ratioHistory: [], current: {}, segments: [], earnings: [] };
      const { covered, ...data } = !isFund && config.fmpKey ? await fmpResearch(ticker) : empty;
      if (!data.annual.length) {
        try {
          data.annual = (await secStatements(profile))?.periods ?? [];
        } catch (error) {
          if (!isPlanGap(error)) throw error; // offline: do not cache a gap
        }
      }
      return {
        ticker,
        type: profile.type,
        about: profile.about ?? null,
        covered,
        asOf: history.asOf,
        ...buildResearch({
          ...data,
          current: { ...data.current, pe: fundamentals.pe, pb: fundamentals.pb },
          type: profile.type, sector: profile.sector, beta: profile.beta,
          currency: data.annual[0]?.currency ?? 'USD',
          price: history.bars.at(-1).close,
          bars: history.bars, returns: history.returns, today: today(),
        }),
      };
    });
  }

  let directory = null;
  let directoryLoading = null;

  /**
   * The last close of every US-listed security:
   * { date, namesReady, rows: [[ticker, name, kind, price, changePct]] }.
   * Names take a few minutes to arrive the first time on a free plan, so prices
   * are returned without waiting for them.
   */
  async function getMarket() {
    const [last, previous] = await lastTwoSessions();
    directoryLoading ??= polygonDirectory()
      .then((value) => { directory = value; })
      .catch((error) => { console.warn(`Security names: ${error.message}`); })
      .finally(() => { directoryLoading = null; });
    if (!directory) await Promise.race([directoryLoading, new Promise((r) => { setTimeout(r, 300); })]);
    const tickers = new Set([...Object.keys(directory ?? {}), ...Object.keys(last.closes)]);
    const rows = [...tickers].sort().map((t) => {
      const price = last.closes[t] ?? null;
      const before = previous.closes[t];
      const [name, kind] = directory?.[t] ?? [null, 'OTHER'];
      return [t, name, kind, price, price && before ? price / before - 1 : null];
    });
    return { date: last.date, namesReady: Boolean(directory), rows };
  }

  return { search, getMarket, getQuotes, getFundamentals, getHistory, getResearch };
}
