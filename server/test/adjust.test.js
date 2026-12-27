import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAdjustedClose, splitAdjustDividends } from '../src/lib/adjust.js';

const bars = [
  { date: '2026-01-05', close: 100 },
  { date: '2026-01-06', close: 100 },
  { date: '2026-01-07', close: 98 },
  { date: '2026-01-08', close: 98 },
];
const adjusted = (dividends) => addAdjustedClose(bars, dividends).map((b) => b.adjClose);

test('scales closes before the ex-date and leaves later ones alone', () => {
  // $2 dividend, price drops $2: the total return is zero.
  assert.deepEqual(adjusted([{ exDate: '2026-01-07', amount: 2 }]), [98, 98, 98, 98]);
});

test('compounds several dividends, in any input order', () => {
  const [first] = adjusted([{ exDate: '2026-01-08', amount: 9.8 }, { exDate: '2026-01-06', amount: 10 }]);
  assert.ok(Math.abs(first - 100 * 0.9 * 0.9) < 1e-9);
});

test('ignores dividends outside the bars', () => {
  assert.deepEqual(
    adjusted([{ exDate: '2025-12-01', amount: 5 }, { exDate: '2026-02-01', amount: 5 }]),
    [100, 100, 98, 98],
  );
});

test('restates dividends for later splits only', () => {
  const splits = [{ date: '2024-06-10', from: 1, to: 10 }];
  const [before, after] = splitAdjustDividends(
    [{ exDate: '2024-03-05', amount: 0.04 }, { exDate: '2024-06-11', amount: 0.01 }], splits);
  assert.ok(Math.abs(before.amount - 0.004) < 1e-12);
  assert.equal(after.amount, 0.01);
});
