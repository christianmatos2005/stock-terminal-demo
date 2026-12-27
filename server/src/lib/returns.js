import { addDays, daysBetween, subtractMonths } from './dates.js';

export const PERIODS = [
  { id: '1W', start: (d) => addDays(d, -7) },
  { id: '1M', start: (d) => subtractMonths(d, 1) },
  { id: '3M', start: (d) => subtractMonths(d, 3) },
  { id: 'YTD', start: (d) => `${Number(d.slice(0, 4)) - 1}-12-31` },
  { id: '1Y', start: (d) => subtractMonths(d, 12) },
  { id: '3Y', start: (d) => subtractMonths(d, 36), years: 3 },
  { id: '5Y', start: (d) => subtractMonths(d, 60), years: 5 },
];

// The longest US market closures are well under this. A bigger gap means the
// history is incomplete, so the honest answer is "no value".
const MAX_GAP_DAYS = 10;

function lastBarOnOrBefore(bars, date) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date <= date) lo = mid + 1;
    else hi = mid;
  }
  return bars[lo - 1] ?? null;
}

export const annualize = (cumulative, years) => (1 + cumulative) ** (1 / years) - 1;

/**
 * Historical returns, measured from the last close on or before each period's
 * start date to the most recent close.
 *
 * @param bars ascending [{ date, close, adjClose }]: `close` is split-adjusted,
 *             `adjClose` is adjusted for splits and dividends.
 * @returns one row per period, as fractions (0.1 = 10%). A period the data does
 *          not reach back to is null, never estimated from a shorter window.
 */
export function calculateReturns(bars) {
  const end = bars.at(-1);
  return PERIODS.map(({ id, start, years }) => {
    const row = { period: id, startDate: null, total: null, price: null, annualized: null };
    if (!end) return row;
    const target = start(end.date);
    const base = lastBarOnOrBefore(bars, target);
    if (!base || daysBetween(base.date, target) > MAX_GAP_DAYS) return row;
    if (!(base.close > 0) || !(base.adjClose > 0)) return row;
    const total = end.adjClose / base.adjClose - 1;
    return {
      ...row,
      startDate: base.date,
      total,
      price: end.close / base.close - 1,
      annualized: years ? annualize(total, years) : null,
    };
  });
}
