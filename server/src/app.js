import path from 'node:path';
import { existsSync } from 'node:fs';
import express from 'express';
import { rootDir } from './config.js';
import { ApiError } from './lib/http.js';
import { normalizeTicker } from './lib/symbols.js';

const MAX_TICKERS = 50;

function parseTicker(raw) {
  const ticker = normalizeTicker(raw);
  if (!ticker) throw new ApiError(400, 'BAD_TICKER', 'That is not a valid ticker symbol.');
  return ticker;
}

export function createApp(marketData, config) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Reports only whether keys exist, never their values.
  app.get('/api/status', (req, res) => {
    res.json({ demo: config.demo, polygon: Boolean(config.polygonKey), ratios: Boolean(config.fmpKey || config.secContactEmail) });
  });

  app.get('/api/search', async (req, res) => {
    res.json(await marketData.search(String(req.query.q ?? '').slice(0, 60)));
  });

  app.get('/api/quotes', async (req, res) => {
    const tickers = String(req.query.tickers ?? '').split(',').filter(Boolean).map(parseTicker);
    if (tickers.length > MAX_TICKERS) throw new ApiError(400, 'TOO_MANY', `At most ${MAX_TICKERS} tickers.`);
    res.json(tickers.length ? await marketData.getQuotes(tickers) : { quotes: {}, missing: [] });
  });

  app.get('/api/market', async (req, res) => {
    res.json(await marketData.getMarket());
  });

  app.get('/api/fundamentals/:ticker', async (req, res) => {
    res.json(await marketData.getFundamentals(parseTicker(req.params.ticker)));
  });

  app.get('/api/history/:ticker', async (req, res) => {
    res.json(await marketData.getHistory(parseTicker(req.params.ticker)));
  });

  app.get('/api/research/:ticker', async (req, res) => {
    res.json(await marketData.getResearch(parseTicker(req.params.ticker)));
  });

  app.use('/api', () => {
    throw new ApiError(404, 'NOT_FOUND', 'Unknown API route.');
  });

  const dist = path.join(rootDir, 'client/dist');
  if (existsSync(dist)) app.use(express.static(dist));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      return res.status(error.status).json({ code: error.code, message: error.message });
    }
    console.error(error);
    res.status(500).json({ code: 'INTERNAL', message: 'Something went wrong on the server.' });
  });
  return app;
}
