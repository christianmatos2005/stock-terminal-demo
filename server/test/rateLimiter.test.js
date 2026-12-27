import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRateLimiter } from '../src/lib/rateLimiter.js';

test('never exceeds the limit, and urgent calls jump the queue', async () => {
  const limiter = createRateLimiter({ limit: 2, windowMs: 80 });
  const order = [];
  const call = (name, options) => limiter.take(options).then(() => order.push(name));
  const all = [call('a'), call('b'), call('c'), call('d'), call('click', { urgent: true })];
  await sleep(20);
  assert.deepEqual(order, ['a', 'b']);
  await Promise.all(all);
  assert.deepEqual(order, ['a', 'b', 'click', 'c', 'd']);
});
