// Builds a research summary from data. Every statement is a rule applied to a
// number, and shows that number. Nothing here is opinion or written by hand,
// and a section with no data stays empty instead of being filled with a guess.

import { daysBetween } from './dates.js';

const pct = (x, digits = 1) => `${(Math.abs(x) * 100).toFixed(digits)}%`;
const signedPct = (x) => `${x < 0 ? '\u2212' : '+'}${pct(x)}`;
const num = (x) => x.toFixed(1);
const usd = (x) => `$${x.toFixed(2)}`;
const has = Number.isFinite;
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const longDate = (d) => new Date(`${d}T00:00:00Z`)
  .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
// Rows from SEC filings can cover part of a year, and then say which part.
const fiscal = (row) => (row.months < 12 ? `the ${row.months} months to ${longDate(row.date)}` : `FY${row.date.slice(0, 4)}`);

function big(x) {
  const [size, unit] = Math.abs(x) >= 1e12 ? [1e12, 'T'] : Math.abs(x) >= 1e9 ? [1e9, 'B'] : [1e6, 'M'];
  return `$${(Math.abs(x) / size).toFixed(1)}${unit}`;
}

// Accounting adjustments that data providers list beside real segments.
const NOT_A_SEGMENT = /reconcil|nonsegment|non-segment|eliminat|intersegment|^corporate|unallocated/i;
const isFinancial = (sector) => sector === 'Financial Services';

/** Real segments only, and only if they add up to roughly the reported revenue. */
function cleanSegments(segments, annual, sector) {
  return segments.map(({ date, data }) => {
    const parts = Object.fromEntries(Object.entries(data).filter(([k, v]) => v > 0 && !NOT_A_SEGMENT.test(k)));
    const total = Object.values(parts).reduce((a, b) => a + b, 0);
    const revenue = annual.find((y) => y.date === date)?.revenue;
    // Banks report gross revenue but net segments, so the totals cannot match.
    const agrees = isFinancial(sector) || (revenue > 0 && total / revenue > 0.7 && total / revenue < 1.1);
    return { date, data: parts, usable: total > 0 && agrees };
  });
}

/**
 * Expected growth in `key` over the last fiscal year. Analysts sometimes define
 * revenue or earnings differently from the filed figure (net or gross revenue
 * at a bank, adjusted earnings). Growth is given only when their number for the
 * last year is close to the reported one; otherwise it would be false.
 */
function expectedGrowth(key, { annual, estimates, nextYear }) {
  const last = annual[0];
  const same = last && estimates.find((e) => Math.abs(daysBetween(e.date, last.date)) < 20);
  if (!(last?.[key] > 0) || !(same?.[key] > 0) || !(nextYear?.[key] > 0)) return null;
  return Math.abs(same[key] / last[key] - 1) <= 0.1 ? nextYear[key] / last[key] - 1 : null;
}

/** Yearly volatility and the worst fall from a peak, from adjusted closes. */
export function priceRisk(bars) {
  if (bars.length < 60) return null;
  const year = bars.slice(-253);
  const moves = year.slice(1).map((b, i) => Math.log(b.adjClose / year[i].adjClose));
  const mean = average(moves);
  const variance = moves.reduce((sum, m) => sum + (m - mean) ** 2, 0) / (moves.length - 1);
  let peak = bars[0];
  let worst = { drop: 0, from: bars[0].date, to: bars[0].date };
  for (const b of bars) {
    if (b.adjClose > peak.adjClose) peak = b;
    const drop = b.adjClose / peak.adjClose - 1;
    if (drop < worst.drop) worst = { drop, from: peak.date, to: b.date };
  }
  return { volatility: Math.sqrt(variance * 252), worst, since: bars[0].date };
}

function findDrivers({ annual, segments, currency, nextYear, sector, growthAhead }) {
  const [last, prior] = annual;
  if (!last || !prior || !(last.revenue > 0) || !(prior.revenue > 0)) return [];
  const money = (x) => (currency === 'USD' ? big(x) : null);
  const drivers = [];

  const [now, before] = segments;
  if (now?.usable && before?.usable && now.date === last.date && before.date === prior.date) {
    const shared = Object.keys(now.data).filter((k) => has(before.data[k]));
    const total = Object.values(now.data).reduce((a, b) => a + b, 0);
    const change = (k) => now.data[k] - before.data[k];
    const top = shared.sort((a, b) => Math.abs(change(b)) - Math.abs(change(a)))[0];
    if (top && change(top) !== 0) {
      const amount = money(change(top));
      drivers.push({
        title: `${top} ${change(top) > 0 ? 'led growth' : 'was the biggest drag'}`,
        detail: `Segment revenue ${signedPct(change(top) / before.data[top])}${amount ? ` (${change(top) > 0 ? 'up' : 'down'} ${amount})` : ''} in ${fiscal(last)}. It is ${pct(now.data[top] / total, 0)} of revenue.`,
      });
    }
  }

  const growth = last.revenue / prior.revenue - 1;
  const outlook = growthAhead.revenue !== null ? ` Analysts expect ${signedPct(growthAhead.revenue)} in ${fiscal(nextYear)}.` : '';
  drivers.push({ title: growth >= 0 ? 'Revenue growth' : 'Falling revenue', detail: `Revenue ${signedPct(growth)} in ${fiscal(last)}.${outlook}` });

  const margins = [last, prior].map((y) => y.operatingIncome / y.revenue);
  const marginMove = margins[0] - margins[1];
  const shareMove = last.shares > 0 && prior.shares > 0 ? last.shares / prior.shares - 1 : NaN;
  // A large jump in share count is usually a split or merger, not a driver.
  const sharesMatter = has(shareMove) && shareMove !== 0 && Math.abs(shareMove) < 0.2
    && (isFinancial(sector) || !has(marginMove) || Math.abs(shareMove) > Math.abs(marginMove));
  if (sharesMatter) {
    drivers.push({
      title: shareMove < 0 ? 'Share buybacks' : 'Rising share count',
      detail: `Diluted shares ${signedPct(shareMove)} in ${fiscal(last)}, which ${shareMove < 0 ? 'lifts' : 'dilutes'} earnings per share.`,
    });
  } else if (has(marginMove) && !isFinancial(sector)) {
    drivers.push({
      title: marginMove >= 0 ? 'Improving margins' : 'Shrinking margins',
      detail: `Operating margin moved from ${pct(margins[1])} to ${margins[0] < 0 ? '\u2212' : ''}${pct(margins[0])} in ${fiscal(last)}.`.replace('from ', margins[1] < 0 ? 'from \u2212' : 'from '),
    });
  }
  return drivers.slice(0, 3);
}

function findValuation({ current, ratioHistory, price, currency, nextYear, sector }) {
  const typical = (key) => {
    const values = ratioHistory.map((r) => r[key]).filter((v) => v > 0);
    return values.length >= 3 ? average(values) : null;
  };
  const rows = [
    { label: 'P/E (trailing)', value: current.pe, average: typical('pe') },
    { label: 'P/B', value: current.pb, average: typical('pb') },
  ];
  if (nextYear?.eps > 0 && currency === 'USD') {
    rows.push({ label: `P/E on ${fiscal(nextYear)} estimate`, value: price / nextYear.eps, average: null });
  }
  // Loans and deposits run through a bank's cash flow, so the yield means nothing.
  if (has(current.fcfYield) && !isFinancial(sector)) rows.push({ label: 'Free cash flow yield', value: current.fcfYield, average: null, percent: true });
  return rows.filter((r) => has(r.value));
}

function findRisks({ valuation, targets, price, segments, current, sector, annual, nextYear, growthAhead, earnings, risk, beta }) {
  const found = [];
  const add = (weight, title, detail) => found.push({ weight, title, detail });
  const pe = valuation.find((v) => v.label.startsWith('P/E (t'));
  if (pe?.average && pe.value > pe.average * 1.2) {
    add(pe.value / pe.average, 'Priced above its own history', `P/E is ${num(pe.value)}, against a ${num(pe.average)} average at recent fiscal year ends.`);
  }
  if (targets && targets.median < price) {
    add(1.5, 'Trading above analyst targets', `The median target of ${usd(targets.median)} is ${pct(1 - targets.median / price)} below the price.`);
  }
  const [last, prior] = annual;
  if (last?.netIncome < 0) add(3, 'Unprofitable', `The company reported a net loss in ${fiscal(last)}.`);
  else if (last && prior?.eps > 0 && last.eps < prior.eps) add(2, 'Falling earnings', `Earnings per share ${signedPct(last.eps / prior.eps - 1)} in ${fiscal(last)}.`);
  if (growthAhead.revenue < 0) {
    add(2, 'Revenue expected to fall', `Analysts expect ${signedPct(growthAhead.revenue)} in ${fiscal(nextYear)}.`);
  }
  // Banks and insurers fund themselves with debt, so these tests do not apply.
  if (!isFinancial(sector)) {
    if (current.interestCoverage > 0 && current.interestCoverage < 4) add(2.5, 'Thin interest cover', `Operating profit covers interest ${num(current.interestCoverage)} times.`);
    if (current.debtToEquity > 2) add(1.6, 'High debt', `Debt is ${num(current.debtToEquity)} times shareholders' equity.`);
    if (current.currentRatio > 0 && current.currentRatio < 0.9) add(1.2, 'Tight short-term liquidity', `Current assets cover ${pct(current.currentRatio, 0)} of bills due within a year.`);
  }
  if (segments[0]?.usable) {
    const parts = Object.entries(segments[0].data).sort((a, b) => b[1] - a[1]);
    const share = parts[0]?.[1] / parts.reduce((sum, [, v]) => sum + v, 0);
    if (parts.length > 1 && share > 0.5) add(1 + share, 'Reliance on one segment', `${parts[0][0]} is ${pct(share, 0)} of revenue.`);
  }
  const reported = earnings.filter((e) => has(e.epsActual) && has(e.epsEstimated)).slice(0, 4);
  const misses = reported.filter((e) => e.epsActual < e.epsEstimated).length;
  if (misses >= 2) add(1.5, 'Recent earnings misses', `Missed estimates in ${misses} of the last ${reported.length} quarters.`);
  if (risk?.volatility > 0.35 || beta > 1.3) {
    const parts = [risk && `annual volatility is ${pct(risk.volatility, 0)}`, has(beta) && `beta is ${beta.toFixed(2)}`].filter(Boolean).join(' and ');
    add(1.4, 'Large price swings', `${parts[0].toUpperCase()}${parts.slice(1)}.`);
  }
  const chosen = found.sort((a, b) => b.weight - a.weight).slice(0, 3);
  if (risk) {
    chosen.push({ title: 'Past worst fall', detail: `Dropped ${pct(risk.worst.drop)} between ${longDate(risk.worst.from)} and ${longDate(risk.worst.to)}, the largest fall since ${longDate(risk.since)}.` });
  }
  return chosen.map(({ title, detail }) => ({ title, detail }));
}

function findCatalysts({ earnings, today, currency, nextYear, growthAhead }) {
  const found = [];
  const next = earnings.filter((e) => e.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  if (next) {
    const yearAgo = earnings.find((e) => has(e.epsActual) && Math.abs(daysBetween(e.date, next.date) - 364) < 40);
    let detail = 'No estimate is available yet.';
    if (has(next.epsEstimated)) {
      const amount = currency === 'USD' ? usd(next.epsEstimated) : next.epsEstimated.toFixed(2);
      detail = `Analysts expect earnings of ${amount} a share${yearAgo?.epsActual > 0 ? `, ${signedPct(next.epsEstimated / yearAgo.epsActual - 1)} on a year earlier` : ''}.`;
    }
    found.push({ title: 'Next earnings report', date: next.date, detail });
  }
  const reported = earnings.filter((e) => has(e.epsActual) && has(e.epsEstimated)).slice(0, 4);
  const beats = reported.filter((e) => e.epsActual > e.epsEstimated).length;
  if (reported.length === 4 && beats >= 3) found.push({ title: 'Record of beating estimates', detail: `Beat in ${beats} of the last 4 quarters.` });
  if (growthAhead.eps > 0) {
    found.push({ title: 'Expected earnings growth', detail: `Analysts expect earnings per share ${signedPct(growthAhead.eps)} in ${fiscal(nextYear)}.` });
  }
  return found;
}

function fundDrivers(returns) {
  const row = (id) => returns.find((r) => r.period === id);
  const out = [];
  const year = row('1Y');
  if (has(year?.total)) {
    out.push({ title: 'Price against income', detail: `1-year total return ${signedPct(year.total)}: ${signedPct(year.price)} from price, the rest from distributions.` });
  }
  const long = [row('5Y'), row('3Y')].find((r) => has(r?.annualized));
  if (long) out.push({ title: 'Long-run compounding', detail: `${signedPct(long.annualized)} a year over ${long.period[0]} years, distributions included.` });
  return out;
}

export function buildResearch(input) {
  const { type, today, price, beta, bars, returns, grades, targets, estimates } = input;
  const risk = priceRisk(bars);
  if (type === 'ETF') {
    return {
      drivers: fundDrivers(returns),
      valuation: [], analysts: null, catalysts: [],
      risks: findRisks({ ...input, valuation: [], growthAhead: { revenue: null, eps: null }, risk }),
    };
  }
  const lastYear = input.annual[0]?.date ?? '';
  const nextYear = estimates.find((e) => e.date > today && e.date > lastYear) ?? null;
  const outlook = { ...input, nextYear };
  const data = {
    ...outlook,
    risk,
    segments: cleanSegments(input.segments, input.annual, input.sector),
    growthAhead: { revenue: expectedGrowth('revenue', outlook), eps: expectedGrowth('eps', outlook) },
  };
  const valuation = findValuation(data);
  const count = grades ? grades.strongBuy + grades.buy + grades.hold + grades.sell + grades.strongSell : 0;
  return {
    drivers: findDrivers(data),
    valuation,
    analysts: count || targets ? {
      grades: count ? grades : null,
      count,
      targets: targets ? { ...targets, upside: targets.median / price - 1 } : null,
    } : null,
    risks: findRisks({ ...data, valuation }),
    catalysts: findCatalysts(data),
    beta: has(beta) ? beta : null,
  };
}
