import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparePeriods, extractStatements, ratiosFrom, trailingTwelveMonths } from '../src/lib/fundamentals.js';

const FY = { start: '2025-01-01', end: '2025-12-31', val: 100, filed: '2026-02-10' };
const Q1 = { start: '2026-01-01', end: '2026-03-31', val: 30, filed: '2026-05-01' };
const PRIOR_Q1 = { start: '2025-01-01', end: '2025-03-31', val: 20, filed: '2025-05-01' };
const facts = (tags) => ({
  facts: { 'us-gaap': Object.fromEntries(Object.entries(tags).map(([k, v]) => [k, { units: { USD: v } }])) },
});

test('TTM = last year + this year to date - prior year to date', () => {
  assert.deepEqual(trailingTwelveMonths([FY, Q1, PRIOR_Q1]), { value: 110, end: '2026-03-31' });
});

test('uses the annual figure when it is the latest period', () => {
  assert.deepEqual(trailingTwelveMonths([FY, PRIOR_Q1]), { value: 100, end: '2025-12-31' });
});

test('uses the year-to-date figure when a filing also reports the quarter', () => {
  const half = { start: '2026-01-01', end: '2026-06-30', val: 65 };
  const quarter = { start: '2026-04-01', end: '2026-06-30', val: 35 };
  const priorHalf = { start: '2025-01-01', end: '2025-06-30', val: 45 };
  assert.equal(trailingTwelveMonths([FY, quarter, half, priorHalf]).value, 120);
});

test('gives null when a needed period is missing', () => {
  assert.equal(trailingTwelveMonths([FY, Q1]), null);
  assert.equal(trailingTwelveMonths([]), null);
});

test('restated figures win, and preferred stock is not common equity', () => {
  const s = extractStatements(facts({
    NetIncomeLoss: [FY, { ...FY, val: 90, filed: '2026-04-01' }],
    StockholdersEquity: [{ end: '2025-12-31', val: 500, filed: '2026-02-10' }],
    PreferredStockValue: [{ end: '2025-12-31', val: 50, filed: '2026-02-10' }],
  }), '2026-04-15');
  assert.equal(s.netIncome.value, 90);
  assert.equal(s.equity.value, 450);
});

test('skips a tag the company has stopped using, and rejects old statements', () => {
  const old = { start: '2022-01-01', end: '2022-12-31', val: 7, filed: '2023-02-01' };
  const tags = facts({ NetIncomeLossAvailableToCommonStockholdersBasic: [old], NetIncomeLoss: [FY] });
  assert.equal(extractStatements(tags, '2026-04-15').netIncome.value, 100);
  assert.equal(extractStatements(tags, '2027-04-15').netIncome, null);
});

test('losses and negative equity give no ratio', () => {
  assert.deepEqual(ratiosFrom({ netIncome: { value: -5 }, equity: { value: 50 } }, 100), { pe: null, pb: 2 });
  assert.deepEqual(ratiosFrom({ netIncome: { value: 5 }, equity: { value: -1 } }, 100), { pe: 20, pb: null });
});

test('P/E uses reported earnings per share, unless a split makes it disagree', () => {
  const s = { netIncome: { value: 100 }, equity: null, eps: { value: 10 } };
  assert.equal(ratiosFrom(s, 2100, 200).pe, 20);
  assert.equal(ratiosFrom(s, 2100, 50).pe, 21);
  assert.equal(ratiosFrom({ ...s, eps: null }, 2100, 200).pe, 21);
});

test('compares the year to date with the same months a year earlier', () => {
  const ytd = { start: '2026-01-01', end: '2026-09-30', val: 150 };
  const quarter = { start: '2026-07-01', end: '2026-09-30', val: 60 };
  const before = { start: '2025-01-01', end: '2025-09-30', val: 100 };
  const [now, prior] = comparePeriods(facts({ Revenues: [quarter, ytd, before], NetIncomeLoss: [ytd, before] }), '2026-12-26');
  assert.deepEqual([now.revenue, now.months, now.netIncome, prior.revenue], [150, 9, 150, 100]);
  assert.deepEqual(comparePeriods(facts({ Revenues: [ytd] }), '2026-12-26'), []);
  assert.deepEqual(comparePeriods(facts({ Revenues: [ytd, before] }), '2027-12-26'), []);
});
