/** The indexes the app shows. A caret keeps them apart from ordinary tickers. */
export const INDEXES = {
  '^SPX': { name: 'S&P 500', fmp: '^GSPC' },
  '^IXIC': { name: 'NASDAQ Composite', fmp: '^IXIC' },
  '^DJI': { name: 'Dow Jones Industrial Average', fmp: '^DJI' },
};

const COMMON = /^[A-Z][A-Z0-9]{0,9}(\.[A-Z]{1,3}){0,2}$/;
// Polygon marks preferred shares, rights and similar with lower-case letters
// inside the symbol, such as BACpL, so the case of these has to be kept.
const SPECIAL = /^[A-Z]{1,6}(\.[A-Z]{1,3})?(p[A-Z]?|r|w)$/;

/** The symbol in Polygon's form, or null if it is not one. */
export function normalizeTicker(raw) {
  const text = String(raw).trim();
  if (SPECIAL.test(text)) return text;
  const upper = text.toUpperCase();
  if (Object.hasOwn(INDEXES, upper)) return upper;
  const ticker = upper.replace(/[-/]/g, '.');
  return COMMON.test(ticker) ? ticker : null;
}
