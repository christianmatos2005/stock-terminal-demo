/**
 * Allows at most `limit` calls in any `windowMs`. Waiting calls start in order,
 * except that urgent ones (something the user just clicked) go first.
 * limit = 0 means unlimited.
 */
export function createRateLimiter({ limit, windowMs = 60_000 }) {
  const started = [];
  const queues = { urgent: [], normal: [] };
  let timer = null;

  function drain() {
    timer = null;
    const now = Date.now();
    while (started.length && now - started[0] >= windowMs) started.shift();
    while (queues.urgent.length || queues.normal.length) {
      if (limit && started.length >= limit) {
        timer = setTimeout(drain, windowMs - (now - started[0]) + 5);
        return;
      }
      if (limit) started.push(now);
      (queues.urgent.shift() ?? queues.normal.shift())();
    }
  }

  return {
    take({ urgent = false } = {}) {
      return new Promise((resolve) => {
        queues[urgent ? 'urgent' : 'normal'].push(resolve);
        if (!timer) drain();
      });
    },
    get waiting() {
      return queues.urgent.length + queues.normal.length;
    },
  };
}
