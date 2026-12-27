import { addDays, daysBetween } from './dates.js';

// Derives P/E and P/B inputs from the SEC's XBRL "company facts" JSON.
// P/E uses reported diluted earnings per share. Company-level totals check it, so
// that a stock split between two filings cannot distort the ratio.

const INCOME_TAGS = [
  'NetIncomeLossAvailableToCommonStockholdersBasic',
  'NetIncomeLoss',
  'ProfitLoss',
];
const PREFERRED_TAGS = ['PreferredStockValue', 'PreferredStockValueOutstanding'];
const MAX_AGE_DAYS = 240;
const near = (a, b, days = 10) => Math.abs(daysBetween(a, b)) <= days;

/** Entries for a tag. When a period was restated, the latest filing wins. */
function entries(facts, tag, unit = 'USD') {
  const latest = new Map();
  for (const e of facts?.facts?.['us-gaap']?.[tag]?.units?.[unit] ?? []) {
    const key = `${e.start ?? ''}|${e.end}`;
    const seen = latest.get(key);
    if (!seen || e.filed >= seen.filed) latest.set(key, e);
  }
  return [...latest.values()];
}

const latestEnd = (list) => list.reduce((max, e) => (e.end > max ? e.end : max), '');

/** Trailing twelve months = last fiscal year + this year to date - prior year to date. */
export function trailingTwelveMonths(list) {
  const items = list
    .filter((e) => e.start)
    .map((e) => ({ ...e, days: daysBetween(e.start, e.end) }));
  const end = latestEnd(items);
  if (!end) return null;

  const isAnnual = (e) => e.days >= 350 && e.days <= 380;
  const atEnd = items.filter((e) => e.end === end);
  const fullYear = atEnd.find(isAnnual);
  if (fullYear) return { value: fullYear.val, end };

  const ytd = atEnd.filter((e) => e.days < 350).sort((a, b) => b.days - a.days)[0];
  if (!ytd) return null;
  const annual = items.find((e) => isAnnual(e) && near(addDays(e.end, 1), ytd.start));
  if (!annual) return null;
  const prior = items.find(
    (e) => near(e.start, annual.start) && near(e.end, addDays(end, -365)) && near(addDays(e.start, ytd.days), e.end),
  );
  return prior ? { value: annual.val + ytd.val - prior.val, end } : null;
}

/** @returns {{ netIncome, equity, eps }} each { value, end } or null */
export function extractStatements(facts, today) {
  const fresh = (x) => (x && daysBetween(x.end, today) <= MAX_AGE_DAYS ? x : null);

  // Companies switch tags over time: use the first tag that is still current.
  const incomeLists = INCOME_TAGS.map((tag) => entries(facts, tag));
  const newest = incomeLists.map(latestEnd).sort().at(-1);
  let netIncome = null;
  for (const list of incomeLists) {
    if (newest && latestEnd(list) === newest) netIncome ??= fresh(trailingTwelveMonths(list));
  }

  let equity = null;
  const balances = entries(facts, 'StockholdersEquity');
  const latest = balances.find((e) => e.end === latestEnd(balances));
  if (latest) {
    const preferred = PREFERRED_TAGS.map((tag) =>
      entries(facts, tag).find((e) => e.end === latest.end)).find(Boolean);
    equity = fresh({ value: latest.val - (preferred?.val ?? 0), end: latest.end });
  }
  const eps = fresh(trailingTwelveMonths(entries(facts, 'EarningsPerShareDiluted', 'USD/shares')));
  return { netIncome, equity, eps: eps?.end === netIncome?.end ? eps : null };
}

const REVENUE_TAGS = [
  'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax',
  'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet',
];

/**
 * The latest fiscal year to date and the same months a year earlier, newest first,
 * in the shape research.js uses for fiscal years. Empty if either is missing.
 */
export function comparePeriods(facts, today) {
  const pair = (tag, unit) => {
    const items = entries(facts, tag, unit).filter((e) => e.start && daysBetween(e.start, e.end) <= 380);
    const end = latestEnd(items);
    const now = items.filter((e) => e.end === end).sort((a, b) => (a.start < b.start ? -1 : 1))[0];
    const before = now && items.find((e) => near(e.end, addDays(now.end, -365)) && near(e.start, addDays(now.start, -365)));
    return before ? [now, before] : null;
  };
  const revenue = REVENUE_TAGS.map((tag) => pair(tag)).filter(Boolean)
    .sort((a, b) => (a[0].end < b[0].end ? 1 : a[0].end > b[0].end ? -1 : 0))[0];
  if (!revenue || daysBetween(revenue[0].end, today) > MAX_AGE_DAYS) return [];
  const others = {
    operatingIncome: pair('OperatingIncomeLoss'),
    netIncome: pair('NetIncomeLoss'),
    eps: pair('EarningsPerShareDiluted', 'USD/shares'),
    shares: pair('WeightedAverageNumberOfDilutedSharesOutstanding', 'shares'),
  };
  return revenue.map((r, i) => {
    const row = { date: r.end, months: Math.round(daysBetween(r.start, r.end) / 30.4), currency: 'USD', revenue: r.val };
    for (const [key, p] of Object.entries(others)) {
      if (p && p[i].start === r.start && p[i].end === r.end) row[key] = p[i].val;
    }
    return row;
  });
}

/** Losses and negative book value have no meaningful multiple, so they give null. */
export function ratiosFrom({ netIncome, equity, eps }, marketCap, price) {
  const multiple = (x) => (marketCap > 0 && x?.value > 0 ? marketCap / x.value : null);
  const total = multiple(netIncome);
  const perShare = price > 0 && eps?.value > 0 ? price / eps.value : null;
  // Far apart means a split or a different share class: trust the totals then.
  const pe = total && perShare && Math.abs(perShare / total - 1) < 0.15 ? perShare : total;
  return { pe, pb: multiple(equity) };
}
