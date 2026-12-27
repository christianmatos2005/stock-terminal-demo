import { config } from './config.js';
import { createApp } from './app.js';
import { createMarketData } from './services/marketData.js';

const app = createApp(createMarketData(config), config);

// localhost only: anyone who could reach this port could spend your API quota.
const server = app.listen(config.port, '127.0.0.1', (error) => {
  if (error) {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${config.port} is in use. Close the other program or set PORT in .env.`
      : error.message);
    process.exit(1);
  }
  console.log(`API ready on http://localhost:${config.port}${config.demo ? ' (demo: simulated data)' : ''}`);
  if (!config.polygonKey) console.warn('POLYGON_API_KEY is not set: copy .env.example to .env and add it.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    server.closeAllConnections();
    process.exit(0);
  });
}
