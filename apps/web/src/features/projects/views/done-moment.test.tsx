/**
 * The moment of work done (`done-moment.ts`, `use-done-moment.ts`; D-468): played for the person who made it done, on the row,
 * the card or the panel's pill they did it from, once; not for a change from elsewhere, nor for one drawn nowhere; and gone,
 * with everything it put on the page, when the change is taken back.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { person } from '../../../testing/user';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { anAnimation, holdingAnimations } from '../../../testing/moments';
import { ApiError } from '../../../data/errors';
import { endMoment, momentPlaying } from '../../../ui/moment';
import {
  DONE,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { DONE_SHARES } from './done-moment';

installDom();
tallViewports();

const RAF = id(6);
/** The number key that sets Done, and the one that sets the status before it. */
const DONE_KEY = '3';
const DOING_KEY = '2';

let animations: ReturnType<typeof holdingAnimations>;
beforeEach(() => {
  animations = holdingAnimations();
});
afterEach(async () => {
  endMoment();
  animations.stop();
  await clearToasts();
});

const marks = (): readonly string[] =>
  [...document.querySelectorAll('[data-moment]')]
    .map((marked) => marked.getAttribute('data-moment') ?? '')
    .toSorted();
const placeOf = (itemId: string): HTMLElement =>
  must(document.querySelector<HTMLElement>(`[data-item-id="${itemId}"]`));

const press = async (itemId: string, key: string): Promise<void> => {
  act(() => {
    placeOf(itemId).focus();
  });
  await person().keyboard(key);
  await settle();
};

const nothingLeft = (): void => {
  expect(momentPlaying()).toBe(false);
  expect(marks()).toEqual([]);
  expect(document.querySelectorAll('[pathLength]')).toHaveLength(0);
};

describe('work made done is marked', () => {
  test('on its List row: the glyph draws itself and the row turns green, both put back', async () => {
    const world = await open();
    await press(RAF, DONE_KEY);
    expect(momentPlaying()).toBe(true);
    expect(marks()).toEqual(['disc', 'done']);
    expect(placeOf(RAF).querySelector('[data-row-box]')?.getAttribute('data-moment')).toBe('done');
    act(endMoment);
    nothingLeft();
    await leave(world);
  });

  test('on the row where it stands once a List grouped by status has moved it', async () => {
    const world = await open({ path: '?group=status' });
    await press(RAF, DONE_KEY);
    expect(marks()).toEqual(['disc', 'done']);
    expect(placeOf(RAF).querySelector('[data-moment="disc"]')).not.toBeNull();
    await leave(world);
  });

  test('on its Board card, whose own glyph is back once the tick has gone', async () => {
    const world = await open({ path: '?view=board' });
    await press(RAF, DONE_KEY);
    expect(marks()).toEqual(['card-tick', 'disc', 'done']);
    expect(placeOf(RAF).getAttribute('data-moment')).toBe('done');
    act(endMoment);
    nothingLeft();
    await leave(world);
  });

  test('on its card in the band it was carried to with the column', async () => {
    const world = await open({
      path: '?view=board&subgroup=assignee',
      items: [
        item(5, { title: 'Kira', assigneeId: IDS.me }),
        item(6, { title: 'Raf', assigneeId: IDS.alice }),
      ],
    });
    for (const key of ['m', '{ArrowUp}', '{ArrowRight}', '{ArrowRight}', '{Enter}'])
      await press(RAF, key);
    expect(world.updated[0]?.request).toMatchObject({ assigneeId: IDS.me });
    expect(marks()).toEqual(['card-tick', 'disc', 'done']);
    expect(placeOf(RAF).getAttribute('data-moment')).toBe('done');
    await leave(world);
  });

  test('on the panel’s pill, and not on the row beside it', async () => {
    const world = await open({ path: `?item=${RAF}` });
    const pill = must(
      document.querySelector<HTMLElement>(
        '[role="complementary"] [data-status-pill], aside [data-status-pill]',
      ),
    );
    await person().click(pill);
    await person().keyboard(DONE_KEY);
    await settle();
    expect(marks()).toEqual(['disc']);
    expect(pill.querySelector('[data-moment="disc"]')).not.toBeNull();
    await leave(world);
  });
});

describe('nothing is marked', () => {
  const refusing = async (path: string): Promise<World> =>
    await open({
      path,
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
      },
    });

  test.each(['', '?view=board', '?group=status'])(
    'once the server refused it (%s)',
    async (path) => {
      const world = await refusing(path);
      await press(RAF, DONE_KEY);
      nothingLeft();
      await leave(world);
    },
  );

  test('for a status that is not done', async () => {
    const world = await open();
    await press(RAF, DOING_KEY);
    nothingLeft();
    await leave(world);
  });

  test('for work somebody else made done', async () => {
    const world = await open();
    await world.elsewhere((items) =>
      items.map((each) => (each.id === RAF ? { ...each, statusId: DONE, state: 'done' } : each)),
    );
    await settle();
    expect(placeOf(RAF).querySelector('[data-status-pill="check"]')).not.toBeNull();
    nothingLeft();
    await leave(world);
  });
});

test.each([0, 1, 2, 3])(
  'a moment that fails after %d of its animations leaves nothing on the page, and the work is done',
  async (started) => {
    const world = await open();
    const own = globalThis.reportError;
    const reported: unknown[] = [];
    globalThis.reportError = (error: unknown): void => {
      reported.push(error);
    };
    const broken = new Error('no animation here');
    let left = started;
    const playing = new Map<Element, ReturnType<typeof anAnimation>>();
    // Both put back by `animations.stop`, as the ones they stand in for are.
    Element.prototype.getAnimations = function (): Animation[] {
      const held = playing.get(this);
      return held === undefined ? [] : [held.animation];
    };
    Element.prototype.animate = function (): Animation {
      // The moment's own alone: another motion of the row is not what fails here.
      const ofMoment =
        this.closest('[data-moment]') !== null || this.parentElement?.closest('svg') != null;
      if (ofMoment && left === 0) throw broken;
      const held = anAnimation();
      held.animation.finished.catch(() => undefined);
      if (ofMoment) {
        left -= 1;
        playing.set(this, held);
      }
      return held.animation;
    };
    try {
      await press(RAF, DONE_KEY);
      expect(reported).toEqual([broken]);
      nothingLeft();
      expect(placeOf(RAF).querySelector('[data-status-pill="check"]')).not.toBeNull();
      expect(placeOf(RAF).querySelectorAll('[data-status-pill] svg circle')).toHaveLength(1);
      // What had started on the glyph itself holds its last frame, a dash on the real tick, until it is cancelled.
      const heldOnPage = [...playing].filter(([element, held]) => {
        return element.isConnected && !held.cancelled();
      });
      expect(heldOnPage).toHaveLength(0);
    } finally {
      globalThis.reportError = own;
    }
    await leave(world);
  },
);

test('the glyph is whole before the green has gone, and a card’s tick rests before it goes', () => {
  const drawn = DONE_SHARES.tickAt + DONE_SHARES.tick;
  expect(drawn).toBeLessThan(1);
  expect(drawn).toBeLessThanOrEqual(1 - DONE_SHARES.leave + Number.EPSILON);
  expect(DONE_SHARES.discAt + DONE_SHARES.disc).toBeLessThan(drawn);
});
