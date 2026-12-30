/**
 * Time zones by their IANA names, and the day an instant falls on in one (D-375, amended 2026-12-04).
 *
 * A workspace's days (its projects' "what changed", "finished late", the daily date check) are read in one zone: the
 * workspace's own setting, else UTC (`zoneOfDays`). The server and the client put an instant
 * on its day with the same function (`dayInZone`), so the API, the screens and the exports never disagree about a day.
 */

/**
 * The zone's own name, as the runtime spells it — `europe/istanbul` is `Europe/Istanbul` — or null for a zone it cannot
 * format in. Stored spelled so, every reader gets the one name, and an offset typed as a zone (`+05`) is not a zone.
 */
export const canonicalTimeZone = (zone: string): string | null => {
  let resolved: string;
  try {
    resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  return resolved.includes('/') || resolved === 'UTC' ? resolved : null;
};

/** One formatter a zone, made once: making an `Intl.DateTimeFormat` costs far more than formatting with one. */
const DAY_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** The calendar day `instant` falls on in `zone`, `YYYY-MM-DD`. The zone must be one the runtime knows (`zoneOfDays`). */
export const dayInZone = (zone: string, instant: Date | string | number): string => {
  let format = DAY_FORMATS.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    DAY_FORMATS.set(zone, format);
  }
  return format.format(instant instanceof Date ? instant : new Date(instant));
};

/** One formatter of the whole wall clock a zone, made once, as above. */
const CLOCK_FORMATS = new Map<string, Intl.DateTimeFormat>();

/** What the clock on the wall says in `zone` at a moment, read back as if it were UTC, in milliseconds. */
const wallClock = (zone: string, moment: number): number => {
  let format = CLOCK_FORMATS.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    CLOCK_FORMATS.set(zone, format);
  }
  const parts = new Map(format.formatToParts(moment).map(({ type, value }) => [type, value]));
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.get(type));
  // `Date.UTC` reads a year under 100 as 19xx.
  return new Date(
    Date.UTC(2000, 0, 1, part('hour'), part('minute'), part('second')),
  ).setUTCFullYear(part('year'), part('month') - 1, part('day'));
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The moment it is `hour` o'clock on `day` (`YYYY-MM-DD`) in `zone`, a zone the runtime knows (`zoneOfDays`). Where the clocks
 * change, an hour the day has twice is the first, and one it skips is the moment as long after the change as it was to be after it.
 */
export const instantInZone = (zone: string, day: string, hour: number): Date => {
  const wanted = new Date(`${day}T00:00:00.000Z`).getTime() + hour * 60 * 60 * 1000;
  // What the zone is ahead of UTC a day before and a day after: the same but across a change, where the hour is read with each.
  const [first = wanted, second = wanted] = [wanted - DAY_MS, wanted + DAY_MS]
    .map((near) => wanted - (wallClock(zone, near) - near))
    .sort((a, b) => a - b);
  return new Date(wallClock(zone, first) === wanted ? first : second);
};

/** Whether this runtime can put a moment on a day in `zone`: a zone checked when it was saved may be unknown to a later one. */
const isKnown = (zone: string): boolean => {
  try {
    dayInZone(zone, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * The zone a workspace's days are read in: its own setting, else UTC (D-375, amended 2026-12-04, r5 O1). Never a person's own
 * zone: the server resolves it once and sends it with the session's workspace, so two viewers and the API read one day. A
 * zone this runtime does not know is passed over.
 */
export const zoneOfDays = (setting: string | null | undefined): string =>
  setting != null && isKnown(setting) ? setting : 'UTC';
