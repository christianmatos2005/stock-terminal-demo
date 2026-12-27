# Stock Terminal

**[Open the live demo](https://christianmatos2005.github.io/stock-terminal-demo/)**
(simulated companies and prices, no sign-in needed)

A command-driven stock and ETF terminal that runs on your own computer. It has a
watchlist with prices and valuation ratios, a detail panel with a price chart
and historical total returns, and a command line that controls all of it.

**Stack:** React, Vite, Node, Express, TradingView Lightweight Charts.

## Try it without API keys

Needs [Node.js](https://nodejs.org) 22.12 or newer.

```
npm install
npm run demo
```

Open http://localhost:5173. The demo uses invented companies and prices, and
says so on screen.

## Use real data

1. Copy `.env.example` to `.env`.
2. Set `POLYGON_API_KEY` (required) and `FMP_API_KEY` (recommended).
3. Run `npm run dev` and open http://localhost:5173.

Restart after changing `.env`. If you upgrade a data plan, also delete
`server/.cache`.

| Variable | Needed? | Purpose |
|---|---|---|
| `POLYGON_API_KEY` | Yes | Search, prices, history, dividends |
| `FMP_API_KEY` | Recommended | P/E, P/B, company profiles, backup for long history |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Optional | Live prices, refreshed every 5 seconds while the market is open |
| `SEC_CONTACT_EMAIL` | Optional | Backup P/E and P/B from SEC filings; the SEC asks for a contact email |
| `POLYGON_CALLS_PER_MINUTE` | Optional | Default 5 (free plan); 0 means no limit |
| `POLYGON_BASE_URL`, `FMP_BASE_URL`, `PORT` | Optional | Defaults are in `.env.example` |

## Run it in GitHub Codespaces

This works from any browser, including an iPad.

1. In your GitHub settings, under Codespaces, add the keys as secrets using the
   variable names above, and give this repository access to them.
2. On the repository page choose **Code**, **Codespaces**, **Create codespace**.
3. When setup finishes, the app opens from port 3001. Keep that port private.

## Run it as an app

`npm run app` builds everything and serves it from http://localhost:3001. Open
that in Chrome or Edge and choose **Install** in the address bar to give it its
own window and icon. The server must be running when you open the app.

## Commands

Type `HELP` for the full list. Up and down arrows recall earlier commands.

| Command | Does |
|---|---|
| `AAPL` or `AAPL 5Y ADJ` | Opens a ticker, optionally with chart settings |
| `RET AAPL MSFT SPY` | Compares total returns side by side |
| `QUOTE` | Prints prices and ratios for the watchlist |
| `ADD`, `RM`, `MOVE`, `SORT` | Edits the watchlist |
| `RES AAPL` | Drivers, valuation, analyst ratings, risks and catalysts |
| `FIND apple` | Searches by company name |

Drag the edges between panes to resize them. The watchlist and layout are saved
in your browser, and `RESET` restores the defaults. To add a command, edit
`client/src/commands.js` and `actions` in `client/src/App.jsx`.

Run the tests with `npm test`. `npm run build:web-demo` makes a single HTML file
(`client/dist-web-demo/index.html`) with simulated data that opens on any device.
`npm run build:pages` does the same and copies it to `docs/`, which GitHub Pages
serves as the live demo.

## How the numbers are calculated

**Adjusted close.** Polygon's prices are adjusted for splits but not dividends.
Each close before an ex-dividend date is multiplied by
`1 - dividend / previous close`, which treats dividends as reinvested on the
ex-date (`server/src/lib/adjust.js`).

**Returns.** `latest adjusted close / starting adjusted close - 1`
(`server/src/lib/returns.js`).
- The start is the last close on or before the period's start date. YTD starts
  from the final close of the prior year.
- 3Y and 5Y are cumulative and annualized: `(1 + cumulative)^(1 / years) - 1`.
- If the history is too short, the table shows a dash. It never relabels a
  shorter period.
- "Price" excludes dividends. "Total return" includes them.

**P/E and P/B.** Trailing twelve months, from FMP. If FMP has none, they are
calculated from SEC filings as price / diluted earnings per share, and market cap
/ common equity. Negative values and funds show a dash.

**Reused tickers.** Some tickers belonged to another company before. Prices from
before a long gap in trading, or before the listing date, are dropped. A ticker
that changes hands without a gap is not detected.

**Research tab.** `server/src/lib/research.js` applies fixed rules to FMP's
analyst ratings, targets, estimates and financial statements, plus price history.
Each line shows the number behind it. For example, "Priced above its own history"
appears when P/E is more than 20% above its average at recent fiscal year ends.
It does not cover things numbers cannot show, such as lawsuits or management.

## Where data comes from

`server/src/services/marketData.js` is the only file that knows about providers.
To swap one, change its section there.

| Data | First choice | Backup |
|---|---|---|
| Watchlist prices | Alpaca live trades, or Polygon snapshot (paid) | Polygon end-of-day closes |
| History | Polygon | FMP, whenever it reaches further back than your Polygon plan |
| P/E and P/B | FMP | SEC EDGAR |
| Research | FMP and price history | SEC EDGAR, for growth, margins and earnings |
| Name, type, market cap | FMP | Polygon |

Calls are cached and rate limited, and whatever you just clicked goes first.

## Security

Keys are read by the server from `.env`, which git ignores, and are sent to
providers in headers rather than URLs. The browser never receives them. The
server accepts connections from this computer only.

## Limits

- Without Alpaca keys, free prices are end-of-day. The top right shows which you have.
- Alpaca's free live prices come from one exchange, IEX. They are real trades but
  can differ by a few cents from other sites, and thinly traded stocks update less.
- The chart and returns table always use official closing prices.
- Free plans limit calls, history and which symbols are covered.
- For research and education, not investment advice.

Charts by [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts).

## US market list and indexes

- The **US market** tab lists every active US-listed security: stocks, ETFs,
  preferred shares, warrants and units. Over-the-counter stocks are not included.
  Prices are the last close.
- Names load the first time you open it. On a free plan this takes about three
  minutes, then they are kept for a week.
- The S&P 500, NASDAQ Composite and Dow come from FMP and refresh every 30 minutes
  while the market is open. They need `FMP_API_KEY`.
- FMP's free plan allows about 250 calls a day. Opening a stock for the first time
  uses about ten, so expect roughly 20 new stocks a day with full research.
