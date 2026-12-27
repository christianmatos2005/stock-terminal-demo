import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annualize, calculateReturns } from '../src/lib/returns.js';
import { subtractMonths } from '../src/lib/dates.js';

const bar = (date, close, adjClose = close) => ({ date, close, adjClose });
const byPeriod = (bars) => Object.fromEntries(calculateReturns(bars).map((r) => [r.period, r]));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

// Ends Wednesday 17 June 2026. Every expected value below is worked out by hand.
const BARS = [
  bar('2021-06-17', 50, 40),
  bar('2023-06-16', 80, 64), // Friday: the 3Y start, 17 June 2023, is a Saturday
  bar('2025-06-17', 100, 96),
  bar('2025-12-31', 110, 107),
  bar('2026-03-17', 125, 124),
  bar('2026-05-15', 90, 89), // Friday: the 1M start, 17 May, is a Sunday
  bar('2026-06-10', 118, 118),
  bar('2026-06-17', 128, 128),
];

test('calculates every period from adjusted closes', () => {
  const r = byPeriod(BARS);
  near(r['1W'].total, 128 / 118 - 1);
  near(r['1M'].total, 128 / 89 - 1);
  near(r['3M'].total, 128 / 124 - 1);
  near(r.YTD.total, 128 / 107 - 1);
  near(r['1Y'].total, 128 / 96 - 1);
  near(r['3Y'].total, 1.0); // 64 -> 128
  near(r['5Y'].total, 2.2); // 40 -> 128
});

test('price return leaves dividends out', () => {
  const r = byPeriod(BARS);
  near(r['1Y'].price, 0.28);
  near(r['5Y'].price, 1.56);
});

test('annualizes 3Y and 5Y only', () => {
  const r = byPeriod(BARS);
  near(r['3Y'].annualized, 2 ** (1 / 3) - 1);
  near(r['5Y'].annualized, 3.2 ** (1 / 5) - 1);
  for (const id of ['1W', '1M', '3M', 'YTD', '1Y']) assert.equal(r[id].annualized, null);
  near(annualize(0.21, 2), 0.1);
});

test('uses the last close on or before a weekend or holiday start date', () => {
  const r = byPeriod(BARS);
  assert.equal(r['3Y'].startDate, '2023-06-16');
  assert.equal(r['1M'].startDate, '2026-05-15');
});

test('gives null, not a shorter-window figure, when history is too short', () => {
  const r = byPeriod(BARS.slice(2));
  assert.equal(r['3Y'].total, null);
  assert.equal(r['5Y'].annualized, null);
  assert.notEqual(r['1Y'].total, null);
});

test('gives null when the nearest earlier close is stale', () => {
  const r = byPeriod([bar('2026-01-02', 10), bar('2026-06-17', 20)]);
  assert.equal(r['1M'].total, null);
});

test('handles empty and single-bar history', () => {
  assert.ok(calculateReturns([]).every((r) => r.total === null));
  assert.ok(calculateReturns([bar('2026-06-17', 10)]).every((r) => r.total === null));
});

test('month arithmetic clamps to the end of shorter months', () => {
  assert.equal(subtractMonths('2026-03-31', 1), '2026-02-28');
  assert.equal(subtractMonths('2024-03-31', 1), '2024-02-29');
  assert.equal(subtractMonths('2024-02-29', 12), '2023-02-28');
  assert.equal(subtractMonths('2026-01-15', 3), '2025-10-15');
});
