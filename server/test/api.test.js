// Runs the real API over HTTP against simulated providers.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createMarketData } from '../src/services/marketData.js';
import { normalizeTicker } from '../src/lib/symbols.js';
import { createMockUpstream } from '../demo/mockUpstream.js';

const cleanups = [];
after(() => Promise.all(cleanups.map((f) => f())));

// Friday 26 June 2026, 11:00 in New York.
const NOW = Date.parse('2026-06-26T15:00:00Z');

async function setup(mockOptions = {}, overrides = {}, at = NOW) {
  const mock = createMockUpstream({ today: '2026-06-26', ...mockOptions });
  const url = await mock.start();
  const config = {
    demo: false, cacheDir: null, callsPerMinute: 0,
    polygonKey: 'demo', polygonBaseUrl: url,
    fmpKey: 'demo', fmpBaseUrl: `${url}/fmp`,
    alpacaKeyId: '', alpacaSecretKey: '', alpacaBaseUrl: `${url}/alpaca`,
    secContactEmail: 'test@example.com', secBaseUrl: `${url}/sec`,
    ...overrides,
  };
  const app = createApp(createMarketData(config, { now: () => at, retryMs: 1 }), config);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  cleanups.push(() => mock.stop(), () => { server.closeAllConnections(); server.close(); });
  const get = async (path) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`);
    const text = await res.text();
    return { status: res.status, text, body: JSON.parse(text) };
  };
  return { get, mock };
}
const period = (body, id) => body.returns.find((r) => r.period === id);
const close = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} is not ${b}`);

test('free plan: watchlist prices come from two end-of-day calls', async () => {
  const { get, mock } = await setup();
  const { body } = await get('/quotes?tickers=NVLA,BRDX,ZZZZ');
  const [previous, last] = mock.data.NVLA.bars.slice(-2);
  assert.equal(body.quotes.NVLA.price, last.c);
  close(body.quotes.NVLA.change, last.c - previous.c);
  close(body.quotes.NVLA.changePct, last.c / previous.c - 1);
  assert.equal(body.quotes.NVLA.live, false);
  assert.deepEqual(body.missing, ['ZZZZ']);
  assert.equal(mock.requests.filter((r) => r.includes('/grouped/')).length, 2);
});

test('paid plan: watchlist prices come from one snapshot', async () => {
  const { get, mock } = await setup({ snapshots: true });
  const { body } = await get('/quotes?tickers=NVLA,BRDX');
  assert.equal(body.quotes.NVLA.live, true);
  assert.equal(mock.requests.length, 1);
});

const ALPACA = { alpacaKeyId: 'demo', alpacaSecretKey: 'demo' };
const snapshot = (price, time, daily, previous) => ({
  latestTrade: { p: price, t: time },
  dailyBar: { c: daily[1], t: `${daily[0]}T04:00:00Z` }, prevDailyBar: { c: previous[1], t: `${previous[0]}T04:00:00Z` },
});

test('live: price from the latest trade, change from the official close', async () => {
  const { get, mock } = await setup({ live: {
    NVLA: snapshot(200, '2026-06-26T14:59:58Z', ['2026-06-26', 200], ['2026-06-25', 1]),
  } }, ALPACA);
  const { body } = await get('/quotes?tickers=NVLA,BRDX,ZZZZ');
  const official = mock.data.NVLA.bars.at(-1);
  assert.equal(official.date, '2026-06-25');
  assert.equal(body.quotes.NVLA.live, true);
  assert.equal(body.quotes.NVLA.date, '2026-06-26');
  close(body.quotes.NVLA.change, 200 - official.c);
  assert.equal(body.quotes.BRDX.live, false); // no trade yet: last close
  assert.equal(body.refreshMs, 5000);
  assert.equal(mock.requests.filter((r) => r.startsWith('/alpaca')).length, 1);
  assert.ok(!mock.requests.find((r) => r.startsWith('/alpaca')).includes('ZZZZ'));
});

test('live: an old trade never replaces the official close', async () => {
  const { get, mock } = await setup({ live: {
    NVLA: snapshot(1, '2026-06-25T19:59:00Z', ['2026-06-25', 1], ['2026-06-24', 1]),
  } }, ALPACA);
  const { body } = await get('/quotes?tickers=NVLA');
  assert.equal(body.quotes.NVLA.price, mock.data.NVLA.bars.at(-1).c);
  assert.equal(body.quotes.NVLA.live, false);
});

test('live: if the official close is a day late, change still covers one day', async () => {
  // Official data ends Thursday 25 June; it is now Monday 29 June.
  const { get } = await setup({ live: {
    NVLA: snapshot(210, '2026-06-29T14:59:00Z', ['2026-06-29', 210], ['2026-06-26', 200]),
  } }, ALPACA, Date.parse('2026-06-29T15:00:00Z'));
  close((await get('/quotes?tickers=NVLA')).body.quotes.NVLA.change, 10);
});

test('live: a failure falls back to closing prices and says so', async () => {
  for (const [live, text] of [[() => [403, {}], /rejected/], [() => [500, {}], /unavailable/]]) {
    const { get } = await setup({ live }, ALPACA);
    const { body } = await get('/quotes?tickers=NVLA');
    assert.equal(body.quotes.NVLA.live, false);
    assert.match(body.notice, text);
    assert.equal(body.refreshMs, 60000);
  }
});

test('full history: total return includes dividends across pages', async () => {
  const { get, mock } = await setup();
  const { body } = await get('/history/HRBR');
  assert.equal(body.source, 'Polygon');
  assert.equal(body.dividendAdjusted, true);
  assert.ok(period(body, '5Y').total > period(body, '5Y').price);
  assert.ok(mock.requests.some((r) => r.includes('cursor=2')));

  // Independent check: buy one share five years ago and reinvest each dividend.
  const { bars, dividends } = mock.data.HRBR;
  const start = bars.findLast((b) => b.date <= '2021-06-25');
  let shares = 1;
  for (const d of dividends.filter((x) => x.date > start.date)) {
    const before = bars.findLast((b) => b.date < d.date).c;
    shares /= 1 - d.amount / before;
  }
  close(period(body, '5Y').total, (shares * bars.at(-1).c) / start.c - 1);
});

test('bars keep their session date whichever UTC hour Polygon stamps', async () => {
  const { get, mock } = await setup();
  const { body } = await get('/history/HRBR');
  const expected = mock.data.HRBR.bars.slice(-300).map((b) => b.date);
  assert.deepEqual(body.bars.slice(-300).map((b) => b.date), expected);
});

test('short Polygon plan: the whole series comes from FMP instead', async () => {
  const { get } = await setup({ polygonYears: 2 });
  const { body } = await get('/history/HRBR');
  const full = await (await setup()).get('/history/HRBR');
  assert.equal(body.source, 'FMP');
  close(period(body, '5Y').total, period(full.body, '5Y').total, 1e-6);
});

test('free plan: one discarded Polygon call at most, then FMP goes first', async () => {
  const { get, mock } = await setup({ polygonYears: 2, truncate: true });
  for (const ticker of ['HRBR', 'NVLA', 'CDRP']) {
    assert.equal((await get(`/history/${ticker}`)).body.source, 'FMP');
  }
  assert.equal(mock.requests.filter((r) => !r.startsWith('/fmp/')).length, 1);
});

test('free plan: Polygon still serves a stock FMP does not cover', async () => {
  const { get } = await setup({
    polygonYears: 2, truncate: true,
    fmp: (endpoint, symbol) => (symbol === 'NVLA' ? [402, {}] : undefined),
  });
  await get('/history/HRBR');
  const { body } = await get('/history/NVLA');
  assert.equal(body.source, 'Polygon');
  assert.equal(body.dividendAdjusted, true);
  assert.equal(period(body, '3Y').total, null);
  assert.equal(typeof period(body, '1Y').total, 'number');
});

test('short Polygon plan without FMP: long periods are blank, short ones work', async () => {
  const { get } = await setup({ polygonYears: 2 }, { fmpKey: '' });
  const { body } = await get('/history/HRBR');
  assert.equal(period(body, '3Y').total, null);
  assert.equal(typeof period(body, '1Y').total, 'number');
});

test('ratios come from FMP; losses and funds show none, with a reason', async () => {
  const { get } = await setup();
  const stock = (await get('/fundamentals/NVLA')).body;
  assert.deepEqual([stock.pe, stock.pb, stock.source], [31.4, 9.8, 'FMP']);
  const loss = (await get('/fundamentals/LUMN8')).body;
  assert.deepEqual([loss.pe, loss.pb], [null, 2.7]);
  assert.match(loss.note, /^No P\/E \(.*negative/);
  const fund = (await get('/fundamentals/BRDX')).body;
  assert.equal(fund.pe, null);
  assert.match(fund.note, /funds/);
});

test('ratios fall back to SEC filings when FMP refuses or is over quota', async () => {
  for (const reply of [[402, {}], [200, { 'Error Message': 'Limit Reach.' }]]) {
    const { get, mock } = await setup({ fmp: () => reply });
    const { body } = await get('/fundamentals/NVLA');
    assert.equal(body.source, 'SEC filings');
    assert.equal(body.name, 'Novella Systems Inc.');
    close(body.pe, (2.1e9 * mock.data.NVLA.bars.at(-1).c) / 5e9);
  }
});

test('research: every section is filled for a covered stock', async () => {
  const { get } = await setup();
  const { body } = await get('/research/NVLA');
  assert.equal(body.drivers.length, 3);
  assert.ok(body.valuation.length >= 3 && body.risks.length && body.catalysts.length);
  assert.ok(body.analysts.count > 0 && body.analysts.targets.median > 0);
});

test('research: uncovered stocks and funds leave sections empty', async () => {
  const { get } = await setup({ fmp: (e) => (/^(profile|historical)/.test(e) ? undefined : [402, {}]) });
  const stock = (await get('/research/NVLA')).body;
  assert.equal(stock.covered, false);
  assert.equal(stock.analysts, null);
  assert.deepEqual(stock.drivers, []);
  assert.ok(stock.valuation.length); // SEC ratios still apply
  const fund = (await get('/research/BRDX')).body;
  assert.deepEqual([fund.analysts, fund.valuation, fund.catalysts], [null, [], []]);
  assert.ok(fund.drivers.length && fund.risks.length);
});

test('research: going over quota is an error, not a saved blank', async () => {
  let limited = true;
  const { get } = await setup({ fmp: (e) => (limited && e === 'earnings' ? [200, { 'Error Message': 'Limit Reach.' }] : undefined) });
  assert.equal((await get('/research/NVLA')).body.code, 'RATE_LIMITED');
  limited = false;
  assert.equal((await get('/research/NVLA')).status, 200);
});

test('history: prices from an earlier owner of the ticker are dropped', async () => {
  const run = async (listed, back = '2026-03-02') => {
    const { get, mock } = await setup({ listDates: { NVLA: listed } });
    const { bars } = mock.data.NVLA;
    bars.splice(0, bars.length, ...bars.filter((b) => b.date < '2026-01-15' || b.date >= back));
    return (await get('/history/NVLA')).body;
  };
  const reused = await run('2026-03-02');
  assert.equal(reused.bars[0].date, '2026-03-02');
  assert.equal(period(reused, 'YTD').price, null);
  assert.equal(typeof period(reused, '1M').price, 'number');
  // An established company can move to a used ticker: a long gap is enough.
  assert.equal((await run('2010-01-04')).bars[0].date, '2026-03-02');
  // A shorter gap in a company listed long ago is a trading halt: keep it all.
  assert.ok((await run('2010-01-04', '2026-02-02')).bars[0].date < '2022-01-01');
});

test('indexes: quote, history and returns, without P/E or research', async () => {
  const { get, mock } = await setup();
  const { quotes } = (await get('/quotes?tickers=%5ESPX,NVLA')).body;
  const [before, last] = mock.data.BRDX.bars.slice(-2);
  close(quotes['^SPX'].changePct, last.c / before.c - 1);
  assert.ok(quotes.NVLA.price > 0);
  const history = (await get('/history/%5ESPX')).body;
  assert.equal(history.dividendAdjusted, false);
  assert.equal(typeof period(history, '5Y').annualized, 'number');
  assert.equal((await get('/fundamentals/%5EDJI')).body.type, 'INDEX');
  assert.equal((await get('/research/%5EDJI')).status, 404);
  assert.equal((await get('/quotes?tickers=%5EFAKE')).status, 400);
});

test('indexes: a failure does not block stock prices', async () => {
  const { get } = await setup({}, { fmpKey: '' });
  const { body } = await get('/quotes?tickers=%5ESPX,NVLA');
  assert.ok(body.quotes.NVLA.price > 0);
  assert.deepEqual(body.missing, ['^SPX']);
});

test('market: lists every security with name, kind and change', async () => {
  const { get, mock } = await setup();
  const { body } = await get('/market');
  assert.equal(body.namesReady, true);
  assert.equal(body.rows.length, Object.keys(mock.data).length);
  const [, name, kind, price, move] = body.rows.find((r) => r[0] === 'BRDX');
  const [before, last] = mock.data.BRDX.bars.slice(-2);
  assert.deepEqual([name, kind, price], ['Broad Market 500 ETF', 'ETF', last.c]);
  close(move, last.c / before.c - 1);
});

test('symbols: preferred shares keep their case, ordinary ones do not', () => {
  assert.equal(normalizeTicker('BACpL'), 'BACpL');
  assert.equal(normalizeTicker('aapl'), 'AAPL');
  assert.equal(normalizeTicker('brk-b'), 'BRK.B');
  assert.equal(normalizeTicker('NE.WS.A'), 'NE.WS.A');
  assert.equal(normalizeTicker('^spx'), '^SPX');
  assert.equal(normalizeTicker('../etc'), null);
});

test('bad requests and a bad key give clear errors that never contain a key', async () => {
  const { get } = await setup({}, { polygonKey: 'super-secret', fmpKey: '' });
  assert.equal((await get('/history/..%2Fetc')).status, 400);
  const res = await get('/history/NVLA');
  assert.equal(res.status, 502);
  assert.equal(res.body.code, 'BAD_KEY');
  assert.ok(!res.text.includes('super-secret'));
  assert.ok(!(await get('/status')).text.includes('super-secret'));
});

test('simultaneous requests for one ticker share a single load', async () => {
  const { get, mock } = await setup();
  await Promise.all([get('/history/NVLA'), get('/history/NVLA'), get('/history/NVLA')]);
  assert.equal(mock.requests.filter((r) => r.includes('/v2/aggs/ticker/')).length, 1);
});
