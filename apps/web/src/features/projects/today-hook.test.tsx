/**
 * The viewer's day on a screen: drawn again when it turns at their midnight, and read again at once if it already turned
 * between the first draw and the screen's arrival.
 */
import { describe, expect, test } from 'bun:test';
import { render, waitFor } from '@testing-library/react';
import { en } from '../../i18n/catalogue/en';
import { createFormatters } from '../../i18n/format';
import { I18nProvider } from '../../i18n/i18n-provider';
import type { Clock } from '../../lib/clock';
import { installDom } from '../../testing/dom';
import { memoryStorage } from '../../testing/fakes';
import { localToday, useToday } from './today';

installDom();

/** The next midnight where the test runs, and the day before it, as the page's formatters read the zone. */
const aMidnight = (): { readonly day: string; readonly at: number } => {
  const noon = new Date('2026-11-29T12:00:00.000Z');
  const { day, turnsInMs } = localToday(createFormatters('en'), { now: () => noon });
  return { day, at: noon.getTime() + turnsInMs };
};

/** A clock that answers each of `times` in turn, and the last one from then on. */
const aClockOf = (times: readonly number[]): Clock => {
  let asked = 0;
  return {
    now: (): Date => {
      const time = times[Math.min(asked, times.length - 1)] ?? 0;
      asked += 1;
      return new Date(time);
    },
  };
};

const Day = ({ clock }: { readonly clock: Clock }): React.JSX.Element => <p>{useToday(clock)}</p>;

const shown = (clock: Clock): ReturnType<typeof render> =>
  render(
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <Day clock={clock} />
    </I18nProvider>,
  );

describe('the day a screen shows', () => {
  test('turns at the viewer’s midnight without the page being touched', async () => {
    const midnight = aMidnight();
    const next = localToday(createFormatters('en'), { now: () => new Date(midnight.at + 5) }).day;
    // Drawn half a minute before midnight; on arrival 15 ms are left; then the timer finds the new day.
    const view = shown(aClockOf([midnight.at - 30_000, midnight.at - 15, midnight.at + 5]));
    await waitFor(() => {
      expect(view.container.textContent).toBe(next);
    });
    expect(next).not.toBe(midnight.day);
  });

  test('already turned between the first draw and the screen’s arrival, it is read again at once', async () => {
    const midnight = aMidnight();
    const next = localToday(createFormatters('en'), {
      now: () => new Date(midnight.at + 1_000),
    }).day;
    const view = shown(aClockOf([midnight.at - 1_000, midnight.at + 1_000]));
    await waitFor(() => {
      expect(view.container.textContent).toBe(next);
    });
  });
});
