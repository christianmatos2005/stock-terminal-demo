const MINUS = '\u2212';
const fixed = (digits) => new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const two = fixed(2);
const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const missing = (value) => value === null || value === undefined || !Number.isFinite(value);

export const DASH = '—';
export const price = (value) => (missing(value) ? DASH : two.format(value));
export const ratio = (value) => (missing(value) ? DASH : two.format(value));
export const compact = (value) => (missing(value) ? DASH : compactNumber.format(value));

function signed(value, suffix = '') {
  if (missing(value)) return DASH;
  const text = two.format(Math.abs(value));
  const sign = text === '0.00' ? '' : value > 0 ? '+' : MINUS;
  return `${sign}${text}${suffix}`;
}
export const change = (value) => signed(value);
export const percent = (fraction) => signed(missing(fraction) ? null : fraction * 100, '%');

/** CSS class for a gain or loss. The sign is always shown too. */
export const tone = (value) => (missing(value) || value === 0 ? '' : value > 0 ? 'up' : 'down');

export const day = (date) => new Date(`${date}T00:00:00Z`)
  .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

/** A trade time as New York clock time, with the date if it is not today. */
export function clock(time) {
  const zone = { timeZone: 'America/New_York' };
  const at = new Date(time);
  const today = new Date().toLocaleDateString('en-US', zone) === at.toLocaleDateString('en-US', zone);
  return `${at.toLocaleTimeString('en-US', { ...zone, hour: 'numeric', minute: '2-digit', second: '2-digit' })} ET${today ? '' : `, ${at.toLocaleDateString('en-US', { ...zone, month: 'short', day: 'numeric' })}`}`;
}
