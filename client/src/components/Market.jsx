import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { DASH, day, percent, price, tone } from '../format.js';

const KINDS = [['ALL', 'All types'], ['STOCK', 'Stocks'], ['ETF', 'ETFs and funds'], ['OTHER', 'Other (preferred, warrants, units)']];
const COLUMNS = [
  { id: 0, label: 'Ticker', text: true }, { id: 1, label: 'Name', text: true, className: 'name' },
  { id: 3, label: 'Last' }, { id: 4, label: 'Chg %' },
];
const PAGE = 100;
const count = new Intl.NumberFormat('en-US');

/** Every US-listed security. Rows are [ticker, name, kind, price, changePct]. */
export default function Market({ selected, onSelect }) {
  const [market, setMarket] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [kind, setKind] = useState('ALL');
  const [sort, setSort] = useState({ id: 0, descending: false });
  const [shown, setShown] = useState(PAGE);
  const query = useDeferredValue(text.trim().toLowerCase());

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const load = () => api.market(controller.signal).then((m) => {
      setMarket(m);
      setError(null);
      if (!m.namesReady) timer = setTimeout(load, 20_000);
    }).catch((e) => {
      if (e.name !== 'AbortError') setError(e.message);
    });
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  const rows = useMemo(() => {
    const { id, descending } = sort;
    const isText = id < 2;
    const kept = (market?.rows ?? []).filter((r) => (kind === 'ALL' || r[2] === kind)
      && (!query || r[0].toLowerCase().startsWith(query) || r[1]?.toLowerCase().includes(query)));
    return kept.sort((a, b) => {
      // An exact ticker match leads; rows without a value come last.
      if (query && (a[0].toLowerCase() === query) !== (b[0].toLowerCase() === query)) return a[0].toLowerCase() === query ? -1 : 1;
      const [x, y] = [a[id], b[id]];
      if (x === null || y === null) return (x === null) - (y === null);
      const order = isText ? (x < y ? -1 : x > y ? 1 : 0) : x - y;
      return descending ? -order : order;
    });
  }, [market, query, kind, sort]);

  const change = (apply) => { apply(); setShown(PAGE); };
  const sortBy = ({ id, text: isText }) => change(() => setSort((s) => (
    s.id === id ? { id, descending: !s.descending } : { id, descending: !isText })));

  if (error && !market) return <p className="message inset" role="alert">{error}</p>;
  if (!market) return <p className="message inset">Loading the US market…</p>;

  return (
    <div className="market">
      <div className="filters">
        <input type="text" aria-label="Filter by ticker or name" placeholder="Filter by ticker or name" autoComplete="off" spellCheck="false"
          value={text} onChange={(e) => change(() => setText(e.target.value))} />
        <select aria-label="Type" value={kind} onChange={(e) => change(() => setKind(e.target.value))}>
          {KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <p className="note inset" role="status">
        {count.format(rows.length)} securities, closing prices for {day(market.date)}.
        {!market.namesReady && ' Names are still loading, which takes a few minutes the first time.'}
      </p>
      <table>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.id} scope="col" className={`${c.text ? 'text' : ''} ${c.className ?? ''}`}
                aria-sort={sort.id === c.id ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => sortBy(c)}>
                  {c.label}<span aria-hidden="true">{sort.id === c.id ? (sort.descending ? ' ▼' : ' ▲') : ''}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown).map(([ticker, name, , last, move]) => (
            <tr key={ticker} className={ticker === selected ? 'selected' : ''} onClick={() => onSelect(ticker)}>
              <th scope="row"><button type="button" onClick={(e) => { e.stopPropagation(); onSelect(ticker); }}>{ticker}</button></th>
              <td className="text name" title={name ?? undefined}>{name ?? DASH}</td>
              <td className="strong">{price(last)}</td>
              <td className={tone(move)}>{percent(move)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="message inset">No matches.</p>}
      {rows.length > shown && <button type="button" className="more" onClick={() => setShown((n) => n + PAGE)}>Show {PAGE} more</button>}
    </div>
  );
}
