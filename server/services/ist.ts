/**
 * India Standard Time helpers.
 *
 * The server may run in UTC (Cloud Run) or any local zone. Every rider-facing
 * time (night surcharge, next departure, last train) must be computed in IST,
 * so nothing in this module reads the host clock's local zone.
 */

export const IST_OFFSET_MINUTES = 5 * 60 + 30;
export const IST_TIME_ZONE = 'Asia/Kolkata';

export interface IstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** Minutes since IST midnight, 0..1439 */
  minutesOfDay: number;
  /** `YYYY-MM-DD` in IST */
  date: string;
  /** `HH:MM` in IST */
  hhmm: string;
}

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function nowISTParts(now: Date = new Date()): IstParts {
  const parts = formatter.formatToParts(now);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  // Intl may emit hour "24" for midnight in some ICU builds; normalise it.
  const hour = pick('hour') % 24;
  const minute = pick('minute');
  const second = pick('second');
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    minutesOfDay: hour * 60 + minute,
    date: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export function istNowHhMm(now: Date = new Date()): string {
  return nowISTParts(now).hhmm;
}

export function istNowIso(now: Date = new Date()): string {
  return now.toISOString();
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isHhMm(value: unknown): value is string {
  return typeof value === 'string' && HHMM_RE.test(value);
}

/** `HH:MM` → minutes since midnight, or null when invalid. */
export function minutesOfHhMm(value: unknown): number | null {
  if (!isHhMm(value)) return null;
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes since midnight → `HH:MM`, wrapping across 24h. */
export function formatMinutes(minutes: number): string {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * RTA night window is 00:00–05:00 inclusive of 00:00, exclusive of 05:00.
 * 23:15 is *not* night — the surcharge starts at midnight.
 */
export function isNightWindowIST(timeHhMm?: string | null, now: Date = new Date()): boolean {
  const minutes = minutesOfHhMm(timeHhMm) ?? nowISTParts(now).minutesOfDay;
  return minutes >= 0 && minutes < 5 * 60;
}

/**
 * 21:00–23:59 is a common rider misconception zone: late, but before the
 * 00:00 surcharge. Used to render an explicit "no night surcharge yet" note.
 */
export function isLateEveningNoSurcharge(timeHhMm?: string | null, now: Date = new Date()): boolean {
  const minutes = minutesOfHhMm(timeHhMm) ?? nowISTParts(now).minutesOfDay;
  return minutes >= 21 * 60 && minutes < 24 * 60;
}

/** Minutes until the next occurrence of `HH:MM` (0..1439), IST-relative. */
export function minutesUntil(targetHhMm: string, nowHhMm: string): number | null {
  const target = minutesOfHhMm(targetHhMm);
  const current = minutesOfHhMm(nowHhMm);
  if (target === null || current === null) return null;
  const delta = target - current;
  return delta >= 0 ? delta : delta + 1440;
}
