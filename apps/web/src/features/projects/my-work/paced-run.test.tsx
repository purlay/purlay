/** My work's change of many rows at the server's pace: ten at a time, a batch a second, said while it lasts and stopped where it must. */
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { WorkToaster } from '../parts/work-toast';
import { must } from '../testing/project-world';
import { usePacedRun } from './paced-run';

installDom();

afterEach(() => {
  jest.useRealTimers();
});

const ROWS = Array.from({ length: 25 }, (_, at) => at);

type Run = ReturnType<typeof usePacedRun>;

const aRunner = async (): Promise<{ readonly run: Run; readonly unmount: () => void }> => {
  let run: Run | null = null;
  const Probe = (): null => {
    run = usePacedRun();
    return null;
  };
  const view = await renderApp(
    <>
      <Probe />
      <WorkToaster />
    </>,
  );
  jest.useFakeTimers();
  return { run: must<Run>(run), unmount: view.unmount };
};

/** Lets what was answered be heard; the clock stands. */
const heard = (): Promise<void> =>
  act(async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  });
const passes = async (ms: number): Promise<void> => {
  await heard();
  act(() => {
    jest.advanceTimersByTime(ms);
  });
  await heard();
};

const said = (): string | null =>
  /Changing \d+ of \d+ items…/.exec(document.body.textContent)?.[0] ?? null;

describe('a change of many rows of My work', () => {
  test('goes ten at a time, a batch a second, and says how far it is until it ends', async () => {
    const { run, unmount } = await aRunner();
    const sent: number[] = [];
    const ended = run(ROWS, (row) => {
      sent.push(row);
      return Promise.resolve(row !== 3);
    });
    await heard();
    expect([sent.length, said()]).toEqual([10, 'Changing 10 of 25 items…']);
    await passes(999);
    expect(sent.length).toBe(10);
    await passes(1);
    expect([sent.length, said()]).toEqual([20, 'Changing 20 of 25 items…']);
    await passes(1_000);
    expect(sent).toEqual(ROWS);
    // Only the refused one is told as not taken; the end is its caller's to say.
    const taken = await ended;
    expect(ROWS.filter((row) => taken[row] !== true)).toEqual([3]);
    await passes(1_000);
    expect(said()).toBeNull();
    unmount();
  });

  test('stops where the rest would fare no better: those not sent are told as not taken', async () => {
    const { run, unmount } = await aRunner();
    const sent: number[] = [];
    const ended = run(ROWS, (row) => {
      sent.push(row);
      return Promise.resolve(row < 12 ? true : 'stop');
    });
    await passes(1_000);
    await passes(1_000);
    const taken = await ended;
    expect(sent.length).toBe(20);
    expect(taken.filter(Boolean).length).toBe(12);
    expect(taken.length).toBe(ROWS.length);
    unmount();
  });
});
