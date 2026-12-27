import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { change, compact, day, percent, price, ratio, tone } from '../format.js';
import PriceChart from './PriceChart.jsx';
import Research from './Research.jsx';
import ReturnsTable from './ReturnsTable.jsx';

export default function DetailPanel({ ticker, quote, fundamentals: info, watched, full, view, onView, onToggleWatch, onClose }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    api.history(ticker, controller.signal).then(setHistory).catch((e) => {
      if (e.name !== 'AbortError') setError(e.message);
    });
    return () => controller.abort();
  }, [ticker, attempt]);

  const index = info?.type === 'INDEX' || ticker.startsWith('^');
  const recent = history?.bars.slice(-252);
  // Saved weekly closes have no daily highs and lows to report.
  const year = recent?.every((b) => b.low > 0) ? recent : null;
  const facts = [
    ...(index ? [] : [
      ['Market cap', compact(info?.marketCap)],
      ['P/E (TTM)', ratio(info?.pe)],
      ['P/B', ratio(info?.pb)],
    ]),
    ['52-wk low', year ? price(Math.min(...year.map((b) => b.low))) : price()],
    ['52-wk high', year ? price(Math.max(...year.map((b) => b.high))) : price()],
  ];

  return (
    <section className="detail" aria-label={`${ticker} details`}>
      <header>
        <div>
          <h2>{ticker} <span>{info?.name}</span></h2>
          <p className="sub">{[index ? 'Index' : info?.type === 'ETF' ? 'ETF' : info?.sector, info?.exchange].filter(Boolean).join(', ')}</p>
        </div>
        <div className="actions">
          <button type="button" onClick={onToggleWatch} disabled={!watched && full}>
            {watched ? 'Remove from watchlist' : full ? 'Watchlist is full' : 'Add to watchlist'}
          </button>
          <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose}>×</button>
        </div>
      </header>

      <p className="headline">
        <strong>{price(quote?.price)}</strong>
        <span className={tone(quote?.change)}>{change(quote?.change)} ({percent(quote?.changePct)})</span>
      </p>

      <dl className="facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {info?.note && !index && <p className="note">{info.note}.</p>}

      {!index && <div className="tabs" role="group" aria-label="Section">
        {[['overview', 'Chart and returns'], ['research', 'Research']].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view.tab === id} onClick={() => onView({ tab: id })}>{label}</button>
        ))}
      </div>}

      {view.tab === 'research' && !index ? <Research ticker={ticker} /> : error ? (
        <p className="message" role="alert">{error} <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>
      ) : !history ? (
        <p className="message">Loading price history… On a free data plan this can take up to a minute.</p>
      ) : (
        <>
          <PriceChart bars={history.bars} ticker={ticker} view={view} onView={onView} />
          <ReturnsTable history={history} index={index} />
          <p className="note">
            Prices from {history.source}, through {day(history.asOf)}.
            {info?.source && ` Ratios from ${info.source}${info.source === 'SEC filings' ? `, period ending ${day(info.asOf)}` : ''}.`}
          </p>
        </>
      )}
    </section>
  );
}
