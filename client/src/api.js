// The browser talks to our own server only. Provider keys stay there.
async function get(path, signal) {
  let response;
  try {
    response = await fetch(`/api${path}`, { signal });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Cannot reach the local server. Is it running?');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new Error(body?.message ?? 'Cannot reach the local server. Is it running?');
  }
  return body;
}

export const api = {
  status: (signal) => get('/status', signal),
  search: (q, signal) => get(`/search?q=${encodeURIComponent(q)}`, signal),
  quotes: (tickers, signal) => get(`/quotes?tickers=${encodeURIComponent(tickers.join(','))}`, signal),
  fundamentals: (ticker, signal) => get(`/fundamentals/${encodeURIComponent(ticker)}`, signal),
  research: (ticker, signal) => get(`/research/${encodeURIComponent(ticker)}`, signal),
  market: (signal) => get('/market', signal),
  history: (ticker, signal) => get(`/history/${encodeURIComponent(ticker)}`, signal),
};
