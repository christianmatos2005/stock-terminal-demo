// Dates are plain 'YYYY-MM-DD' strings, so no calculation depends on the
// time zone of the machine running the server.

const DAY_MS = 86_400_000;
const toMs = (date) => Date.parse(`${date}T00:00:00Z`);
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (date, days) => fromMs(toMs(date) + days * DAY_MS);
export const daysBetween = (from, to) => Math.round((toMs(to) - toMs(from)) / DAY_MS);

/** Go back whole months, clamping to month end: 31 Mar - 1M = 28/29 Feb. */
export function subtractMonths(date, months) {
  const [y, m, d] = date.split('-').map(Number);
  const index = y * 12 + (m - 1) - months;
  const year = Math.floor(index / 12);
  const month = index - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromMs(Date.UTC(year, month, Math.min(d, lastDay)));
}

const newYork = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** The New York calendar date and minutes past midnight for a timestamp. */
export function newYorkTime(ms = Date.now()) {
  const p = Object.fromEntries(newYork.formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export function isWeekend(date) {
  const day = new Date(toMs(date)).getUTCDay();
  return day === 0 || day === 6;
}
