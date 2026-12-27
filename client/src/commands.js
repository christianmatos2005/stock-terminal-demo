// Turns typed text into an action. No side effects, so it is easy to test.

export const RANGES = ['1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y'];
const TICKER = /^(\^(SPX|IXIC|DJI)|[A-Z][A-Z0-9]{0,9}([.\-/][A-Z]{1,3}){0,2})$/;
// Preferred shares and similar, such as BACpL, keep their lower-case letters.
const SPECIAL = /^[A-Z]{1,6}(\.[A-Z]{1,3})?(p[A-Z]?|r|w)$/;
const isTicker = (word) => TICKER.test(word) || SPECIAL.test(word);
const INDEX_NAMES = { SPX: '^SPX', SP500: '^SPX', IXIC: '^IXIC', NASDAQ: '^IXIC', DJI: '^DJI', DJIA: '^DJI' };
const symbol = (word) => (Object.hasOwn(INDEX_NAMES, word) ? INDEX_NAMES[word] : word.replace(/[-/]/g, '.'));
const SORTS = { TICKER: 'ticker', NAME: 'name', LAST: 'price', PRICE: 'price', CHG: 'change', 'CHG%': 'changePct', PCT: 'changePct', PE: 'pe', 'P/E': 'pe', PB: 'pb', 'P/B': 'pb' };

export const HELP = [
  ['AAPL', 'Open a ticker'],
  ['AAPL 5Y ADJ', 'Open its chart: 1M 3M 6M YTD 1Y 3Y 5Y, PRICE or ADJ'],
  ['RES AAPL', 'Research: drivers, valuation, ratings, risks, catalysts'],
  ['OPEN ADD', 'Open a ticker that is also a command word'],
  ['QUOTE AAPL MSFT', 'Print prices and ratios (no tickers: whole watchlist)'],
  ['RET AAPL MSFT SPY', 'Compare total returns side by side'],
  ['FIND apple', 'Search by company name'],
  ['SPX', 'Open an index: SPX, NASDAQ or DJIA'],
  ['MARKET', 'Browse every US-listed security'],
  ['WATCH', 'Return to your watchlist'],
  ['ADD AAPL MSFT', 'Add to the watchlist'],
  ['RM AAPL', 'Remove from the watchlist'],
  ['MOVE AAPL 1', 'Move to a position in the watchlist'],
  ['SORT PE ASC', 'Sort by TICKER NAME LAST CHG PCT PE PB, or SORT OFF'],
  ['CLOSE', 'Close the detail panel'],
  ['CLEAR', 'Clear this output'],
  ['RESET', 'Restore the original watchlist and layout'],
];

const fail = (message) => ({ type: 'error', message });

function tickers(words, { max = 40, optional = false } = {}) {
  const list = [...new Set(words.flatMap((w) => w.split(',')).filter(Boolean))];
  const bad = list.find((w) => !isTicker(w));
  if (bad) return fail(`"${bad}" is not a valid ticker.`);
  if (!list.length && !optional) return fail('Add at least one ticker, for example AAPL.');
  if (list.length > max) return fail(`At most ${max} tickers at a time.`);
  return { tickers: list.map(symbol) };
}
const withTickers = (type, words, options) => {
  const parsed = tickers(words, options);
  return parsed.type === 'error' ? parsed : { type, ...parsed };
};

function open([ticker, ...options]) {
  if (!ticker) return fail('Which ticker? For example: OPEN AAPL');
  const parsed = tickers([ticker]);
  if (parsed.type === 'error') return parsed;
  const action = { type: 'open', ticker: parsed.tickers[0] };
  for (const word of options) {
    if (RANGES.includes(word)) Object.assign(action, { range: word, tab: 'overview' });
    else if (word === 'ADJ') Object.assign(action, { field: 'adjClose', tab: 'overview' });
    else if (word === 'PRICE') Object.assign(action, { field: 'close', tab: 'overview' });
    else return fail(`"${word}" is not a chart option. Use ${RANGES.join(' ')}, PRICE or ADJ.`);
  }
  return action;
}

export function parseCommand(input) {
  const text = input.trim();
  if (!text) return null;
  const [word, ...rest] = text.split(/\s+/).map((w) => (SPECIAL.test(w) ? w : w.toUpperCase()));
  switch (word) {
    case 'HELP': case '?': return { type: 'help' };
    case 'MARKET': return { type: 'list', list: 'market' };
    case 'WATCH': return { type: 'list', list: 'watchlist' };
    case 'CLEAR': case 'CLOSE': case 'RESET': return { type: word.toLowerCase() };
    case 'OPEN': return open(rest);
    case 'RES': {
      const parsed = open(rest.slice(0, 1));
      return parsed.type === 'error' || rest.length > 1 ? fail('Use RES with one ticker, for example RES AAPL') : { ...parsed, tab: 'research' };
    }
    case 'QUOTE': return withTickers('quote', rest, { optional: true });
    case 'RET': return withTickers('returns', rest, { max: 6 });
    case 'ADD': return withTickers('add', rest);
    case 'RM': return withTickers('remove', rest);
    case 'FIND': return rest.length ? { type: 'find', query: text.slice(4).trim() } : fail('Find what? For example: FIND apple');
    case 'MOVE': {
      const position = Number(rest[1]);
      if (rest.length !== 2 || !Number.isInteger(position) || position < 1) return fail('Use MOVE AAPL 1');
      return { ...withTickers('move', [rest[0]]), position };
    }
    case 'SORT': {
      if (rest[0] === 'OFF') return { type: 'sort', id: null, descending: false };
      const id = Object.hasOwn(SORTS, rest[0] ?? '') ? SORTS[rest[0]] : null;
      if (!id || (rest[1] && !['ASC', 'DESC'].includes(rest[1]))) return fail('Use SORT PE, SORT PE ASC or SORT OFF.');
      const isText = id === 'ticker' || id === 'name';
      return { type: 'sort', id, descending: rest[1] ? rest[1] === 'DESC' : !isText };
    }
    default:
      return isTicker(word) ? open([word, ...rest]) : fail(`"${text}" is not a command or ticker. Type HELP.`);
  }
}

/** Fixed-width text table. The first `left` columns align left. */
export function textTable(rows, left = 1) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows.map((r) => r
    .map((cell, i) => (i < left ? String(cell).padEnd(widths[i]) : String(cell).padStart(widths[i])))
    .join('  ').trimEnd()).join('\n');
}
