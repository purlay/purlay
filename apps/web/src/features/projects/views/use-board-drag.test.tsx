/**
 * The gesture alone, over places it knows by their keys: what the Board makes of a drop is `board-view.test.tsx`'s and
 * `board-choose.test.tsx`'s.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { act, fireEvent, render } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { installDom } from '../../../testing/dom';
import { id, item } from '../testing/project-world';
import type { BoardPlaces } from './board-place';
import { useBoardDrag, type BoardDragging, type BoardDrop } from './use-board-drag';

installDom();

const KIRA = item(1, { title: 'Kira sözleşmesi' });
const RAF = item(2, { title: 'Raf montajı' });
const PLACE_PX = 100;
/** Three places side by side, their keys such as a second axis would make them: the gesture reads nothing in a key. */
const KEYS = ['todo · Ayşe', 'todo · Işık', 'done · Ayşe'] as const;

interface Board {
  readonly latest: () => BoardDragging;
  readonly drops: readonly BoardDrop[];
  readonly press: (init?: object) => void;
  readonly move: (x: number) => void;
  readonly send: (event: Event) => void;
  readonly scroller: () => HTMLElement;
  readonly leave: () => void;
}

const board = (
  options: {
    items?: readonly SnapshotItem[];
    together?: readonly SnapshotItem[];
    bands?: BoardPlaces['bands'];
  } = {},
): Board => {
  const drops: BoardDrop[] = [];
  const now: { dragging: BoardDragging | null } = { dragging: null };
  const drawnBoard = { current: null as HTMLElement | null };
  /** How far the board has scrolled sideways, which moves every place under the pointer. */
  const scrolled = (): number => drawnBoard.current?.scrollLeft ?? 0;
  const place = (at: number): HTMLElement => {
    const element = document.createElement('div');
    element.getBoundingClientRect = (): DOMRect =>
      new DOMRect(at * PLACE_PX - scrolled(), 0, PLACE_PX - 10, 400);
    return element;
  };
  const Probe = (): React.JSX.Element => {
    const scroller = useRef<HTMLDivElement>(null);
    const places = useRef(new Map<string, HTMLElement>(KEYS.map((key, at) => [key, place(at)])));
    const cards = useRef(new Map<string, HTMLElement>());
    const dragging = useBoardDrag({
      items: options.items ?? [KIRA, RAF],
      places: { board: scroller, places, cards, cardsIn: () => [], bands: options.bands ?? null },
      placeOf: () => KEYS[0],
      onPickUp: () => options.together ?? null,
      onDrop: (drop) => {
        drops.push(drop);
      },
    });
    now.dragging = dragging;
    useLayoutEffect(() => {
      drawnBoard.current = scroller.current;
    });
    return (
      <div ref={scroller}>
        <button
          type="button"
          onPointerDown={(event) => {
            dragging.press(KIRA.id, event);
          }}
        />
      </div>
    );
  };
  const view = render(<Probe />);
  const send = (event: Event): void => {
    act(() => {
      window.dispatchEvent(event);
    });
  };
  return {
    latest: (): BoardDragging => {
      if (now.dragging === null) throw new Error('not drawn');
      return now.dragging;
    },
    drops,
    press: (init = {}): void => {
      fireEvent.pointerDown(view.getByRole('button'), {
        button: 0,
        pointerType: 'mouse',
        clientX: 40,
        clientY: 40,
        ...init,
      });
    },
    move: (x): void => {
      send(new MouseEvent('pointermove', { clientX: x, clientY: 40 }));
    },
    send,
    scroller: (): HTMLElement => {
      if (drawnBoard.current === null) throw new Error('not drawn');
      return drawnBoard.current;
    },
    leave: (): void => {
      view.unmount();
    },
  };
};

const release = (x: number): Event => new MouseEvent('pointerup', { clientX: x, clientY: 40 });

describe('a card carried over the Board’s places', () => {
  test('a press that wobbles is a click: nothing is carried, nothing dropped', () => {
    const { latest, drops, press, move, send, leave } = board();
    press();
    move(44);
    expect(latest().drag).toBeNull();
    send(release(44));
    expect(drops).toEqual([]);
    expect(latest().endedInDrag()).toBe(false);
    leave();
  });

  test('carried, it says where from, over what and which cards go; let go, it hands over the place’s key and is a drag, once', () => {
    const { latest, drops, press, move, send, leave } = board();
    press();
    move(250);
    expect(latest().drag).toMatchObject({ itemId: KIRA.id, from: KEYS[0], over: KEYS[2], at: 0 });
    expect([latest().carries(KIRA.id), latest().carries(RAF.id)]).toEqual([true, false]);
    send(release(150));
    expect(latest().drag).toBeNull();
    expect(drops.map(({ item: dropped, to, together }) => [dropped.id, to, together])).toEqual([
      [KIRA.id, KEYS[1], null],
    ]);
    expect([latest().endedInDrag(), latest().endedInDrag()]).toEqual([true, false]);
    leave();
  });

  test('let go over none, it says so', () => {
    const { drops, press, send, leave } = board();
    press();
    send(release(900));
    expect(drops.map(({ to }) => to)).toEqual([null]);
    leave();
  });

  test('chosen cards go with it', () => {
    const { latest, drops, press, move, send, leave } = board({ together: [KIRA, RAF] });
    press();
    move(150);
    expect([latest().carries(KIRA.id), latest().carries(RAF.id)]).toEqual([true, true]);
    expect(latest().carries(id(3))).toBe(false);
    send(release(150));
    expect(drops[0]?.together).toEqual([KIRA, RAF]);
    leave();
  });

  test('Escape, or the system taking the pointer, puts it back: nothing is dropped, not at the release either', () => {
    for (const end of [
      new KeyboardEvent('keydown', { key: 'Escape' }),
      new MouseEvent('pointercancel'),
    ]) {
      const { latest, drops, press, move, send, leave } = board();
      press();
      move(150);
      send(end);
      expect(latest().drag).toBeNull();
      send(release(250));
      expect(drops).toEqual([]);
      leave();
    }
  });

  test('an item gone from the project is neither picked up nor dropped', () => {
    const { latest, drops, press, move, send, leave } = board({ items: [RAF] });
    press();
    move(150);
    expect(latest().drag).toBeNull();
    send(release(150));
    expect(drops).toEqual([]);
    leave();
  });

  test('on a Board cut across, held still by its foot it is over the band the board scrolls under it', () => {
    const frames: FrameRequestCallback[] = [];
    const asked = spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) =>
      frames.push(run),
    );
    const scroll = { top: (): number => 0 };
    const banded = (top: number): HTMLElement => {
      const element = document.createElement('div');
      element.getBoundingClientRect = (): DOMRect => new DOMRect(0, top - scroll.top(), 300, 300);
      return element;
    };
    const drawn = [
      ['ayse', banded(40)],
      ['nobody', banded(340)],
      ['ali', banded(640)],
    ] as const;
    const { latest, press, send, scroller, leave } = board({
      bands: { drawn: () => drawn, held: () => null },
    });
    scroll.top = (): number => scroller().scrollTop;
    Object.defineProperties(scroller(), {
      clientHeight: { value: 400 },
      scrollHeight: { value: 1000 },
    });
    scroller().getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 300, 400);
    press();
    send(new MouseEvent('pointermove', { clientX: 40, clientY: 390 }));
    expect(latest().drag?.band).toBe('nobody');
    for (let now = 0; now < 2000 && scroller().scrollTop < 300; now += 16)
      act(() => {
        for (const run of frames.splice(0)) run(now);
      });
    expect(latest().drag?.band).toBe('ali');
    // Scrolled by something else, a wheel or the browser itself, it is over what stands there then.
    scroller().scrollTop = 0;
    send(new MouseEvent('pointermove', { clientX: 40, clientY: 200 }));
    expect(latest().drag?.band).toBe('ayse');
    scroller().scrollTop = 600;
    act(() => {
      for (const run of frames.splice(0)) run(5000);
    });
    expect(latest().drag).toMatchObject({ band: 'ali', y: 200 });
    leave();
    asked.mockRestore();
  });

  /** Bands that stand where `topOf` says while the landing is in the band it is given. */
  const bandsWhere = (
    keys: readonly string[],
    topOf: (key: string, landsIn: string | null) => number,
  ): Board => {
    const landsIn = { now: (): string | null => null };
    const drawn = keys.map((key) => {
      const element = document.createElement('div');
      element.getBoundingClientRect = (): DOMRect =>
        new DOMRect(0, topOf(key, landsIn.now()), 300, 100);
      return [key, element] as const;
    });
    const made = board({ bands: { drawn: () => drawn, held: () => null } });
    landsIn.now = (): string | null => made.latest().drag?.band ?? null;
    made.scroller().getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 300, 2000);
    return made;
  };
  const at = (type: 'pointermove' | 'pointerup', y: number): Event =>
    new MouseEvent(type, { clientX: 40, clientY: y });

  test('its landing moves the bands: it is over the one under the pointer then, and goes there', () => {
    // Each as tall as it is, and by how much a landing in it makes it taller.
    const BANDS = { ayse: [200, 150], ali: [150, 50], isik: [60, 0], nobody: [200, 0] } as const;
    const keys = ['ayse', 'ali', 'isik', 'nobody'] as const;
    const { latest, drops, press, send, leave } = bandsWhere(keys, (key, landsIn) =>
      keys
        .slice(
          0,
          keys.findIndex((each) => each === key),
        )
        .reduce((top, each) => top + BANDS[each][0] + (landsIn === each ? BANDS[each][1] : 0), 0),
    );
    press();
    send(at('pointermove', 100));
    expect(latest().drag?.band).toBe('ayse');
    send(at('pointermove', 440));
    expect(latest().drag?.band).toBe('nobody');
    send(at('pointerup', 440));
    expect(drops.map(({ band }) => band)).toEqual(['nobody']);
    leave();
  });

  test('two bands that push each other from under the pointer: it comes to rest, and goes where its landing shows', () => {
    const { latest, drops, press, send, leave } = bandsWhere(['ayse', 'ali'], (key, landsIn) =>
      key === 'ayse' ? 0 : landsIn === 'ali' ? 300 : 100,
    );
    press();
    send(at('pointermove', 200));
    const shown = latest().drag?.band;
    send(at('pointerup', 200));
    expect(drops.map(({ band }) => band)).toEqual([shown ?? 'none']);
    leave();
  });

  test('held still by the board’s edge, it is over the place the board scrolls under it', () => {
    const frames: FrameRequestCallback[] = [];
    const asked = spyOn(globalThis, 'requestAnimationFrame').mockImplementation((run) =>
      frames.push(run),
    );
    const { latest, press, move, scroller, leave } = board();
    // Two places wide, the third past its edge.
    Object.defineProperties(scroller(), {
      clientWidth: { value: 2 * PLACE_PX },
      scrollWidth: { value: 3 * PLACE_PX },
    });
    scroller().getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 2 * PLACE_PX, 400);
    press();
    move(2 * PLACE_PX - 15);
    expect(latest().drag?.over).toBe(KEYS[1]);
    // Until the third place stands under the pointer, a second at the most.
    for (let now = 0; now < 1000 && scroller().scrollLeft < PLACE_PX / 2; now += 16)
      act(() => {
        for (const run of frames.splice(0)) run(now);
      });
    expect(latest().drag).toMatchObject({ over: KEYS[2], x: 2 * PLACE_PX - 15 });
    leave();
    asked.mockRestore();
  });
});
