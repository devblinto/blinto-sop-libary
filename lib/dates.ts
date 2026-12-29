// Dates are stored as timestamps and shown as days in Dhaka, which has no daylight saving time.
const DHAKA = 6 * 36e5;
const DAY = 864e5;

// Public holidays with a fixed date, as month-day. Reminders and escalation don't count them, or weekends.
const HOLIDAYS = new Set(["02-21", "03-26", "04-14", "05-01", "12-16", "12-25"]);

export const dayOf = (s: string) => (s.length <= 10 ? s : new Date(Date.parse(s) + DHAKA).toISOString().slice(0, 10));
export const dhakaToday = (now = Date.now()) => new Date(now + DHAKA).toISOString().slice(0, 10);
export const dhakaHour = (now = Date.now()) => new Date(now + DHAKA).getUTCHours();

const utc = (s: string) => new Date(dayOf(s) + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => iso(new Date(utc(s).getTime() + n * DAY));
export const addMonths = (s: string, n: number) => {
  const d = utc(s), day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return iso(d);
};
export const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / DAY);

export const fmt = (s: string | null | undefined, o: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) =>
  s ? utc(s).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" }).replace("Sept", "Sep") : "";

const isOff = (s: string) => [0, 6].includes(utc(s).getUTCDay()) || HOLIDAYS.has(s.slice(5));

/** Working days from a to b, not counting a. */
export function workDays(a: string, b: string) {
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (!isOff(d)) n++;
  return n;
}

/** "Today", "Yesterday", "3 days ago", then a date. mid: the form for the middle of a sentence. */
export function rel(s: string | null | undefined, today: string, mid = false) {
  if (!s) return "";
  const n = daysBetween(s, today);
  const t = n <= 0 ? "Today" : n === 1 ? "Yesterday" : n < 7 ? `${n} days ago` : n < 14 ? "Last week" : null;
  return t ? (mid ? t.toLowerCase() : t) : fmt(s);
}
