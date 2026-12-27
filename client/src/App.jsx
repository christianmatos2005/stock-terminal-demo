import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { HELP, parseCommand, textTable } from './commands.js';
import { change, clock, day, percent, price, ratio } from './format.js';
import Console from './components/Console.jsx';
import DetailPanel from './components/DetailPanel.jsx';
import Divider from './components/Divider.jsx';
import IndexStrip, { INDEXES } from './components/IndexStrip.jsx';
import Market from './components/Market.jsx';
import SearchBar from './components/SearchBar.jsx';
import Watchlist from './components/Watchlist.jsx';

const DEFAULTS = ['AAPL', 'MSFT', 'NVDA', 'JPM', 'XOM', 'SPY', 'QQQ'];
const DEMO_DEFAULTS = ['NVLA', 'HRBR', 'CDRP', 'ORBT', 'LUMN8', 'VRDE', 'BRDX', 'TKDX'];
const REFRESH_MS = 60_000;
const MAX_TICKERS = 40;
const LAYOUT = { table: 50, console: 26 }; // percent
const NO_SORT = { id: null, descending: false };
const VIEW = { range: '1Y', field: 'close', tab: 'overview' };
const WELCOME = [{ id: 0, kind: 'info', text: 'Type a ticker to open it, or HELP for all commands.' }];

// The demo keeps its own list so invented tickers never mix with real ones.
const storageKey = (demo) => (demo ? 'watchlist-demo' : 'watchlist');

function loadWatchlist({ demo, tickers }) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(demo)));
    if (Array.isArray(saved) && saved.every((t) => typeof t === 'string')) return saved;
  } catch { /* damaged or blocked storage: use the defaults */ }
  return tickers ?? (demo ? DEMO_DEFAULTS : DEFAULTS);
}

function loadLayout() {
  try {
    const { table, console: height } = JSON.parse(localStorage.getItem('layout'));
    if (table >= 25 && table <= 75 && height >= 10 && height <= 70) return { table, console: height };
  } catch { /* use the default */ }
  return LAYOUT;
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [watchlist, setWatchlist] = useState(null);
  const [selected, setSelected] = useState(null);
  const [quotes, setQuotes] = useState({});
  const [missing, setMissing] = useState([]);
  const [fundamentals, setFundamentals] = useState({});
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [startError, setStartError] = useState(null);
  const [list, setList] = useState('watchlist');
  const [sort, setSort] = useState(NO_SORT);
  const [view, setView] = useState(VIEW);
  const [layout, setLayout] = useState(loadLayout);
  const [lines, setLines] = useState(WELCOME);
  const lineId = useRef(0);
  const requested = useRef(new Set());

  const connect = useCallback(() => {
    setStartError(null);
    api.status().then((s) => {
      setStatus(s);
      setWatchlist(loadWatchlist(s));
    }).catch((e) => setStartError(e.message));
  }, []);
  useEffect(connect, [connect]);

  useEffect(() => {
    if (!watchlist) return;
    try {
      localStorage.setItem(storageKey(status.demo), JSON.stringify(watchlist));
    } catch { /* storage blocked: the list lasts for this visit */ }
  }, [watchlist, status]);

  const tickers = watchlist ? [...new Set([...INDEXES.map(([t]) => t), ...watchlist, ...(selected ? [selected] : [])])] : [];
  const tickerKey = [...tickers].sort().join(',');
  const ready = Boolean(status?.polygon);

  useEffect(() => {
    if (!ready || !tickerKey) return undefined;
    const controller = new AbortController();
    let timer;
    let busy = false;
    const load = async () => {
      if (document.hidden || busy) return;
      clearTimeout(timer);
      busy = true;
      let wait = REFRESH_MS;
      try {
        const result = await api.quotes(tickerKey.split(','), controller.signal);
        setQuotes((old) => ({ ...old, ...result.quotes }));
        setMissing(result.missing);
        setNotice(result.notice);
        setError(null);
        wait = result.refreshMs ?? REFRESH_MS; // 5 seconds while live
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message);
      }
      busy = false;
      if (!controller.signal.aborted) timer = setTimeout(load, wait);
    };
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [ready, tickerKey]);

  // Two at a time: browsers allow six connections per site, and slow lookups
  // must not block the chart someone just asked for.
  useEffect(() => {
    if (!ready || !tickerKey) return;
    const queue = tickerKey.split(',').filter((t) => !requested.current.has(t));
    queue.forEach((t) => requested.current.add(t));
    const worker = async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        let value;
        try {
          value = await api.fundamentals(t);
        } catch (e) {
          value = { error: e.message };
          requested.current.delete(t); // try again next time the list changes
        }
        setFundamentals((old) => ({ ...old, [t]: value }));
      }
    };
    worker();
    worker();
  }, [ready, tickerKey]);

  const toggleWatch = (ticker) => setWatchlist((list) => (
    list.includes(ticker) ? list.filter((t) => t !== ticker)
      : list.length < MAX_TICKERS ? [...list, ticker] : list));

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('layout', JSON.stringify(layout));
    } catch { /* storage blocked */ }
  }, [layout]);

  const updateView = (change) => setView((v) => ({ ...v, ...change }));

  const print = (text, kind = 'output') => {
    lineId.current += 1;
    const line = { id: lineId.current, kind, text };
    setLines((old) => [...old, line].slice(-300));
  };

  /** Prices for tickers that exist; prints a line for those that do not. */
  async function findQuotes(list) {
    const { quotes: found, missing: absent } = await api.quotes(list);
    if (absent.length) print(`No recent price found for ${absent.join(', ')}.`, 'error');
    return found;
  }

  const actions = {
    error: ({ message }) => print(message, 'error'),
    help: () => print(textTable(HELP, 2), 'info'),
    clear: () => setLines([]),
    close: () => setSelected(null),
    list: ({ list: name }) => setList(name),
    reset: () => {
      setWatchlist(status.tickers ?? (status.demo ? DEMO_DEFAULTS : DEFAULTS));
      setLayout(LAYOUT);
      setSort(NO_SORT);
      setView(VIEW);
      print('Watchlist and layout restored.', 'info');
    },
    sort: ({ id, descending }) => setSort({ id, descending }),
    open: async ({ ticker, range, field, tab }) => {
      // A ticker already priced on screen opens at once, even when calls are queued.
      if (!quotes[ticker] && !(await findQuotes([ticker]))[ticker]) return;
      updateView({ ...(range && { range }), ...(field && { field }), ...(tab && { tab }) });
      setSelected(ticker);
    },
    quote: async ({ tickers: list }) => {
      const wanted = list.length ? list : watchlist;
      if (!wanted.length) return print('Your watchlist is empty.', 'info');
      const found = await findQuotes(wanted);
      const rows = [];
      for (const t of wanted.filter((x) => found[x])) {
        // One failed lookup should not hide the prices.
        const info = fundamentals[t]?.name ? fundamentals[t] : await api.fundamentals(t).catch(() => null);
        const q = found[t];
        rows.push([t, info?.name ?? '', price(q.price), change(q.change), percent(q.changePct), ratio(info?.pe), ratio(info?.pb)]);
      }
      if (rows.length) print(textTable([['TICKER', 'NAME', 'LAST', 'CHG $', 'CHG %', 'P/E', 'P/B'], ...rows], 2));
      return undefined;
    },
    returns: async ({ tickers: list }) => {
      const results = await Promise.all(list.map((t) => api.history(t).catch((e) => ({ ticker: t, failed: e.message }))));
      results.filter((r) => r.failed).forEach((r) => print(`${r.ticker}: ${r.failed}`, 'error'));
      const good = results.filter((r) => !r.failed);
      if (!good.length) return;
      const periods = good[0].returns.map((r) => r.period);
      const row = (h, field, ids) => ids.map((id) => percent(h.returns.find((r) => r.period === id)[field]));
      const yearly = ['3Y', '5Y'];
      print(textTable([
        ['TOTAL RETURN', ...periods, ...yearly.map((p) => `${p}/YR`)],
        ...good.map((h) => [h.ticker + (h.dividendAdjusted ? '' : '*'), ...row(h, 'total', periods), ...row(h, 'annualized', yearly)]),
      ]));
      const dates = [...new Set(good.map((h) => h.asOf))].sort().map(day);
      print(`Through ${dates.join(' and ')}.${good.some((h) => !h.dividendAdjusted) ? ' * No dividend data: price return only.' : ''}`, 'info');
    },
    find: async ({ query }) => {
      const found = await api.search(query);
      if (found.length) print(textTable(found.map((r) => [r.ticker, r.name]), 2));
      else print(`No matches for "${query}".`, 'info');
    },
    add: async ({ tickers: list }) => {
      const fresh = list.filter((t) => !watchlist.includes(t));
      if (!fresh.length) return print('Already in your watchlist.', 'info');
      if (watchlist.length + fresh.length > MAX_TICKERS) return print(`The watchlist holds ${MAX_TICKERS} tickers.`, 'error');
      const found = await findQuotes(fresh);
      const valid = fresh.filter((t) => found[t]);
      setWatchlist((old) => [...new Set([...old, ...valid])]);
      return valid.length ? print(`Added ${valid.join(', ')}.`, 'info') : undefined;
    },
    remove: ({ tickers: list }) => {
      const present = list.filter((t) => watchlist.includes(t));
      setWatchlist((old) => old.filter((t) => !present.includes(t)));
      print(present.length ? `Removed ${present.join(', ')}.` : 'Not in your watchlist.', present.length ? 'info' : 'error');
    },
    move: ({ tickers: [ticker], position }) => {
      if (!watchlist.includes(ticker)) return print(`${ticker} is not in your watchlist.`, 'error');
      setSort(NO_SORT);
      return setWatchlist((old) => {
        const rest = old.filter((t) => t !== ticker);
        rest.splice(position - 1, 0, ticker);
        return rest;
      });
    },
  };

  const run = async (text) => {
    print(text, 'input');
    const action = parseCommand(text);
    try {
      await actions[action.type](action);
    } catch (e) {
      print(e.message, 'error');
    }
  };

  const shown = watchlist?.map((t) => quotes[t]).filter(Boolean) ?? [];
  const latest = shown.map((q) => q.date).sort().at(-1);
  const tradeTime = shown.map((q) => q.time).filter(Boolean).sort().at(-1);
  const pricing = latest && (tradeTime ? `Live from IEX, last trade ${clock(tradeTime)}`
    : shown.some((q) => q.live) ? `Intraday prices, ${day(latest)}` : `Closing prices, ${day(latest)}`);

  return (
    <div className="app">
      <header className="topbar">
        <h1>Stock Terminal</h1>
        <SearchBar onOpen={setSelected} disabled={!ready} />
        <p className="pricing" role="status">{pricing}</p>
      </header>

      {status?.demo && (
        <p className="banner demo"><strong>Simulated data.</strong> These companies and prices are invented.</p>
      )}
      {status?.snapshot && (
        <p className="banner demo"><strong>Real data, saved after the {day(status.snapshot)} close.</strong> {status.coverage}</p>
      )}
      {startError && (
        <p className="banner problem" role="alert">{startError} <button type="button" onClick={connect}>Try again</button></p>
      )}
      {status && !status.polygon && (
        <p className="banner problem" role="alert">
          <strong>Add your API key.</strong> Copy <code>.env.example</code> to <code>.env</code>, set <code>POLYGON_API_KEY</code>, then restart.
        </p>
      )}
      {notice && !error && <p className="banner demo" role="status">{notice}</p>}
      {error && <p className="banner problem" role="alert">{error}</p>}

      {watchlist && ready && <IndexStrip quotes={quotes} selected={selected} onSelect={setSelected} />}

      {watchlist && (
        <div className="workspace" style={{ '--table': `${layout.table}%`, '--console': `${layout.console}%` }}>
          <main className={selected ? 'split' : ''}>
          <div className="lists">
          <div className="tabs" role="group" aria-label="List">
            {[['watchlist', 'Watchlist'], ['market', 'US market']].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={list === id} onClick={() => setList(id)}>{label}</button>
            ))}
          </div>
          {list === 'market' && ready ? <Market selected={selected} onSelect={setSelected} /> : <Watchlist
            tickers={watchlist}
            quotes={quotes}
            missing={missing}
            fundamentals={fundamentals}
            loading={ready && !error}
            selected={selected}
            sort={sort}
            onSort={setSort}
            onSelect={setSelected}
            onRemove={toggleWatch}
          />}
          </div>
          {selected && ready && (
            <Divider axis="x" label="Resize watchlist" value={layout.table} min={25} max={75} onChange={(table) => setLayout((l) => ({ ...l, table }))} />
          )}
          {selected && ready && (
            <DetailPanel
              key={selected}
              ticker={selected}
              quote={quotes[selected]}
              fundamentals={fundamentals[selected]}
              watched={watchlist.includes(selected)}
              full={watchlist.length >= MAX_TICKERS}
              view={view}
              onView={updateView}
              onToggleWatch={() => toggleWatch(selected)}
              onClose={() => setSelected(null)}
            />
          )}
        </main>
        <Divider axis="y" label="Resize command line" value={layout.console} min={10} max={70} onChange={(height) => setLayout((l) => ({ ...l, console: height }))} />
        <Console lines={lines} onRun={run} />
        </div>
      )}
    </div>
  );
}
