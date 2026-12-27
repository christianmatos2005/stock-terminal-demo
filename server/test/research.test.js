import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildResearch, priceRisk } from '../src/lib/research.js';

const day = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const bars = Array.from({ length: 100 }, (_, i) => ({ date: day(i), adjClose: i === 50 ? 75 : 100 }));
const base = {
  type: 'STOCK', today: '2026-06-01', price: 100, beta: 1, sector: 'Technology', currency: 'USD', bars, returns: [],
  grades: { strongBuy: 1, buy: 2, hold: 1, sell: 0, strongSell: 0, consensus: 'Buy' },
  targets: { low: 80, median: 120, high: 150 },
  estimates: [{ date: '2025-12-31', eps: 4, revenue: 121 }, { date: '2026-12-31', eps: 5, revenue: 132 }],
  annual: [
    { date: '2025-12-31', revenue: 120, operatingIncome: 30, netIncome: 20, eps: 4, shares: 10 },
    { date: '2024-12-31', revenue: 100, operatingIncome: 20, netIncome: 15, eps: 3, shares: 10.1 },
  ],
  ratioHistory: [20, 20, 20].map((pe) => ({ pe, pb: 4 })),
  current: { pe: 25, pb: 4, fcfYield: 0.03, debtToEquity: 0.5, interestCoverage: 10, currentRatio: 1.5 },
  segments: [{ date: '2025-12-31', data: { A: 70, B: 50 } }, { date: '2024-12-31', data: { A: 55, B: 45 } }],
  earnings: [
    { date: '2026-07-20', epsActual: null, epsEstimated: 1.1 },
    { date: '2026-04-20', epsActual: 1, epsEstimated: 0.9 }, { date: '2026-01-20', epsActual: 1, epsEstimated: 0.9 },
    { date: '2025-10-20', epsActual: 1, epsEstimated: 0.9 }, { date: '2025-07-21', epsActual: 1, epsEstimated: 1.2 },
  ],
};
const titles = (list) => list.map((x) => x.title);

test('drivers state the figures behind them', () => {
  const { drivers } = buildResearch(base);
  assert.deepEqual(titles(drivers), ['A led growth', 'Revenue growth', 'Improving margins']);
  assert.match(drivers[0].detail, /\+27\.3%.*58% of revenue/);
  assert.match(drivers[1].detail, /\+20\.0% in FY2025\. Analysts expect \+10\.0% in FY2026/);
  assert.match(drivers[2].detail, /from 20\.0% to 25\.0%/);
});

test('valuation, analysts and catalysts', () => {
  const r = buildResearch(base);
  assert.deepEqual(r.valuation.map((v) => v.value), [25, 4, 20, 0.03]);
  assert.equal(r.valuation[0].average, 20);
  assert.equal(r.analysts.count, 4);
  assert.ok(Math.abs(r.analysts.targets.upside - 0.2) < 1e-12);
  assert.equal(r.catalysts[0].date, '2026-07-20');
  assert.match(r.catalysts[0].detail, /\$1\.10 a share, \+10\.0% on a year earlier/);
  assert.match(r.catalysts[1].detail, /3 of the last 4/);
});

test('risks appear only when their rule is met', () => {
  const healthy = titles(buildResearch({ ...base, segments: [] }).risks);
  assert.ok(healthy.includes('Priced above its own history'));
  assert.ok(!healthy.includes('High debt'));
  const indebted = { ...base, current: { ...base.current, debtToEquity: 3, interestCoverage: 2 } };
  assert.ok(titles(buildResearch(indebted).risks).includes('Thin interest cover'));
  assert.ok(!titles(buildResearch({ ...indebted, sector: 'Financial Services' }).risks).includes('Thin interest cover'));
});

test('a bank: gross and net revenue are never compared, adjustments are not segments', () => {
  const bank = buildResearch({
    ...base, sector: 'Financial Services',
    estimates: [{ date: '2025-12-31', eps: 4, revenue: 80 }, { date: '2026-12-31', eps: 5, revenue: 88 }],
    segments: [
      { date: '2025-12-31', data: { Lending: 60, 'Segment Reporting, Reconciling Item, Corporate Nonsegment': 5 } },
      { date: '2024-12-31', data: { Lending: 50, 'Segment Reporting, Reconciling Item, Corporate Nonsegment': 30 } },
    ],
  });
  const all = [...bank.drivers, ...bank.risks, ...bank.catalysts];
  assert.ok(!titles(all).includes('Revenue expected to fall'));
  assert.ok(!all.some((x) => /Reconciling/.test(x.title + x.detail)));
  assert.equal(bank.drivers[0].title, 'Lending led growth');
  assert.doesNotMatch(bank.drivers[1].detail, /Analysts/);
  assert.ok(!bank.valuation.some((v) => v.label.startsWith('Free cash')));
});

test('segments that do not add up to revenue are ignored', () => {
  const r = buildResearch({ ...base, segments: base.segments.map((s) => ({ ...s, data: { A: s.data.A * 2, B: s.data.B * 2 } })) });
  assert.equal(r.drivers[0].title, 'Revenue growth');
});

test('no US-dollar figures for a company that reports in another currency', () => {
  const r = buildResearch({ ...base, currency: 'EUR' });
  assert.ok(!r.valuation.some((v) => v.label.includes('estimate')));
  assert.ok(![...r.drivers, ...r.catalysts].some((x) => x.detail.includes('$')));
});

test('missing data gives empty sections, not guesses', () => {
  const r = buildResearch({ ...base, grades: null, targets: null, estimates: [], annual: [], ratioHistory: [], current: {}, segments: [], earnings: [] });
  assert.deepEqual([r.drivers, r.valuation, r.analysts, r.catalysts], [[], [], null, []]);
  assert.deepEqual(titles(r.risks).at(-1), 'Past worst fall');
});

test('price risk finds the worst fall from a peak', () => {
  const { worst } = priceRisk(bars);
  assert.equal(worst.drop, -0.25);
  assert.equal(worst.to, day(50));
});
