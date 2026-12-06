/** The dashboard's weekday words, in the reader's language and read as UTC so no zone moves a calendar day. */
import { shortDay } from '../health-words';

const weekdayFormats = new Map<string, Intl.DateTimeFormat>();
/** A day's short weekday, in the reader's language, read as UTC so no zone moves it. */
export const weekday = (locale: string, day: string): string => {
  let made = weekdayFormats.get(locale);
  if (made === undefined) {
    made = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    weekdayFormats.set(locale, made);
  }
  return made.format(new Date(`${day}T00:00:00.000Z`));
};

/** "Tue, Nov 24" / "24 Kas Sal" as the language writes it. */
export const weekdayDay = (locale: 'en' | 'tr', day: string): string =>
  locale === 'tr'
    ? `${shortDay(locale, day)} ${weekday(locale, day)}`
    : `${weekday(locale, day)}, ${shortDay(locale, day)}`;

/**
 * A share (0 to 1) as the language writes a whole percentage: "43%", "%43". A share above nothing that rounds to 0 is "<1%"
 * ("<%1"): a count that is there is never drawn as nothing.
 */
export const percentOf = (
  format: { readonly percent: (share: number) => string },
  share: number,
): string => {
  const whole = Math.round(share * 100);
  return share > 0 && whole === 0 ? `<${format.percent(1)}` : format.percent(whole);
};
