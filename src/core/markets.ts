/**
 * Exchange calendars for the Live view: regular hours in each exchange's own time zone,
 * weekends, public holidays and scheduled early closes, worked out from rules so they
 * do not need a yearly update. Pre- and after-hours trading is not counted as open.
 *
 * The rules cover the exchanges in the ticker directory. A symbol on any other exchange
 * falls back to the session Yahoo reports, which knows the hours but not the holidays.
 */

export type MarketId = 'US' | 'XETRA' | 'LSE' | 'EURONEXT' | 'MILAN' | 'SIX' | 'BME' | 'STO' | 'HEL' | 'JPX' | 'CRYPTO' | 'FX';

interface Session {
  open: string;
  close: string;
}

export interface MarketDef {
  id: MarketId;
  /** How people know it: "New York (NYSE and Nasdaq)". */
  name: string;
  tz: string;
  /** Regular sessions on a full trading day; Tokyo has a lunch break between two. */
  sessions: Session[];
  /** Trades around the clock: every day (crypto), or Sunday evening to Friday evening in New York (currencies). */
  always?: '24/7' | '24/5';
  holidays?: (year: number) => Map<string, string>;
  /** Scheduled early closes: date to closing time and the reason. */
  earlyCloses?: (year: number) => Map<string, { close: string; name: string }>;
}

/* ----------------------------------------------------------------- dates */

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** 0 = Sunday ... 6 = Saturday, for a calendar date (no time zone involved). */
export const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const shift = (y: number, m: number, d: number, days: number): [number, number, number] => {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
};
const isoShift = (y: number, m: number, d: number, days: number) => isoDate(...shift(y, m, d, days));

/** Easter Sunday (Gregorian), by the anonymous algorithm. */
export function easter(y: number): [number, number] {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return [Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1];
}
const easterShift = (y: number, days: number) => {
  const [m, d] = easter(y);
  return isoShift(y, m, d, days);
};

/** The n-th given weekday of a month (n = 1 for the first). */
function nthWeekday(y: number, m: number, wd: number, n: number): string {
  const first = weekday(y, m, 1);
  return isoDate(y, m, 1 + ((wd - first + 7) % 7) + 7 * (n - 1));
}
function lastWeekday(y: number, m: number, wd: number): string {
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = weekday(y, m, days);
  return isoDate(y, m, days - ((last - wd + 7) % 7));
}
const weekdayOnly = (y: number, m: number, d: number) => {
  const w = weekday(y, m, d);
  return w !== 0 && w !== 6;
};

/* ---------------------------------------------------------- calendars */

function usHolidays(y: number): Map<string, string> {
  const h = new Map<string, string>();
  // New Year's Day on a Saturday is not moved to the Friday before (NYSE rule 7.2).
  const ny = weekday(y, 1, 1);
  if (ny !== 6) h.set(ny === 0 ? isoDate(y, 1, 2) : isoDate(y, 1, 1), "New Year's Day");
  h.set(nthWeekday(y, 1, 1, 3), 'Martin Luther King Jr. Day');
  h.set(nthWeekday(y, 2, 1, 3), "Washington's Birthday");
  h.set(easterShift(y, -2), 'Good Friday');
  h.set(lastWeekday(y, 5, 1), 'Memorial Day');
  const observed = (m: number, d: number) => {
    const w = weekday(y, m, d);
    return w === 6 ? isoShift(y, m, d, -1) : w === 0 ? isoShift(y, m, d, 1) : isoDate(y, m, d);
  };
  if (y >= 2022) h.set(observed(6, 19), 'Juneteenth');
  h.set(observed(7, 4), 'Independence Day');
  h.set(nthWeekday(y, 9, 1, 1), 'Labor Day');
  h.set(nthWeekday(y, 11, 4, 4), 'Thanksgiving Day');
  h.set(observed(12, 25), 'Christmas Day');
  // Unscheduled closures that are already history.
  if (y === 2025) h.set('2025-01-09', 'National Day of Mourning for Jimmy Carter');
  return h;
}

function usEarlyCloses(y: number) {
  const e = new Map<string, { close: string; name: string }>();
  const monThu = (m: number, d: number) => {
    const w = weekday(y, m, d);
    return w >= 1 && w <= 4;
  };
  if (monThu(7, 3)) e.set(isoDate(y, 7, 3), { close: '13:00', name: 'the day before Independence Day' });
  const thanks = nthWeekday(y, 11, 4, 4);
  e.set(isoShift(y, 11, +thanks.slice(8), 1), { close: '13:00', name: 'the day after Thanksgiving' });
  if (monThu(12, 24)) e.set(isoDate(y, 12, 24), { close: '13:00', name: 'Christmas Eve' });
  return e;
}

/** Fixed-date holidays shared by most European exchanges, plus Good Friday and Easter Monday. */
function european(y: number, extra: [number, number, string][] = []): Map<string, string> {
  const h = new Map<string, string>();
  h.set(isoDate(y, 1, 1), "New Year's Day");
  h.set(easterShift(y, -2), 'Good Friday');
  h.set(easterShift(y, 1), 'Easter Monday');
  for (const [m, d, name] of extra) h.set(isoDate(y, m, d), name);
  // A holiday on a weekend is simply a weekend on the continent: no substitute day.
  for (const k of [...h.keys()]) if (!weekdayOnly(+k.slice(0, 4), +k.slice(5, 7), +k.slice(8))) h.delete(k);
  return h;
}

function lseHolidays(y: number): Map<string, string> {
  const h = new Map<string, string>();
  const ny = weekday(y, 1, 1);
  h.set(ny === 6 ? isoDate(y, 1, 3) : ny === 0 ? isoDate(y, 1, 2) : isoDate(y, 1, 1), "New Year's Day");
  h.set(easterShift(y, -2), 'Good Friday');
  h.set(easterShift(y, 1), 'Easter Monday');
  h.set(nthWeekday(y, 5, 1, 1), 'Early May bank holiday');
  h.set(lastWeekday(y, 5, 1), 'Spring bank holiday');
  h.set(lastWeekday(y, 8, 1), 'Summer bank holiday');
  // Christmas and Boxing Day move to the next free weekdays when they fall on a weekend.
  const xmas = weekday(y, 12, 25);
  const days: Record<number, [number, number]> = { 5: [25, 28], 6: [27, 28], 0: [27, 26] };
  const [c, b] = days[xmas] ?? [25, 26];
  h.set(isoDate(y, 12, c), 'Christmas Day');
  h.set(isoDate(y, 12, b), 'Boxing Day');
  // One-off bank holidays that are already history.
  if (y === 2023) h.set('2023-05-08', 'Coronation bank holiday');
  return h;
}

function christmasEveEarly(close: string) {
  return (y: number) => {
    const e = new Map<string, { close: string; name: string }>();
    if (weekdayOnly(y, 12, 24)) e.set(isoDate(y, 12, 24), { close, name: 'Christmas Eve' });
    if (weekdayOnly(y, 12, 31)) e.set(isoDate(y, 12, 31), { close, name: "New Year's Eve" });
    return e;
  };
}

/** Midsummer Eve: the Friday between 19 and 25 June. */
const midsummerEve = (y: number): [number, number, string] => [6, 19 + ((5 - weekday(y, 6, 19) + 7) % 7), 'Midsummer Eve'];
const ascension = (y: number): [number, number, string] => {
  const [m, d] = easter(y);
  const [, mm, dd] = shift(y, m, d, 39);
  return [mm, dd, 'Ascension Day'];
};
const whitMonday = (y: number): [number, number, string] => {
  const [m, d] = easter(y);
  const [, mm, dd] = shift(y, m, d, 50);
  return [mm, dd, 'Whit Monday'];
};

/** Japanese national holidays, with substitute and "citizens'" days, plus the exchange's year-end break. */
export function jpxHolidays(y: number): Map<string, string> {
  const nat = new Map<string, string>();
  const add = (iso: string, name: string) => nat.set(iso, name);
  add(isoDate(y, 1, 1), "New Year's Day");
  add(nthWeekday(y, 1, 1, 2), 'Coming of Age Day');
  add(isoDate(y, 2, 11), 'National Foundation Day');
  add(isoDate(y, 2, 23), "Emperor's Birthday");
  const k = y - 1980;
  add(isoDate(y, 3, Math.floor(20.8431 + 0.242194 * k - Math.floor(k / 4))), 'Vernal Equinox Day');
  add(isoDate(y, 4, 29), 'Showa Day');
  add(isoDate(y, 5, 3), 'Constitution Memorial Day');
  add(isoDate(y, 5, 4), 'Greenery Day');
  add(isoDate(y, 5, 5), "Children's Day");
  add(nthWeekday(y, 7, 1, 3), 'Marine Day');
  add(isoDate(y, 8, 11), 'Mountain Day');
  add(nthWeekday(y, 9, 1, 3), 'Respect for the Aged Day');
  add(isoDate(y, 9, Math.floor(23.2488 + 0.242194 * k - Math.floor(k / 4))), 'Autumnal Equinox Day');
  add(nthWeekday(y, 10, 1, 2), 'Sports Day');
  add(isoDate(y, 11, 3), 'Culture Day');
  add(isoDate(y, 11, 23), 'Labour Thanksgiving Day');
  // A day between two holidays is a holiday too.
  for (const iso of [...nat.keys()]) {
    const [yy, mm, dd] = [+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8)];
    const next = isoShift(yy, mm, dd, 1);
    const after = isoShift(yy, mm, dd, 2);
    const [ny, nm, nd] = shift(yy, mm, dd, 1);
    if (!nat.has(next) && nat.has(after) && weekday(ny, nm, nd) !== 0) nat.set(next, "Citizens' Holiday");
  }
  // A holiday on a Sunday moves to the next day that is not already a holiday.
  for (const iso of [...nat.keys()]) {
    const [yy, mm, dd] = [+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8)];
    if (weekday(yy, mm, dd) !== 0) continue;
    let n = 1;
    while (nat.has(isoShift(yy, mm, dd, n))) n++;
    nat.set(isoShift(yy, mm, dd, n), 'Substitute holiday');
  }
  nat.set(isoDate(y, 1, 2), 'New Year holidays');
  nat.set(isoDate(y, 1, 3), 'New Year holidays');
  nat.set(isoDate(y, 12, 31), 'New Year holidays');
  return nat;
}

const EU = { open: '09:00', close: '17:30' };

export const MARKETS: Record<MarketId, MarketDef> = {
  US: { id: 'US', name: 'New York (NYSE and Nasdaq)', tz: 'America/New_York', sessions: [{ open: '09:30', close: '16:00' }], holidays: usHolidays, earlyCloses: usEarlyCloses },
  XETRA: {
    id: 'XETRA',
    name: 'Frankfurt (Xetra)',
    tz: 'Europe/Berlin',
    sessions: [EU],
    holidays: (y) => european(y, [[5, 1, 'Labour Day'], [12, 24, 'Christmas Eve'], [12, 25, 'Christmas Day'], [12, 26, 'Boxing Day'], [12, 31, "New Year's Eve"]]),
  },
  LSE: { id: 'LSE', name: 'London Stock Exchange', tz: 'Europe/London', sessions: [{ open: '08:00', close: '16:30' }], holidays: lseHolidays, earlyCloses: christmasEveEarly('12:30') },
  EURONEXT: {
    id: 'EURONEXT',
    name: 'Euronext (Paris, Amsterdam, Brussels, Lisbon)',
    tz: 'Europe/Paris',
    sessions: [EU],
    holidays: (y) => european(y, [[5, 1, 'Labour Day'], [12, 25, 'Christmas Day'], [12, 26, 'Boxing Day']]),
    earlyCloses: christmasEveEarly('14:05'),
  },
  MILAN: {
    id: 'MILAN',
    name: 'Milan (Euronext Milan)',
    tz: 'Europe/Rome',
    sessions: [EU],
    holidays: (y) => european(y, [[5, 1, 'Labour Day'], [8, 15, 'Assumption Day'], [12, 24, 'Christmas Eve'], [12, 25, 'Christmas Day'], [12, 26, "St Stephen's Day"], [12, 31, "New Year's Eve"]]),
  },
  SIX: {
    id: 'SIX',
    name: 'Zurich (SIX Swiss Exchange)',
    tz: 'Europe/Zurich',
    sessions: [EU],
    holidays: (y) =>
      european(y, [[1, 2, "Berchtold's Day"], ascension(y), whitMonday(y), [5, 1, 'Labour Day'], [8, 1, 'Swiss National Day'], [12, 24, 'Christmas Eve'], [12, 25, 'Christmas Day'], [12, 26, "St Stephen's Day"], [12, 31, "New Year's Eve"]]),
  },
  BME: {
    id: 'BME',
    name: 'Madrid (BME)',
    tz: 'Europe/Madrid',
    sessions: [EU],
    holidays: (y) => european(y, [[5, 1, 'Labour Day'], [12, 25, 'Christmas Day'], [12, 26, "St Stephen's Day"]]),
    earlyCloses: christmasEveEarly('14:00'),
  },
  STO: {
    id: 'STO',
    name: 'Stockholm (Nasdaq Stockholm)',
    tz: 'Europe/Stockholm',
    sessions: [EU],
    holidays: (y) =>
      european(y, [[1, 6, 'Epiphany'], [5, 1, 'May Day'], ascension(y), [6, 6, 'National Day'], midsummerEve(y), [12, 24, 'Christmas Eve'], [12, 25, 'Christmas Day'], [12, 26, 'Boxing Day'], [12, 31, "New Year's Eve"]]),
  },
  HEL: {
    id: 'HEL',
    name: 'Helsinki (Nasdaq Helsinki)',
    tz: 'Europe/Helsinki',
    sessions: [{ open: '10:00', close: '18:30' }],
    holidays: (y) =>
      european(y, [[1, 6, 'Epiphany'], [5, 1, 'May Day'], ascension(y), midsummerEve(y), [12, 6, 'Independence Day'], [12, 24, 'Christmas Eve'], [12, 25, 'Christmas Day'], [12, 26, "St Stephen's Day"], [12, 31, "New Year's Eve"]]),
  },
  JPX: {
    id: 'JPX',
    name: 'Tokyo Stock Exchange',
    tz: 'Asia/Tokyo',
    sessions: [
      { open: '09:00', close: '11:30' },
      { open: '12:30', close: '15:30' },
    ],
    holidays: jpxHolidays,
  },
  CRYPTO: { id: 'CRYPTO', name: 'Crypto (trades around the clock)', tz: 'UTC', sessions: [{ open: '00:00', close: '24:00' }], always: '24/7' },
  FX: { id: 'FX', name: 'Currencies (Sunday evening to Friday evening, New York time)', tz: 'America/New_York', sessions: [{ open: '00:00', close: '24:00' }], always: '24/5' },
};

const SUFFIX: Record<string, MarketId> = {
  DE: 'XETRA',
  F: 'XETRA',
  L: 'LSE',
  PA: 'EURONEXT',
  AS: 'EURONEXT',
  BR: 'EURONEXT',
  LS: 'EURONEXT',
  MI: 'MILAN',
  SW: 'SIX',
  MC: 'BME',
  ST: 'STO',
  HE: 'HEL',
  T: 'JPX',
};

const INDEX: Record<string, MarketId> = {
  '^GSPC': 'US',
  '^DJI': 'US',
  '^IXIC': 'US',
  '^NDX': 'US',
  '^RUT': 'US',
  '^VIX': 'US',
  '^NYA': 'US',
  '^SP400': 'US',
  '^SP600': 'US',
  '^W5000': 'US',
  '^GDAXI': 'XETRA',
  '^MDAXI': 'XETRA',
  // Euro Stoxx indexes are calculated on Eurex trading days, which follow the Xetra holidays.
  '^STOXX50E': 'XETRA',
  '^STOXX': 'XETRA',
  '^FTSE': 'LSE',
  '^FTMC': 'LSE',
  '^FCHI': 'EURONEXT',
  '^AEX': 'EURONEXT',
  '^BFX': 'EURONEXT',
  '^SSMI': 'SIX',
  '^IBEX': 'BME',
  '^OMX': 'STO',
  '^OMXH25': 'HEL',
  '^N225': 'JPX',
};

const CRYPTO_RE = /^[A-Z0-9]{2,15}-(USD|USDT|EUR|GBP|JPY|AUD|CAD|CHF|BTC|ETH)$/;

/** The calendar a symbol trades on, or null when Riskope has no rules for its exchange. */
export function marketIdFor(symbol: string, type?: string): MarketId | null {
  const s = symbol.toUpperCase();
  if (type === 'CRYPTOCURRENCY' || CRYPTO_RE.test(s)) return 'CRYPTO';
  if (type === 'CURRENCY' || s.endsWith('=X')) return 'FX';
  // Futures (GC=F, ES=F) trade nearly around the clock on their own exchange calendars, which
  // Riskope does not model; Yahoo's reported session is the better guide.
  if (type === 'FUTURE' || s.endsWith('=F')) return null;
  if (s.startsWith('^')) return INDEX[s] ?? null;
  const dot = s.lastIndexOf('.');
  if (dot > 0) return SUFFIX[s.slice(dot + 1)] ?? null;
  return 'US';
}

/* ------------------------------------------------------------- time zones */

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsIn(ms: number, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    fmtCache.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(ms)) if (x.type !== 'literal') p[x.type] = +x.value;
  return { y: p.year, m: p.month, d: p.day, hh: p.hour % 24, mm: p.minute, ss: p.second };
}

/** Minutes the zone is ahead of UTC at a given instant. */
function offsetMinutes(ms: number, tz: string) {
  const p = partsIn(ms, tz);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(ms / 1000) * 1000) / 60000);
}

/** The instant a wall-clock time happens in a zone ("24:00" is midnight at the end of the day). */
export function zonedToUtc(y: number, m: number, d: number, hhmm: string, tz: string): number {
  const [hh, mm] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - offsetMinutes(guess, tz) * 60000;
  t = guess - offsetMinutes(t, tz) * 60000;
  return t;
}

/** The calendar date in a zone at an instant. */
export function localDate(ms: number, tz: string): [number, number, number] {
  const p = partsIn(ms, tz);
  return [p.y, p.m, p.d];
}

/* ----------------------------------------------------------------- status */

export type MarketReason = 'open' | 'lunch' | 'pre' | 'post' | 'weekend' | 'holiday' | 'unknown';

export interface MarketStatus {
  open: boolean;
  reason: MarketReason;
  /** The holiday that closes the market today, if any. */
  holiday?: string;
  /** Today closes early, for this reason. */
  earlyClose?: string;
  /** When the current session ends (open) or the next one starts (closed), in ms. */
  closesAt?: number;
  nextOpen?: number;
}

const holidayCache = new Map<string, Map<string, string>>();
const earlyCache = new Map<string, Map<string, { close: string; name: string }>>();

function holidayOn(def: MarketDef, y: number, iso: string): string | undefined {
  if (!def.holidays) return undefined;
  const key = `${def.id}:${y}`;
  let h = holidayCache.get(key);
  if (!h) holidayCache.set(key, (h = def.holidays(y)));
  return h.get(iso);
}

function earlyOn(def: MarketDef, y: number, iso: string) {
  if (!def.earlyCloses) return undefined;
  const key = `${def.id}:${y}`;
  let h = earlyCache.get(key);
  if (!h) earlyCache.set(key, (h = def.earlyCloses(y)));
  return h.get(iso);
}

/** Holiday name if the exchange is shut on a calendar date, 'weekend' on Saturdays and Sundays. */
export function closedReason(def: MarketDef, y: number, m: number, d: number): string | undefined {
  if (def.always === '24/7') return undefined;
  const w = weekday(y, m, d);
  if (w === 0 || w === 6) return 'weekend';
  return holidayOn(def, y, isoDate(y, m, d));
}

/** The sessions of one trading day as [start, end] instants, or [] on a closed day. */
export function sessionsOn(def: MarketDef, y: number, m: number, d: number): { start: number; end: number; early?: string }[] {
  if (closedReason(def, y, m, d)) return [];
  const early = earlyOn(def, y, isoDate(y, m, d));
  const out: { start: number; end: number; early?: string }[] = [];
  for (const s of def.sessions) {
    const close = early && early.close < s.close ? early.close : s.close;
    if (early && s.open >= early.close) continue;
    out.push({ start: zonedToUtc(y, m, d, s.open, def.tz), end: zonedToUtc(y, m, d, close, def.tz), early: early && close === early.close ? early.name : undefined });
  }
  return out;
}

/** Open or closed right now, why, and when that changes. */
export function marketStatus(def: MarketDef, now: number): MarketStatus {
  if (def.always === '24/7') return { open: true, reason: 'open' };
  if (def.always === '24/5') {
    // Currencies trade from 17:00 New York time on Sunday to 17:00 on Friday.
    const [y, m, d] = localDate(now, def.tz);
    const w = weekday(y, m, d);
    const at5 = zonedToUtc(y, m, d, '17:00', def.tz);
    const closed = w === 6 || (w === 0 && now < at5) || (w === 5 && now >= at5);
    if (!closed) {
      const toFri = (5 - w + 7) % 7;
      const [fy, fm, fd] = shift(y, m, d, toFri);
      return { open: true, reason: 'open', closesAt: zonedToUtc(fy, fm, fd, '17:00', def.tz) };
    }
    const toSun = (7 - w) % 7;
    const [sy, sm, sd] = shift(y, m, d, toSun);
    return { open: false, reason: 'weekend', nextOpen: zonedToUtc(sy, sm, sd, '17:00', def.tz) };
  }
  const [y, m, d] = localDate(now, def.tz);
  const today = sessionsOn(def, y, m, d);
  const why = closedReason(def, y, m, d);
  const early = today.find((s) => s.early)?.early;
  for (let i = 0; i < today.length; i++) {
    const s = today[i];
    if (now >= s.start && now < s.end) return { open: true, reason: 'open', closesAt: s.end, earlyClose: early };
    if (now < s.start) return { open: false, reason: i === 0 ? 'pre' : 'lunch', nextOpen: s.start, earlyClose: early };
  }
  // After today's last session, or not a trading day: find the next one.
  let nextOpen: number | undefined;
  for (let k = 1; k <= 20 && nextOpen == null; k++) {
    const [ny, nm, nd] = shift(y, m, d, k);
    nextOpen = sessionsOn(def, ny, nm, nd)[0]?.start;
  }
  if (why === 'weekend') return { open: false, reason: 'weekend', nextOpen };
  if (why) return { open: false, reason: 'holiday', holiday: why, nextOpen };
  return { open: false, reason: 'post', nextOpen, earlyClose: early };
}

/**
 * Status from the session Yahoo reported, for exchanges without rules here. It knows
 * whether the latest session is under way, but not when the next one starts.
 */
export function statusFromSession(session: { start: number; end: number } | undefined, now: number): MarketStatus {
  if (!session) return { open: false, reason: 'unknown' };
  const s = session.start * 1000;
  const e = session.end * 1000;
  if (now >= s && now < e) return { open: true, reason: 'open', closesAt: e };
  return { open: false, reason: now < s ? 'pre' : 'unknown', nextOpen: now < s ? s : undefined };
}
