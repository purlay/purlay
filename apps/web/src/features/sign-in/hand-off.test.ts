/**
 * The card becoming the workspace (`hand-off.ts`): one view transition under a root attribute of its own, which waits a moment
 * for the frame to be drawn and otherwise goes without it, and leaves nothing behind however it ends.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { anAnimation } from '../../testing/moments';
import { endMoment, playMoment } from '../../ui/moment';
import { handOff } from './hand-off';

installDom();

const root = document.documentElement;
const viewing = document as unknown as { startViewTransition?: unknown };

interface Transition {
  readonly drawn: Promise<unknown>;
  readonly finish: () => void;
  readonly fail: () => void;
  skipped: boolean;
}
let transitions: Transition[] = [];

/** A browser's view transition: the page's change runs in a later turn, and the test says when the motion ends, or fails. */
const withTransitions = (): void => {
  viewing.startViewTransition = (update: () => Promise<void>): unknown => {
    const finished = Promise.withResolvers<undefined>();
    const ready = Promise.withResolvers<undefined>();
    const drawn = Promise.resolve().then(update);
    const transition: Transition = {
      drawn,
      finish: () => {
        ready.resolve(undefined);
        finished.resolve(undefined);
      },
      fail: () => {
        ready.reject(new Error('aborted'));
        finished.reject(new Error('aborted'));
      },
      skipped: false,
    };
    transitions.push(transition);
    return {
      ready: ready.promise,
      finished: finished.promise,
      updateCallbackDone: drawn,
      skipTransition: (): void => {
        transition.skipped = true;
        ready.reject(new Error('skipped'));
        finished.resolve(undefined);
      },
    };
  };
};

const only = (): Transition => {
  const [transition] = transitions;
  if (transition === undefined || transitions.length !== 1) throw new Error('not one transition');
  return transition;
};

const turn = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const drawFrame = (): void => {
  const frame = document.createElement('div');
  frame.dataset['shell'] = 'frame';
  document.body.append(frame);
};

beforeEach(() => {
  transitions = [];
});

afterEach(() => {
  delete viewing.startViewTransition;
  delete root.dataset['handoff'];
  delete root.dataset['morph'];
  document.body.replaceChildren();
});

describe('the hand-off', () => {
  test('a browser without view transitions goes there plainly', () => {
    let went = 0;
    handOff(() => went++);
    expect(went).toBe(1);
    expect(root.dataset['handoff']).toBeUndefined();
  });

  test('the page is marked from the first picture to the last, and not after', async () => {
    withTransitions();
    let went = 0;
    handOff(() => {
      went++;
      drawFrame();
    });
    expect(root.dataset['handoff']).toBe('');
    await only().drawn;
    expect(went).toBe(1);
    expect(root.dataset['handoff']).toBe('');
    expect(only().skipped).toBe(false);
    only().finish();
    await turn();
    expect(root.dataset['handoff']).toBeUndefined();
  });

  test('gives way to the moment of signing in, whose frames it would hold', () => {
    withTransitions();
    playMoment(() => [anAnimation().animation], {
      length: '--duration-moment-sign-in',
      anchored: false,
    });
    let went = 0;
    handOff(() => went++);
    expect(went).toBe(1);
    expect(transitions).toEqual([]);
    expect(root.dataset['handoff']).toBeUndefined();
    endMoment();
  });

  test('a frame drawn a moment late is waited for', async () => {
    withTransitions();
    handOff(() => setTimeout(drawFrame, 20));
    await only().drawn;
    expect(document.querySelector('[data-shell="frame"]')).not.toBeNull();
    expect(only().skipped).toBe(false);
  });

  test('one that does not come is not waited for long: the page changes without the motion', async () => {
    withTransitions();
    let went = 0;
    handOff(() => went++);
    await only().drawn;
    expect(went).toBe(1);
    expect(only().skipped).toBe(true);
    await turn();
    expect(root.dataset['handoff']).toBeUndefined();
  });

  test('a transition the browser gives up on leaves no mark and no unhandled error', async () => {
    withTransitions();
    const unhandled: unknown[] = [];
    const hear = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', hear);
    try {
      handOff(drawFrame);
      await only().drawn;
      only().fail();
      await turn(5);
      expect(root.dataset['handoff']).toBeUndefined();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', hear);
    }
  });

  test('never at once with the work views’ own morph, which keeps its mark', () => {
    withTransitions();
    root.dataset['morph'] = '';
    let went = 0;
    handOff(() => went++);
    expect(went).toBe(1);
    expect(transitions).toEqual([]);
    expect(root.dataset['morph']).toBe('');
    expect(root.dataset['handoff']).toBeUndefined();
  });
});
