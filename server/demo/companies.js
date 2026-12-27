// Invented companies with simulated prices, shared by every demo and the tests.
import { addDays, isWeekend, subtractMonths } from '../src/lib/dates.js';

export const COMPANIES = {
  NVLA: { name: 'Novella Systems Inc.', sector: 'Technology', start: 62, drift: 0.24, vol: 0.27, dividend: 0.22, pe: 31.4, pb: 9.8, shares: 2.1e9, cik: '0009000001' },
  HRBR: { name: 'Harbor National Bancorp', sector: 'Financial Services', start: 88, drift: 0.09, vol: 0.2, dividend: 0.85, pe: 11.7, pb: 1.42, shares: 7.4e8, cik: '0009000002' },
  CDRP: { name: 'Cedar Point Health', sector: 'Healthcare', start: 141, drift: 0.05, vol: 0.19, dividend: 0.6, pe: 18.9, pb: 3.6, shares: 4.9e8, cik: '0009000003' },
  ORBT: { name: 'Orbital Freight Corp.', sector: 'Industrials', start: 47, drift: 0.12, vol: 0.25, dividend: 0.31, pe: 22.3, pb: 4.1, shares: 3.3e8, cik: '0009000004' },
  LUMN8: { name: 'Lumen Eight Biotech', sector: 'Healthcare', start: 29, drift: -0.09, vol: 0.46, dividend: 0, pe: -14.2, pb: 2.7, shares: 1.2e8, cik: '0009000005' },
  VRDE: { name: 'Verde Consumer Brands', sector: 'Consumer Defensive', start: 73, drift: 0.04, vol: 0.15, dividend: 0.52, pe: 20.6, pb: 5.3, shares: 9.1e8, cik: '0009000006' },
  BRDX: { name: 'Broad Market 500 ETF', etf: true, start: 380, drift: 0.11, vol: 0.15, dividend: 1.6 },
  TKDX: { name: 'Technology Select ETF', etf: true, start: 310, drift: 0.16, vol: 0.21, dividend: 0.55 },
};

function random(seedText) {
  let a = 2166136261;
  for (const c of seedText) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulate(ticker, c, today) {
  const next = random(ticker);
  const market = random('market');
  const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const bars = [];
  const dividends = [];
  let price = c.start;
  let month = '';
  for (let d = addDays(subtractMonths(today, 61), -10); d < today; d = addDays(d, 1)) {
    if (isWeekend(d)) continue;
    const shock = 0.6 * gauss(market) + 0.8 * gauss(next);
    const open = price * (1 + 0.002 * gauss(next));
    price *= Math.exp((c.drift - c.vol ** 2 / 2) / 252 + (c.vol / Math.sqrt(252)) * shock);
    if (c.dividend && d.slice(0, 7) !== month && ['03', '06', '09', '12'].includes(d.slice(5, 7)) && d.slice(8) >= '10') {
      month = d.slice(0, 7);
      dividends.push({ date: d, amount: c.dividend });
      price -= c.dividend;
    }
    const spread = price * 0.006 * (0.5 + next());
    const close = Number(price.toFixed(2));
    bars.push({
      date: d, o: Number(open.toFixed(2)), c: close,
      h: Number((Math.max(open, price) + spread).toFixed(2)), l: Number((Math.min(open, price) - spread).toFixed(2)),
      v: Math.round(4e6 * (0.6 + next() + 14 * Math.abs(shock) * 0.05)),
    });
  }
  return { bars, dividends };
}

/** Invented research inputs, in the shape buildResearch expects. */
export function simulateResearch(ticker, c, price, today) {
  const next = random(`research ${ticker}`);
  const year = Number(today.slice(0, 4));
  const loss = c.pe < 0;
  const eps = price / c.pe;
  const growth = 0.03 + c.drift * 0.5;
  const revenue = Math.abs(eps) * c.shares * 6;
  const annual = [0, 1, 2, 3, 4].map((i) => {
    const scale = (1 + growth) ** -i;
    return {
      date: `${year - 1 - i}-12-31`, currency: 'USD', revenue: revenue * scale,
      operatingIncome: revenue * scale * ((loss ? -0.2 : 0.22) - i * 0.006), netIncome: eps * c.shares * scale,
      eps: eps * scale, shares: c.shares * (1 + i * 0.004),
    };
  });
  const [a, b] = [0.56 + next() * 0.1, 0.24];
  const names = { Technology: ['Cloud', 'Devices', 'Services'], 'Financial Services': ['Lending', 'Wealth', 'Payments'], Healthcare: ['Therapies', 'Diagnostics', 'Licensing'], Industrials: ['Air freight', 'Ground', 'Logistics'] }[c.sector] ?? ['Household', 'Food', 'Personal care'];
  const split = (total, tilt) => ({ [names[0]]: total * (a - tilt), [names[1]]: total * b, [names[2]]: total * (1 - a - b + tilt) });
  const quarter = eps / 4;
  return {
    grades: { strongBuy: 2, buy: 6 + Math.round(next() * 14), hold: 4 + Math.round(next() * 8), sell: Math.round(next() * 3), strongSell: 0, consensus: loss ? 'Hold' : 'Buy' },
    targets: { low: price * 0.78, median: price * (0.97 + next() * 0.2), high: price * 1.42 },
    estimates: [0, 1, 2, 3].map((i) => ({ date: `${year - 1 + i}-12-31`, eps: eps * (1 + growth) ** i, revenue: revenue * (1 + growth) ** i })),
    annual,
    ratioHistory: annual.map((y, i) => ({ date: y.date, pe: c.pe * (0.75 + 0.05 * i), pb: c.pb * (0.85 + 0.04 * i) })),
    current: { fcfYield: loss ? -0.08 : 0.8 / c.pe, debtToEquity: 0.4 + next() * 2, interestCoverage: loss ? null : 4 + next() * 9, currentRatio: 0.8 + next() },
    segments: [{ date: annual[0].date, data: split(annual[0].revenue, 0) }, { date: annual[1].date, data: split(annual[1].revenue, 0.02) }],
    earnings: [
      { date: addDays(today, 33), epsActual: null, epsEstimated: quarter * 1.09 },
      ...[58, 149, 240, 331].map((d, i) => ({ date: addDays(today, -d), epsActual: quarter * (i === 2 ? 0.97 : 1.03), epsEstimated: quarter })),
    ],
  };
}
