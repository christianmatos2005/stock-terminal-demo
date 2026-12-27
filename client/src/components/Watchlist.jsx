import { DASH, change, percent, price, ratio, tone } from '../format.js';

const COLUMNS = [
  { id: 'ticker', label: 'Ticker', value: (r) => r.ticker, text: true },
  { id: 'name', label: 'Name', value: (r) => r.info?.name, text: true },
  { id: 'price', label: 'Last', value: (r) => r.quote?.price },
  { id: 'change', label: 'Chg $', value: (r) => r.quote?.change },
  { id: 'changePct', label: 'Chg %', value: (r) => r.quote?.changePct },
  { id: 'pe', label: 'P/E', value: (r) => r.info?.pe, title: 'Price to earnings, trailing twelve months' },
  { id: 'pb', label: 'P/B', value: (r) => r.info?.pb, title: 'Price to book' },
];

function sortRows(rows, { id, descending }) {
  const column = COLUMNS.find((c) => c.id === id);
  if (!column) return rows;
  return [...rows].sort((a, b) => {
    const x = column.value(a);
    const y = column.value(b);
    // Rows without a value stay at the bottom in both directions.
    if (x == null || y == null) return (x == null) - (y == null);
    const order = column.text ? x.localeCompare(y) : x - y;
    return descending ? -order : order;
  });
}

export default function Watchlist({ tickers, quotes, missing, fundamentals, loading, selected, sort, onSort, onSelect, onRemove }) {
  const rows = sortRows(
    tickers.map((ticker) => ({ ticker, quote: quotes[ticker], info: fundamentals[ticker] })), sort);

  // First click: A-Z or highest first. Second: reversed. Third: list order.
  const sortBy = ({ id, text }) => {
    if (sort.id !== id) onSort({ id, descending: !text });
    else if (sort.descending === !text) onSort({ id, descending: Boolean(text) });
    else onSort({ id: null, descending: false });
  };

  if (!tickers.length) {
    return <section className="watchlist empty"><p>Your watchlist is empty. Type ADD and a ticker below, for example ADD AAPL.</p></section>;
  }

  return (
    <section className="watchlist" aria-label="Watchlist">
      <table>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th
                key={c.id}
                scope="col"
                className={c.text ? `text ${c.id}` : ''}
                aria-sort={sort.id === c.id ? (sort.descending ? 'descending' : 'ascending') : undefined}
              >
                <button type="button" title={c.title} onClick={() => sortBy(c)}>
                  {c.label}
                  <span aria-hidden="true">{sort.id === c.id ? (sort.descending ? ' ▼' : ' ▲') : ''}</span>
                </button>
              </th>
            ))}
            <th scope="col"><span className="sr">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ ticker, quote, info }) => {
            const absent = !quote && missing.includes(ticker);
            const wait = loading && !quote && !absent;
            const infoWait = loading && !info;
            const direction = tone(quote?.change);
            return (
              <tr key={ticker} className={ticker === selected ? 'selected' : ''} onClick={() => onSelect(ticker)}>
                <th scope="row">
                  <button type="button" aria-pressed={ticker === selected} onClick={(e) => { e.stopPropagation(); onSelect(ticker); }}>
                    {ticker}
                  </button>
                </th>
                <td className="text name" title={info?.name ?? info?.error}>
                  {info?.name ?? (infoWait ? <Pending wide /> : absent ? 'No recent price found' : DASH)}
                </td>
                <td className="strong">{wait ? <Pending /> : price(quote?.price)}</td>
                <td className={direction}>{wait ? <Pending /> : change(quote?.change)}</td>
                <td className={direction}>{wait ? <Pending /> : percent(quote?.changePct)}</td>
                <td title={info?.pe == null ? info?.note ?? info?.error : undefined}>{infoWait ? <Pending /> : ratio(info?.pe)}</td>
                <td title={info?.pb == null ? info?.note ?? info?.error : undefined}>{infoWait ? <Pending /> : ratio(info?.pb)}</td>
                <td className="remove">
                  <button type="button" aria-label={`Remove ${ticker} from watchlist`} title="Remove" onClick={(e) => { e.stopPropagation(); onRemove(ticker); }}>×</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const Pending = ({ wide }) => <span className={wide ? 'pending wide' : 'pending'}><span className="sr">Loading</span></span>;
