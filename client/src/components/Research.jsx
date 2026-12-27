import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { DASH, day, percent, price, ratio, tone } from '../format.js';

const GRADES = [['strongBuy', 'Strong buy'], ['buy', 'Buy'], ['hold', 'Hold'], ['sell', 'Sell'], ['strongSell', 'Strong sell']];

export default function Research({ ticker }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    api.research(ticker, controller.signal).then(setData).catch((e) => {
      if (e.name !== 'AbortError') setError(e.message);
    });
    return () => controller.abort();
  }, [ticker, attempt]);

  if (error) return <p className="message" role="alert">{error} <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>;
  if (!data) return <p className="message">Loading research…</p>;

  const fund = data.type === 'ETF';
  const { analysts, valuation } = data;
  const why = fund ? 'Not available for funds on free data plans.'
    : data.covered ? 'No data for this stock.' : 'Your FMP plan does not cover this stock.';

  return (
    <div className="research">
      <h3>Core drivers</h3>
      <Points items={data.drivers} empty={why} />

      <h3>Valuation</h3>
      {valuation.length ? (
        <table>
          <thead><tr><th scope="col" className="text">Measure</th><th scope="col">Now</th><th scope="col" title="At up to five recent fiscal year ends">Own average</th></tr></thead>
          <tbody>
            {valuation.map((v) => (
              <tr key={v.label}>
                <th scope="row">{v.label}</th>
                <td>{v.percent ? percent(v.value) : ratio(v.value)}</td>
                <td>{v.average === null ? DASH : ratio(v.average)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="note">{why}</p>}

      <h3>Analyst ratings</h3>
      {analysts?.grades && (
        <>
          <p>Consensus: <strong>{analysts.grades.consensus}</strong>, from {analysts.count} ratings.</p>
          <div className="ratings">
            {GRADES.map(([id, label]) => (
              <Rating key={id} label={label} count={analysts.grades[id]} share={analysts.grades[id] / analysts.count} />
            ))}
          </div>
        </>
      )}
      {analysts?.targets && (
        <p>
          Median price target {price(analysts.targets.median)} (<span className={tone(analysts.targets.upside)}>{percent(analysts.targets.upside)}</span> from
          the last close). Range {price(analysts.targets.low)} to {price(analysts.targets.high)}.
        </p>
      )}
      {!analysts && <p className="note">{why}</p>}

      <h3>Risks</h3>
      <Points items={data.risks} empty="Not enough data." />

      <h3>Catalysts</h3>
      <Points items={data.catalysts} empty={why} />

      {data.about && <details className="about"><summary>About {ticker}</summary><p>{data.about}</p></details>}
      <p className="note about">
        Calculated from market data through {day(data.asOf)}, not written by an analyst. It does not cover
        lawsuits, regulation, management or news. Not investment advice.
      </p>
    </div>
  );
}

const Points = ({ items, empty }) => (items.length ? (
  <ul>
    {items.map((x) => (
      <li key={x.title}><strong>{x.title}{x.date && `, ${day(x.date)}`}</strong><span>{x.detail}</span></li>
    ))}
  </ul>
) : <p className="note">{empty}</p>);

const Rating = ({ label, count, share }) => (
  <><span>{label}</span><i style={{ width: `${share * 100}%` }} aria-hidden="true" /><b>{count}</b></>
);
