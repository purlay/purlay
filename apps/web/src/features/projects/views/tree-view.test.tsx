/**
 * What the List does where its parts meet, on the project's screen: the cue of columns gone under a pinned Item, what is said
 * when several rows leave the filters at once, Delete asked from the palette, an item made in a folded stage shown where it
 * landed, one row's add line left open beside another's, a blocked row's tip, and a carried row's place under reduced motion.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { paletteGroups, publishedNow } from '../palette-actions';
import {
  DONE,
  ITEMS,
  PROJECT_ID,
  blocksLink,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

/** Runs `body` with a property of an object as given, and puts it back as it was. */
const having = async (
  target: object,
  name: string,
  as: PropertyDescriptor,
  body: () => Promise<void>,
): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, ...as });
  try {
    await body();
  } finally {
    if (real === undefined) Reflect.deleteProperty(target, name);
    else Object.defineProperty(target, name, real);
  }
};

const saidPolitely = (): string =>
  [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
    .map((line) => line.textContent)
    .join(' ');

describe('the cue of columns gone under Item', () => {
  const cue = (world: World): HTMLElement | null =>
    world.main().querySelector<HTMLElement>('[data-edge-cue="under"]');

  test('stands at the pinned Item’s edge where the frame is too narrow for the columns, and is not drawn where they fit', async () => {
    const drawnIn = async (width: number, body: (world: World) => void): Promise<void> => {
      await having(HTMLElement.prototype, 'clientWidth', { get: () => width }, async () => {
        const world = await open();
        body(world);
        await leave(world);
      });
    };
    await drawnIn(600, (world) => {
      const left = Number.parseFloat(must(cue(world)).style.left);
      // Past the box and Item, which are pinned only while they take at most half of the frame.
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(300);
    });
    await drawnIn(4_000, (world) => {
      expect(cue(world)).toBeNull();
    });
  });
});

describe('rows that leave what is shown together', () => {
  test('are said once, by how many no longer match the filters', async () => {
    const world = await open({
      path: '?done=hide',
      items: [...ITEMS, item(7, { parentId: id(2), depth: 2, title: 'Tabela siparişi' })],
    });
    for (const title of ['Tabela siparişi', 'Raf montajı'])
      await person().click(within(rowOf(world, title)).getByRole('checkbox'));
    const bar = within(world.view.getByRole('toolbar', { name: 'Selected items' }));
    act(() => {
      bar.getByRole('button', { name: 'Status' }).focus();
    });
    // Somebody else finishes both: they go in one reading, and the bar the focus was on goes with them.
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(6) || each.id === id(7)
          ? { ...each, state: 'done' as const, statusId: DONE }
          : each,
      ),
    );
    expect(world.main().textContent).not.toContain('Raf montajı');
    expect(saidPolitely().match(/2 items no longer match the filters/g)).toHaveLength(1);
    await leave(world);
  });
});

describe('Delete asked from the palette for the row in focus', () => {
  test('asks first, and deletes that row alone', async () => {
    const world = await open();
    const [group] = paletteGroups(publishedNow(), {
      from: rowOf(world, 'Raf montajı'),
      query: '',
    });
    const action = must(group?.actions.find((each) => each.label === 'Delete'));
    await act(async () => {
      action.run();
      await Promise.resolve();
    });
    const dialog = within(await world.view.findByRole('dialog'));
    expect(world.deleted).toEqual([]);
    await person().click(dialog.getByRole('button', { name: /^Delete/ }));
    await settle();
    expect(world.deleted).toEqual([id(6)]);
    await leave(world);
  });
});

describe('an item made in a folded stage', () => {
  test('opens the stage and is scrolled to', async () => {
    // A window a few rows tall, and enough items before the new one that it lands far below its edge.
    const before = Array.from({ length: 30 }, (_, at) =>
      item(100 + at, { parentId: id(1), depth: 2, title: `İş ${String(at + 1)}` }),
    );
    const made = item(900, { parentId: id(1), depth: 2, title: 'Yeni iş', rank: 'z' });
    let items = [...ITEMS, ...before];
    await having(Element.prototype, 'clientHeight', { get: () => 240 }, async () => {
      const world = await open({
        over: {
          projectSnapshot: () =>
            Promise.resolve({ projectId: PROJECT_ID, items, links: [], linkedItems: [] }),
          createWorkItem: () => {
            items = [...items, made];
            return Promise.resolve(recordOf(made));
          },
        },
      });
      await person().click(
        within(stageOf(world, 'Plan')).getByRole('button', { name: /Plan/, expanded: true }),
      );
      await settle();
      expect(world.main().textContent).not.toContain('Kira sözleşmesi');
      const scrolled = (): number => world.view.getByRole('treegrid').scrollTop;
      expect(scrolled()).toBe(0);

      act(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await person().keyboard('c');
      await settle();
      const field = within(world.main()).getByPlaceholderText('Add an item and press Enter');
      fireEvent.change(field, { target: { value: 'Yeni iş' } });
      await person().type(field, '{Enter}');
      await settle();
      expect(scrolled()).toBeGreaterThan(0);
      fireEvent.scroll(world.view.getByRole('treegrid'));
      await settle();
      // Drawn only because the window came to it.
      expect(rowOf(world, 'Yeni iş')).toBeDefined();
      await leave(world);
    });
  });
});

describe('a second row’s quick add', () => {
  test('leaves the first row’s line, whose title is still on its way, to come back to', async () => {
    let refuse: (reason: Error) => void = () => undefined;
    const world = await open({
      over: {
        createWorkItem: () =>
          new Promise<never>((_, reject: (reason: Error) => void) => {
            refuse = reject;
          }),
      },
    });
    const addUnder = async (title: string): Promise<void> => {
      await person().click(
        within(rowOf(world, title)).getByRole('button', { name: 'Add sub-item' }),
      );
      await settle();
    };
    const values = (): string[] =>
      within(world.main())
        .queryAllByPlaceholderText<HTMLInputElement>('Item title, then Enter')
        .map((field) => field.value);
    await addUnder('Tadilat firması seçimi');
    await person().type(
      within(world.main()).getByPlaceholderText('Item title, then Enter'),
      'Kapı ölçüsü',
    );
    await addUnder('Raf montajı');
    refuse(new Error('offline'));
    await waitFor(() => {
      expect(values()).toEqual(['Kapı ölçüsü', '']);
    });
    await leave(world);
  });
});

describe('a blocked row’s tip', () => {
  test('names what the item waits on while the pointer is on its chip', async () => {
    const world = await open({ links: [blocksLink(1, id(4), id(6))] });
    const chip = must(rowOf(world, 'Raf montajı').querySelector('[data-blocked-tip]'));
    fireEvent.pointerOver(chip, { pointerType: 'mouse' });
    expect(document.querySelector('[data-blocked-tooltip]')?.textContent).toContain(
      'Tadilat firması seçimi',
    );
    await leave(world);
  });
});

describe('a carried row under reduced motion', () => {
  const ROW = 32;
  const LIST_TOP = 200;

  test('its place fades in where it stands, for the calm length, and no row slides', async () => {
    const played: { readonly on: Element; readonly frames: unknown; readonly length: unknown }[] =
      [];
    const reduced = (query: string): MediaQueryList =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }) as unknown as MediaQueryList;
    const animate = function (
      this: Element,
      frames: unknown,
      options?: number | KeyframeAnimationOptions,
    ): unknown {
      played.push({
        on: this,
        frames,
        length: typeof options === 'object' ? options.duration : options,
      });
      return { addEventListener: () => undefined, cancel: () => undefined };
    };
    // A row's box from its place in the window; anything else is the List's box at the top.
    const boxOf = function (this: Element): DOMRect {
      const at = this.getAttribute('aria-rowindex');
      const top = at === null ? LIST_TOP : LIST_TOP + (Number(at) - 1) * ROW;
      return new DOMRect(0, top, 1000, at === null ? 600 : ROW);
    };
    document.documentElement.style.setProperty('--duration-calm', '.32s');
    try {
      await having(window, 'matchMedia', { writable: true, value: reduced }, () =>
        having(HTMLElement.prototype, 'animate', { writable: true, value: animate }, () =>
          having(
            Element.prototype,
            'getBoundingClientRect',
            { writable: true, value: boxOf },
            async () => {
              const world = await open();
              const middleOf = (title: string): number =>
                rowOf(world, title).getBoundingClientRect().top + ROW / 2;
              const from = middleOf('Kira sözleşmesi');
              const to = middleOf('Tadilat firması seçimi') + ROW / 2 + 4;
              played.length = 0;
              const pointer = { pointerType: 'mouse', clientX: 300 };
              fireEvent.pointerDown(
                must(rowOf(world, 'Kira sözleşmesi').querySelector('[data-drag-handle]')),
                { ...pointer, button: 0, clientY: from },
              );
              fireEvent.pointerMove(window, { ...pointer, clientY: from + 10 });
              fireEvent.pointerMove(window, { ...pointer, clientY: to });
              await settle();
              expect(played.length).toBeGreaterThan(0);
              for (const each of played) {
                expect(rowOf(world, 'Kira sözleşmesi').contains(each.on)).toBe(true);
                expect(each.frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
                expect(each.length).toBe(320);
              }
              fireEvent.keyDown(window, { key: 'Escape' });
              fireEvent.pointerUp(window, { pointerType: 'mouse' });
              await leave(world);
            },
          ),
        ),
      );
    } finally {
      document.documentElement.style.removeProperty('--duration-calm');
    }
  });
});
