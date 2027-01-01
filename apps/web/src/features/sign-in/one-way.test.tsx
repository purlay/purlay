/** One way of signing in at a time (#2517): how long a way that left for another page keeps the card. */
import { describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import type { Schedule } from '../../lib/schedule';
import { LEAVING_MS, OneWayAtATime, useWay, type Way } from './one-way';

installDom();

/** Two ways on one card, and time that moves when told to. */
const aCard = (): {
  readonly way: (name: string) => Way;
  readonly waiting: readonly { readonly run: () => void; readonly ms: number }[];
} => {
  const ways: Record<string, Way> = {};
  const waiting: { run: () => void; ms: number }[] = [];
  const schedule: Schedule = (run, ms) => {
    const entry = { run, ms };
    waiting.push(entry);
    return (): void => {
      waiting.splice(waiting.indexOf(entry) >>> 0, 1);
    };
  };
  const Probe = ({ name }: { readonly name: string }): null => {
    ways[name] = useWay();
    return null;
  };
  render(
    <OneWayAtATime schedule={schedule}>
      <Probe name="first" />
      <Probe name="second" />
    </OneWayAtATime>,
  );
  const way = (name: string): Way => {
    const found = ways[name];
    if (found === undefined) throw new Error(`no way ${name}`);
    return found;
  };
  return { way, waiting };
};

const leftWith = (way: Way): void => {
  act(() => {
    way.take();
    way.leave();
  });
};

const shownAgain = (persisted: boolean): void => {
  act(() => {
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  });
};

describe('a way that left the page', () => {
  test('keeps the card while the page still stands, and frees it after the wait', () => {
    const { way, waiting } = aCard();
    leftWith(way('first'));
    expect(way('second').held).toBe(true);
    expect(waiting.map((each) => each.ms)).toEqual([LEAVING_MS]);
    act(() => {
      waiting[0]?.run();
    });
    expect(way('second').held).toBe(false);
  });

  test('frees the card when the browser shows the page again out of its history, and no other time', () => {
    const { way, waiting } = aCard();
    leftWith(way('first'));
    shownAgain(false);
    expect(way('second').held).toBe(true);
    shownAgain(true);
    expect(way('second').held).toBe(false);
    // The wait that was running is over with it: it does not free a way taken since.
    expect(waiting).toEqual([]);
  });
});
