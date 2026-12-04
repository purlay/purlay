/**
 * Time zones by their IANA names, and the day an instant falls on in one (D-375, amended 2026-12-04).
 *
 * A workspace's days (its projects' "what changed", "finished late", the daily date check) are read in one zone: the
 * workspace's own setting, else a fallback the reader names, else UTC (`zoneOfDays`). The server and the client put an instant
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
 * The zone a workspace's days are read in: its own setting, else `fallback` (the server names the project lead's profile
 * zone, a browser the reader's own), else UTC. A zone this runtime does not know is passed over.
 */
export const zoneOfDays = (
  setting: string | null | undefined,
  fallback: string | null | undefined,
): string => {
  for (const zone of [setting, fallback]) if (zone != null && isKnown(zone)) return zone;
  return 'UTC';
};
