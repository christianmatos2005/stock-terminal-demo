/**
 * Add a dividend-adjusted close to split-adjusted bars.
 *
 * Standard (CRSP-style) back-adjustment: every close before an ex-dividend date
 * is multiplied by (1 - dividend / previous close). The latest close is
 * unchanged, and the ratio of two adjusted closes is the total return with
 * dividends reinvested on the ex-date.
 *
 * @param bars      ascending [{ date, close, ... }], split-adjusted
 * @param dividends [{ exDate, amount }], amounts on the same split-adjusted basis
 */
export function addAdjustedClose(bars, dividends) {
  const pending = [...dividends].sort((a, b) => (a.exDate < b.exDate ? 1 : -1));
  const lastDate = bars.at(-1)?.date ?? '';
  const out = new Array(bars.length);
  let factor = 1;
  let next = 0;
  // Declared but not yet ex: no effect on past prices.
  while (next < pending.length && pending[next].exDate > lastDate) next++;

  for (let i = bars.length - 1; i >= 0; i--) {
    // Every dividend that goes ex after this bar, and on or before the next one.
    let paid = 0;
    while (next < pending.length && pending[next].exDate > bars[i].date) {
      paid += pending[next].amount;
      next++;
    }
    if (paid > 0 && paid < bars[i].close) factor *= 1 - paid / bars[i].close;
    out[i] = { ...bars[i], adjClose: bars[i].close * factor };
  }
  return out;
}

/** Restate as-paid dividends for splits that happened after the ex-date. */
export function splitAdjustDividends(dividends, splits) {
  return dividends.map((d) => ({
    ...d,
    amount: splits
      .filter((s) => s.date > d.exDate)
      .reduce((amount, s) => (amount * s.from) / s.to, d.amount),
  }));
}
