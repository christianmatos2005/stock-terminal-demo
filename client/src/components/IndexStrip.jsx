import { change, percent, price, tone } from '../format.js';

export const INDEXES = [['^SPX', 'S&P 500'], ['^IXIC', 'NASDAQ'], ['^DJI', 'Dow Jones']];

export default function IndexStrip({ quotes, selected, onSelect }) {
  return (
    <nav className="indexes" aria-label="Market indexes">
      {INDEXES.map(([ticker, name]) => {
        const q = quotes[ticker];
        return (
          <button key={ticker} type="button" aria-pressed={selected === ticker} onClick={() => onSelect(ticker)}>
            <span>{name}</span>
            <b>{price(q?.price)}</b>
            <span className={`move ${tone(q?.change)}`}>{change(q?.change)} ({percent(q?.changePct)})</span>
          </button>
        );
      })}
    </nav>
  );
}
