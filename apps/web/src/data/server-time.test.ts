import { expect, test } from 'bun:test';
import { Type } from '@sinclair/typebox';
import { messageIdTime } from '@purlay/types';
import { createHttp } from './http';
import { createServerTime, newId, serverTime, type ServerTime } from './server-time';

const TRUE_TIME = Date.parse('2026-12-30T09:00:00.400Z');
const DAY = 24 * 60 * 60 * 1000;

/** A computer that is `off` from the server, and an answer that takes `there` and `back`. */
const aComputer = (
  off: number,
): {
  readonly time: ServerTime;
  readonly error: () => number;
  readonly set: (off: number) => void;
  readonly pass: (ms: number) => void;
  readonly answer: (there?: number, back?: number) => void;
} => {
  let real = TRUE_TIME;
  let wrong = off;
  const local = { now: (): Date => new Date(real + wrong) };
  const time = createServerTime(local);
  return {
    time,
    error: () => time.now().getTime() - real,
    set: (next): void => {
      wrong = next;
    },
    pass: (ms): void => {
      real += ms;
    },
    answer: (there = 20, back = 30): void => {
      const askedAt = local.now();
      real += there;
      const date = new Date(real).toUTCString();
      real += back;
      time.answered(askedAt, date);
    },
  };
};

test('a clock a day ahead, or a day behind, is put to the server’s, never past it', () => {
  for (const off of [DAY, -DAY]) {
    const computer = aComputer(off);
    expect(computer.error()).toBe(off);
    computer.answer();
    expect(computer.error()).toBeLessThanOrEqual(0);
    expect(computer.error()).toBeGreaterThan(-1_100);
  }
});

test('a clock that is right is left as it is, however slow an answer was on either way', () => {
  const computer = aComputer(0);
  for (const [there, back] of [
    [20, 30],
    [9_000, 30],
    [20, 9_000],
  ] as const) {
    computer.answer(there, back);
    expect(computer.error()).toBe(0);
  }
});

test('once measured it only comes nearer from behind, so what is made later has the later id', () => {
  const computer = aComputer(DAY);
  computer.answer();
  let last = computer.error();
  for (const wait of [130, 470, 780, 950]) {
    computer.pass(wait);
    computer.answer();
    expect(computer.error()).toBeGreaterThanOrEqual(last);
    expect(computer.error()).toBeLessThanOrEqual(0);
    last = computer.error();
  }
});

test('a clock set right while the page is open is measured anew', () => {
  const computer = aComputer(-DAY);
  computer.answer();
  computer.set(0);
  expect(computer.error()).toBeGreaterThan(DAY / 2);
  computer.answer();
  expect(Math.abs(computer.error())).toBeLessThan(1_100);
});

test('an answer with no Date, or one that is no date, says nothing', () => {
  const { time, error } = aComputer(DAY);
  for (const date of [null, '', 'yesterday']) time.answered(new Date(TRUE_TIME + DAY), date);
  expect(error()).toBe(DAY);
});

test('the client of the server’s answers measures by each of them, a refusal too', async () => {
  const answers = async (date: Date, status: number): Promise<void> => {
    const http = createHttp(() =>
      Promise.resolve(new Response('{}', { status, headers: { date: date.toUTCString() } })),
    );
    await http.request('GET', '/api/things', Type.Object({})).catch(() => undefined);
  };
  const here = serverTime.now().getTime();
  try {
    await answers(new Date(here - DAY), 200);
    expect(Math.abs(messageIdTime(newId()) - (here - DAY))).toBeLessThan(5_000);
    await answers(new Date(here - 2 * DAY), 403);
    expect(Math.abs(messageIdTime(newId()) - (here - 2 * DAY))).toBeLessThan(5_000);
  } finally {
    await answers(new Date(here), 200);
  }
});
