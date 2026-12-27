import { setTimeout as sleep } from 'node:timers/promises';

/** An error whose message is safe to show in the browser. */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** GET JSON with a timeout, retrying rate limits and temporary failures. */
export async function getJson(url, { headers, name, beforeAttempt, retryMs = 1000, timeoutMs = 20_000 }) {
  for (let attempt = 0; ; attempt++) {
    await beforeAttempt?.();
    const canRetry = attempt < 2;
    let response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) return await response.json();
    } catch (error) {
      if (canRetry) {
        await sleep(retryMs * 2 ** attempt);
        continue;
      }
      const timedOut = error.name === 'TimeoutError';
      throw new ApiError(502, 'UPSTREAM_UNREACHABLE',
        timedOut ? `${name} took too long to respond.` : `Could not reach ${name}. Check your connection.`);
    }

    await response.body?.cancel();
    const { status } = response;
    if (canRetry && (status === 429 || status >= 500)) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const fallback = status === 429 ? 15 * retryMs : retryMs * 2 ** attempt;
      await sleep(retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : fallback);
      continue;
    }
    if (status === 401) throw new ApiError(502, 'BAD_KEY', `${name} rejected the API key. Check it in .env and restart.`);
    if (status === 402 || status === 403) throw new ApiError(502, 'NOT_IN_PLAN', `Your ${name} plan does not include this data.`);
    if (status === 404) throw new ApiError(404, 'NOT_FOUND', `${name} has no data for this symbol.`);
    if (status === 429) throw new ApiError(503, 'RATE_LIMITED', `${name} call limit reached. Try again in a minute.`);
    throw new ApiError(502, 'UPSTREAM_ERROR', `${name} returned an error (HTTP ${status}).`);
  }
}
