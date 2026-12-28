/**
 * Projects' dates are calendar days (D-364): `YYYY-MM-DD` on the wire, written to a `DATE` as that text, the same day in every
 * time zone.
 */

/** The inverse of `dayOf`: a day as the driver would give it, for a row a write has not read back. */
export const dateOf = (day: string): Date => {
  const [year = 0, month = 1, dayOfMonth = 1] = day.split('-').map(Number);
  // Midnight in the process's own zone; a year below 100 given to the constructor would be one of the twentieth century.
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, month - 1, dayOfMonth);
  return date;
};

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/**
 * A `DATE` as the day it is. The driver gives it as that day's midnight in the process's own zone, so the day is read
 * back in that zone; read in UTC it would be the day before wherever the zone is ahead of UTC.
 */
export const dayOf = (date: Date | null): string | null =>
  date === null
    ? null
    : `${String(date.getFullYear())}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
