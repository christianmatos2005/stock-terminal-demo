// Saves real data from the running server for the standalone page. For personal
// use: data licences generally do not allow sharing it. Usage: SNAPSHOT_API=...
import { readFileSync, writeFileSync } from 'node:fs';

const base = process.env.SNAPSHOT_API ?? 'http://127.0.0.1:3001/api';
const tickers = (process.env.SNAPSHOT_TICKERS ?? 'AAPL,MSFT,NVDA,JPM,XOM,SPY,QQQ').split(',');
async function get(path) {
  const response = await fetch(base + path);
  const body = await response.json();
  if (!response.ok) throw new Error(`${path}: ${body.message}`);
  return body;
}

const { quotes } = await get(`/quotes?tickers=${tickers}`);
const data = {};
for (const t of tickers) {
  try {
    const history = await get(`/history/${t}`);
    data[t] = { quote: quotes[t], fundamentals: await get(`/fundamentals/${t}`), history, research: await get(`/research/${t}`) };
    history.bars = history.bars.map((b) => [b.date, b.open, b.high, b.low, b.close, Number(b.adjClose.toFixed(4)), b.volume]);
    console.log(`Saved ${t}`);
  } catch (error) {
    console.warn(`Skipped ${t}. ${error.message}`);
  }
}
const indexes = {};
for (const t of ['^SPX', '^IXIC', '^DJI']) {
  try {
    const path = encodeURIComponent(t);
    const history = await get(`/history/${path}`);
    history.bars = history.bars.map((b) => [b.date, b.open, b.high, b.low, b.close, b.close, b.volume]);
    const [before, last] = history.bars.slice(-2).map((b) => b[4]);
    indexes[t] = {
      quote: { price: last, change: last - before, changePct: last / before - 1, date: history.asOf, live: false },
      fundamentals: await get(`/fundamentals/${path}`),
      history,
    };
    console.log(`Saved ${t}`);
  } catch (error) {
    console.warn(`Skipped ${t}. ${error.message}`);
  }
}

// Every US security: { dates, rows: [[ticker, name, kind, closes]] }. Without
// SNAPSHOT_MARKET, a file in that form, only the last close is included.
let market;
if (process.env.SNAPSHOT_MARKET) market = JSON.parse(readFileSync(process.env.SNAPSHOT_MARKET, 'utf8'));
else {
  const { date, rows } = await get('/market');
  market = { dates: [date], rows: rows.map(([t, name, kind, price]) => [t, name, kind, [price]]) };
}
writeFileSync(new URL('../snapshot/market.json', import.meta.url), JSON.stringify(market));

if (!Object.keys(data).length) throw new Error('Nothing was saved.');
writeFileSync(new URL('../snapshot/data.json', import.meta.url), JSON.stringify({ stocks: data, indexes }));
