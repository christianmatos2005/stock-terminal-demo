import { DASH, day, percent, tone } from '../format.js';

export default function ReturnsTable({ history, index }) {
  const { returns, dividendAdjusted } = history;
  const gaps = returns.some((r) => r.total === null);
  return (
    <div className="returns">
      <h3>Historical returns</h3>
      <table>
        <thead>
          <tr>
            <th scope="col" className="text">Period</th>
            <th scope="col" className="text">From close of</th>
            <th scope="col" title="Without dividends">Price</th>
            {dividendAdjusted && <th scope="col" title="With dividends reinvested">Total return</th>}
            <th scope="col" title="Return per year">Annualized</th>
          </tr>
        </thead>
        <tbody>
          {returns.map((r) => (
            <tr key={r.period}>
              <th scope="row">{r.period}</th>
              <td className="text">{r.startDate ? day(r.startDate) : DASH}</td>
              <td className={tone(r.price)}>{percent(r.price)}</td>
              {dividendAdjusted && <td className={`strong ${tone(r.total)}`}>{percent(r.total)}</td>}
              <td className={tone(r.annualized)}>{percent(r.annualized)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!dividendAdjusted && <p className="note">{index ? 'Index levels leave out dividends, so compare them with the Price column of a stock or fund.' : 'Dividend data is unavailable, so these are price returns only.'}</p>}
      {gaps && <p className="note">A dash means the available history does not go back that far.</p>}
    </div>
  );
}
