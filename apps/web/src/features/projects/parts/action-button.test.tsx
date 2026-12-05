/**
 * The action button's cycle (buttons v1 §5–6): no waiting look inside the grace, the waiting look held its least time once shown,
 * "Created" then rest, "Try again" said politely, a press while it works ignored, and nothing left running once it has gone.
 * Its name is its words at rest throughout, and it is never `disabled` while it works.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { ACTION_TIMING, nextCycle, RESTING, useActionCycle, type CycleState } from './action-cycle';
import { ActionButton } from './action-button';

installDom();

const LABELS = {
  pending: 'Creating…',
  done: 'Created',
  retry: 'Try again',
  failed: 'Not created. Try again.',
} as const;

/** A promise the test settles when it chooses. */
const deferred = (): {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly reject: () => void;
} => {
  let resolve = (): void => undefined;
  let reject = (): void => undefined;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = (): void => {
      no(new Error('refused'));
    };
  });
  return { promise, resolve, reject };
};

const Harness = ({
  work,
  afterDone,
  toastSaysDone,
}: {
  readonly work: () => Promise<unknown>;
  readonly afterDone?: () => void;
  readonly toastSaysDone?: boolean;
}): React.JSX.Element => {
  const cycle = useActionCycle();
  return (
    <ActionButton
      cycle={cycle}
      work={work}
      labels={LABELS}
      glyph="plus"
      {...(afterDone === undefined ? {} : { afterDone })}
      {...(toastSaysDone === undefined ? {} : { toastSaysDone })}
    >
      Create
    </ActionButton>
  );
};

const noop = (): void => undefined;

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) await Promise.resolve();
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await flush();
  });
};

const mount = (
  work: () => Promise<unknown>,
  afterDone?: () => void,
  toastSaysDone?: boolean,
): {
  readonly button: () => HTMLButtonElement;
  readonly said: () => string;
  readonly press: () => Promise<void>;
  readonly unmount: () => void;
} => {
  const view = render(
    <Harness
      work={work}
      {...(afterDone === undefined ? {} : { afterDone })}
      {...(toastSaysDone === undefined ? {} : { toastSaysDone })}
    />,
  );
  const button = (): HTMLButtonElement =>
    view.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
  return {
    button,
    said: () => view.getByRole('status').textContent,
    press: async (): Promise<void> => {
      await act(async () => {
        fireEvent.click(button());
        await flush();
      });
    },
    unmount: view.unmount,
  };
};

describe('the cycle’s rules', () => {
  const pressed = nextCycle(RESTING, { type: 'press' });

  test('a press starts it, and a press while it works is ignored', () => {
    expect(pressed.phase).toBe('waiting');
    expect(nextCycle(pressed, { type: 'press' })).toBe(pressed);
    const pending = nextCycle(pressed, { type: 'grace' });
    expect(nextCycle(pending, { type: 'press' })).toBe(pending);
  });

  test('an answer inside the grace goes straight to done, with no waiting look', () => {
    expect(nextCycle(pressed, { type: 'answer', run: 1, outcome: 'done' }).phase).toBe('done');
  });

  test('an answer before the waiting look’s least time waits for it', () => {
    const pending = nextCycle(pressed, { type: 'grace' });
    const early = nextCycle(pending, { type: 'answer', run: 1, outcome: 'failed' });
    expect(early.phase).toBe('pending');
    expect(nextCycle(early, { type: 'least' }).phase).toBe('failed');
    const shown = nextCycle(pending, { type: 'least' });
    expect(nextCycle(shown, { type: 'answer', run: 1, outcome: 'done' }).phase).toBe('done');
  });

  test('an answer to an older press is ignored, and done or failed start afresh on a press', () => {
    const done = nextCycle(pressed, { type: 'answer', run: 1, outcome: 'done' });
    const again = nextCycle(done, { type: 'press' });
    expect(again).toEqual({ phase: 'waiting', run: 2, shownLongEnough: false, early: null });
    expect(nextCycle(again, { type: 'answer', run: 1, outcome: 'failed' })).toBe(again);
    const rest: CycleState = nextCycle(done, { type: 'hold' });
    expect(rest.phase).toBe('idle');
  });
});

describe('an action button', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test('shows no waiting look inside the grace, and keeps its name and its focus while it works', async () => {
    const answer = deferred();
    const view = mount(() => answer.promise);
    view.button().focus();
    await view.press();
    expect(view.button().dataset['phase']).toBe('waiting');
    expect(view.button().getAttribute('aria-busy')).toBe('true');
    expect(view.button().getAttribute('aria-disabled')).toBe('true');
    expect(view.button().disabled).toBe(false);
    await advance(ACTION_TIMING.graceMs - 1);
    expect(view.button().dataset['phase']).toBe('waiting');
    await advance(1);
    expect(view.button().dataset['phase']).toBe('pending');
    expectFocusOn(view.button());
    view.unmount();
  });

  test('a quick answer goes straight to Created, said politely, then rests', async () => {
    const view = mount(() => Promise.resolve());
    await view.press();
    expect(view.button().dataset['phase']).toBe('done');
    expect(view.said()).toBe('Created');
    expect(view.button().getAttribute('aria-busy')).toBeNull();
    await advance(ACTION_TIMING.doneHoldMs);
    expect(view.button().dataset['phase']).toBe('idle');
    expect(view.said()).toBe('');
    view.unmount();
  });

  test('once shown, the waiting look stays its least time, however soon the answer comes', async () => {
    const answer = deferred();
    const view = mount(() => answer.promise);
    await view.press();
    await advance(ACTION_TIMING.graceMs);
    await act(async () => {
      answer.resolve();
      await flush();
    });
    expect(view.button().dataset['phase']).toBe('pending');
    await advance(ACTION_TIMING.minPendingMs);
    expect(view.button().dataset['phase']).toBe('done');
    view.unmount();
  });

  test('a slow answer says Creating… once, politely, as the waiting look shows, and Created once it is done', async () => {
    const answer = deferred();
    const view = mount(() => answer.promise);
    const heard: string[] = [];
    const status = (): string => view.said();
    await view.press();
    heard.push(status());
    await advance(ACTION_TIMING.graceMs);
    heard.push(status());
    await advance(ACTION_TIMING.minPendingMs);
    heard.push(status());
    await act(async () => {
      answer.resolve();
      await flush();
    });
    heard.push(status());
    // Inside the grace nothing is said; then the waiting words, kept, not said again; then Created.
    expect(heard).toEqual(['', LABELS.pending, LABELS.pending, LABELS.done]);
    view.unmount();
  });

  test('where a toast says it was made, Created is the toast’s alone: the button says only its waiting', async () => {
    const answer = deferred();
    const view = mount(() => answer.promise, undefined, true);
    await view.press();
    await advance(ACTION_TIMING.graceMs);
    expect(view.said()).toBe(LABELS.pending);
    await advance(ACTION_TIMING.minPendingMs);
    await act(async () => {
      answer.resolve();
      await flush();
    });
    expect(view.button().getAttribute('aria-busy')).toBeNull();
    expect(view.said()).toBe('');
    view.unmount();
  });

  test('a refusal says Try again, politely, until pressed again or its hold ends', async () => {
    const view = mount(() => Promise.reject(new Error('refused')));
    await view.press();
    expect(view.button().dataset['phase']).toBe('failed');
    expect(view.said()).toBe(LABELS.failed);
    await advance(ACTION_TIMING.failedHoldMs - 1);
    expect(view.button().dataset['phase']).toBe('failed');
    await advance(1);
    expect(view.button().dataset['phase']).toBe('idle');
    view.unmount();
  });

  test('a press while it works neither runs the work again nor submits', async () => {
    const answer = deferred();
    let runs = 0;
    const view = mount(() => {
      runs += 1;
      return answer.promise;
    });
    await view.press();
    await view.press();
    await advance(ACTION_TIMING.graceMs);
    await view.press();
    expect(runs).toBe(1);
    view.unmount();
  });

  test('two presses in the same moment run the work once', async () => {
    let runs = 0;
    const view = mount(() => {
      runs += 1;
      return new Promise<void>(() => undefined);
    });
    await act(async () => {
      fireEvent.click(view.button());
      fireEvent.click(view.button());
      await flush();
    });
    expect(runs).toBe(1);
    view.unmount();
  });

  test('a press from Created or Try again starts afresh at once', async () => {
    let runs = 0;
    const view = mount(() => {
      runs += 1;
      return Promise.resolve();
    });
    await view.press();
    expect(view.button().dataset['phase']).toBe('done');
    await view.press();
    expect(runs).toBe(2);
    expect(view.button().dataset['phase']).toBe('done');
    view.unmount();
  });

  test('leaves no timer running once it has gone, mid-grace, mid-wait or mid-hold, and a late answer changes nothing', async () => {
    // The cycle's own timers, told apart from React's scheduler's by their lengths: each one still waiting is in `live`.
    const lengths = new Set<number>(Object.values(ACTION_TIMING));
    const live = new Set<ReturnType<typeof setTimeout>>();
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    globalThis.setTimeout = ((callback: () => void, ms?: number) => {
      const id = realSet(() => {
        live.delete(id);
        callback();
      }, ms);
      if (ms !== undefined && lengths.has(ms)) live.add(id);
      return id;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id?: ReturnType<typeof setTimeout>) => {
      if (id !== undefined) live.delete(id);
      realClear(id);
    }) as typeof clearTimeout;
    try {
      // Gone mid-grace, mid-wait (the waiting look shown), and mid-hold (Created showing).
      for (const leaveAfter of [0, ACTION_TIMING.graceMs, -1]) {
        const answer = deferred();
        // Mid-hold also has the dialog's own close waiting, so two timers run there.
        const view = mount(
          () => (leaveAfter === -1 ? Promise.resolve() : answer.promise),
          leaveAfter === -1 ? noop : undefined,
        );
        await view.press();
        if (leaveAfter > 0) await advance(leaveAfter);
        expect({ leaveAfter, running: live.size }).toEqual({
          leaveAfter,
          running: leaveAfter === -1 ? 2 : 1,
        });
        view.unmount();
        expect({ leaveAfter, left: live.size }).toEqual({ leaveAfter, left: 0 });
        await act(async () => {
          answer.resolve();
          await flush();
        });
        expect({ leaveAfter, late: live.size }).toEqual({ leaveAfter, late: 0 });
      }
    } finally {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    }
  });

  test('draws every face in one cell, only the one for its phase marked shown, the others hidden from its name', async () => {
    const view = mount(() => Promise.resolve());
    const faces = (): Element[] => [...view.button().querySelectorAll('[data-face]')];
    expect(faces()).toHaveLength(4);
    expect(faces().filter((face) => face.hasAttribute('data-on'))).toHaveLength(1);
    expect(faces().filter((face) => face.getAttribute('aria-hidden') === 'true')).toHaveLength(3);
    await view.press();
    expect(faces()[2]?.hasAttribute('data-on')).toBe(true);
    expect(view.button().className).toContain('bg-button-success-bg');
    // Whatever face shows, it is still found by its name at rest (`button()` asks for Create), and what happened is said.
    expect(view.button().getAttribute('aria-busy')).toBeNull();
    expect(view.said()).toBe('Created');
    expect(view.button().className).not.toContain('bg-primary ');
    view.unmount();
  });
});

describe('an action button that ends what it sits in', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test('shows Created for its hold, then ends the dialog once, even when the answer was quick', async () => {
    let ended = 0;
    const view = mount(
      () => Promise.resolve(),
      () => {
        ended += 1;
      },
    );
    await view.press();
    expect(view.button().dataset['phase']).toBe('done');
    expect(ended).toBe(0);
    await advance(ACTION_TIMING.closeHoldMs - 1);
    expect(ended).toBe(0);
    await advance(1);
    expect(ended).toBe(1);
    await advance(ACTION_TIMING.doneHoldMs);
    expect(ended).toBe(1);
    view.unmount();
  });

  test('counts its hold from Created, not from the press, after a slow answer', async () => {
    const answer = deferred();
    let ended = 0;
    const view = mount(
      () => answer.promise,
      () => {
        ended += 1;
      },
    );
    await view.press();
    await advance(ACTION_TIMING.graceMs);
    await advance(ACTION_TIMING.minPendingMs);
    await act(async () => {
      answer.resolve();
      await flush();
    });
    expect(view.button().dataset['phase']).toBe('done');
    await advance(ACTION_TIMING.closeHoldMs - 1);
    expect(ended).toBe(0);
    await advance(1);
    expect(ended).toBe(1);
    view.unmount();
  });

  test('ignores a second press during the hold, so nothing is sent twice', async () => {
    let runs = 0;
    let ended = 0;
    const view = mount(
      () => {
        runs += 1;
        return Promise.resolve();
      },
      () => {
        ended += 1;
      },
    );
    await view.press();
    await view.press();
    await advance(ACTION_TIMING.closeHoldMs);
    expect({ runs, ended }).toEqual({ runs: 1, ended: 1 });
    view.unmount();
  });

  test('a refusal ends nothing', async () => {
    let ended = 0;
    const view = mount(
      () => Promise.reject(new Error('refused')),
      () => {
        ended += 1;
      },
    );
    await view.press();
    await advance(ACTION_TIMING.failedHoldMs);
    expect(ended).toBe(0);
    view.unmount();
  });

  test('ends nothing when the dialog is closed during the hold', async () => {
    let ended = 0;
    const view = mount(
      () => Promise.resolve(),
      () => {
        ended += 1;
      },
    );
    await view.press();
    view.unmount();
    await advance(ACTION_TIMING.doneHoldMs);
    expect(ended).toBe(0);
  });

  test('holds a shorter moment under reduced motion, long enough to read the word', async () => {
    const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string): object => ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener: noop,
        removeEventListener: noop,
      }),
    });
    try {
      let ended = 0;
      const view = mount(
        () => Promise.resolve(),
        () => {
          ended += 1;
        },
      );
      await view.press();
      await advance(ACTION_TIMING.closeHoldReducedMs - 1);
      expect(ended).toBe(0);
      await advance(1);
      expect(ended).toBe(1);
      view.unmount();
    } finally {
      if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
      else Object.defineProperty(window, 'matchMedia', real);
    }
  });
});
