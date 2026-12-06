/**
 * Long lists drawn in windows (D-366, design §6.25): of 5 000 rows only those in sight and a few either side are in the page,
 * a screen reader is told there are 5 000, the row with focus stays mounted and in sight as the arrows walk past the window,
 * a resize of the viewport redraws the window without losing the focused row, and a short list is drawn whole.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { expectFocusOn } from '../testing/focus';
import {
  WINDOW_ALL_BELOW,
  WindowedRows,
  layoutOf,
  offsetsOf,
  windowOf,
  windowOfOffsets,
  type WindowedRowsHandle,
} from './windowed-rows';

installDom();

const ROW = 32;
const rowsOf = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, at) => `Row ${String(at + 1)}`);

let resized: (() => void) | undefined;
const realObserver = globalThis.ResizeObserver;
afterEach(() => {
  globalThis.ResizeObserver = realObserver;
  resized = undefined;
});

/** A ResizeObserver the test can fire, as the browser does when the viewport changes size. */
const observeResizes = (): void => {
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe(): void {
      // The test fires `resized` itself.
    }
    unobserve(): void {
      // Nothing is held.
    }
    disconnect(): void {
      resized = undefined;
    }
  } as unknown as typeof ResizeObserver;
};

const drawn = (view: ReturnType<typeof render>): readonly string[] =>
  view.getAllByRole('row').map((row) => row.textContent);

/** The list in a viewport of `height` px. */
const aList = (count: number, height: number): ReturnType<typeof render> => {
  observeResizes();
  const view = render(
    <WindowedRows
      label="Items"
      rows={rowsOf(count)}
      rowHeight={ROW}
      rowKey={(row) => row}
      renderRow={(row, attributes) => (
        <div {...attributes} role="row">
          {row}
        </div>
      )}
    />,
  );
  const viewport = view.getByRole('grid');
  Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: height });
  act(() => {
    resized?.();
  });
  return view;
};

describe('rows of more than one height', () => {
  test('each sits below the ones before it, and the window is found by their offsets', () => {
    // A heading of 56 every tenth row, the rest 44: a project's List with its stages.
    const heights = Array.from({ length: 5000 }, (_, at) => (at % 10 === 0 ? 56 : 44));
    const offsets = offsetsOf(heights);
    expect(offsets.slice(0, 3)).toEqual([0, 56, 100]);
    expect(offsets.at(-1)).toBe(500 * 56 + 4500 * 44);
    expect(
      windowOfOffsets({ scrollTop: 0, height: 300, offsets, count: 5000, overscan: 5 }),
    ).toEqual({
      start: 0,
      end: 12,
    });
    // Scrolled to the 1 000th row's top: it and the overscan above it.
    const top = offsets[1000] ?? 0;
    const window = windowOfOffsets({
      scrollTop: top,
      height: 300,
      offsets,
      count: 5000,
      overscan: 5,
    });
    expect(window.start).toBe(995);
    expect(window.end).toBeGreaterThan(1006);
    expect(
      windowOfOffsets({
        scrollTop: 0,
        height: 300,
        offsets: offsetsOf([44, 44]),
        count: 2,
        overscan: 5,
      }),
    ).toEqual({
      start: 0,
      end: 2,
    });
  });
});

describe('the layout after the rows change', () => {
  interface Line {
    readonly id: string;
    readonly heading: boolean;
    readonly status?: string;
  }
  const heightOf = (line: Line): number => (line.heading ? 56 : 44);
  const lines: readonly Line[] = Array.from({ length: 5000 }, (_, at) => ({
    id: String(at),
    heading: at % 10 === 0,
  }));
  const first = layoutOf(null, lines, heightOf);

  test('keeps the offsets while every changed row keeps its height (a status change)', () => {
    expect(first.offsets).toEqual(offsetsOf(lines.map(heightOf)));
    expect(layoutOf(first, lines, heightOf)).toBe(first);
    const changed = lines.with(7, { id: '7', heading: false, status: 'done' });
    const next = layoutOf(first, changed, heightOf);
    expect(next.rows).toBe(changed);
    expect(next.offsets).toBe(first.offsets);
  });

  test('lays out again when a row changes its height or the rows are others', () => {
    const taller = lines.with(7, { id: '7', heading: true });
    expect(layoutOf(first, taller, heightOf).offsets).toEqual(offsetsOf(taller.map(heightOf)));
    const fewer = lines.slice(1);
    expect(layoutOf(first, fewer, heightOf).offsets).toEqual(offsetsOf(fewer.map(heightOf)));
  });
});

describe('the window of a long list', () => {
  test('is the rows in sight and the overscan either side; all of a list under the bound', () => {
    expect(
      windowOf({ scrollTop: 0, height: 320, rowHeight: ROW, count: 5000, overscan: 5 }),
    ).toEqual({
      start: 0,
      end: 15,
    });
    expect(
      windowOf({ scrollTop: 3200, height: 320, rowHeight: ROW, count: 5000, overscan: 5 }),
    ).toEqual({ start: 95, end: 115 });
    expect(
      windowOf({ scrollTop: 32 * 4995, height: 320, rowHeight: ROW, count: 5000, overscan: 5 }),
    ).toEqual({ start: 4990, end: 5000 });
    expect(
      windowOf({
        scrollTop: 0,
        height: 320,
        rowHeight: ROW,
        count: WINDOW_ALL_BELOW - 1,
        overscan: 5,
      }),
    ).toEqual({ start: 0, end: WINDOW_ALL_BELOW - 1 });
  });

  test('5 000 rows mount only the window, and the grid says there are 5 000', () => {
    const view = aList(5000, 320);
    const rows = drawn(view);
    expect(rows.length).toBeLessThanOrEqual(20);
    expect(rows[0]).toBe('Row 1');
    const grid = view.getByRole('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe('5000');
    expect(view.getAllByRole('row')[2]?.getAttribute('aria-rowindex')).toBe('3');
    expect((grid.firstElementChild as HTMLElement).style.height).toBe(`${String(5000 * ROW)}px`);
  });

  test('a short list asked to flow lays its rows out as tall as their words; a long one is still windowed', () => {
    const list = (count: number): ReturnType<typeof render> =>
      render(
        <WindowedRows
          label="Flowing"
          rows={rowsOf(count)}
          rowHeight={ROW}
          flowWhenShort
          rowKey={(row) => row}
          renderRow={(row, attributes) => (
            <div {...attributes} role="row">
              {row}
            </div>
          )}
        />,
      );
    const short = list(3);
    const first = short.getAllByRole('row')[0];
    expect(first?.style.transform ?? '').toBe('');
    expect(first?.className).toBe('relative');
    // A row can tell flowing from windowed (a phone's List cuts a windowed title at two lines, G0c UX-H2).
    expect(first?.closest('[data-windowed]')).toBeNull();
    short.unmount();
    const long = list(WINDOW_ALL_BELOW + 10);
    expect(long.getAllByRole('row')[0]?.style.transform).toBe('translateY(0px)');
    expect(long.getAllByRole('row')[0]?.closest('[data-windowed]')).not.toBeNull();
    long.unmount();
  });

  test('a scroll that keeps the same rows in the window draws nothing again; one that moves the window draws it', () => {
    observeResizes();
    let draws = 0;
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(5000)}
        rowHeight={ROW}
        rowKey={(row) => row}
        renderRow={(row, attributes) => {
          draws += 1;
          return (
            <div {...attributes} role="row">
              {row}
            </div>
          );
        }}
      />,
    );
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    const before = draws;
    // Less than a row: the same rows are in sight, the same overscan either side.
    grid.scrollTop = ROW / 2;
    fireEvent.scroll(grid);
    grid.scrollTop = ROW - 1;
    fireEvent.scroll(grid);
    expect(draws).toBe(before);
    grid.scrollTop = ROW * 100;
    fireEvent.scroll(grid);
    expect(draws).toBeGreaterThan(before);
    expect(drawn(view)).toContain('Row 101');
  });

  test('under the bound every row is drawn', () => {
    expect(drawn(aList(WINDOW_ALL_BELOW - 1, 320))).toHaveLength(WINDOW_ALL_BELOW - 1);
  });

  test('↓ past the window scrolls to the focused row and keeps it focused; Home and End go to the ends', () => {
    const view = aList(5000, 320);
    const grid = view.getByRole('grid');
    const first = view.getByText('Row 1');
    act(() => {
      first.focus();
    });
    for (let step = 0; step < 30; step += 1)
      fireEvent.keyDown(document.activeElement ?? grid, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Row 31');
    expect(grid.scrollTop).toBe(31 * ROW - 320);
    fireEvent.scroll(grid);
    expect(drawn(view)).toContain('Row 31');
    fireEvent.keyDown(document.activeElement ?? grid, { key: 'End' });
    expect(document.activeElement?.textContent).toBe('Row 5000');
    fireEvent.keyDown(document.activeElement ?? grid, { key: 'Home' });
    expect(document.activeElement?.textContent).toBe('Row 1');
    expect(grid.scrollTop).toBe(0);
  });

  test('the focused row stays mounted while the list is scrolled away from it, and a resize keeps it', () => {
    const view = aList(5000, 320);
    const grid = view.getByRole('grid');
    act(() => {
      view.getByText('Row 3').focus();
    });
    grid.scrollTop = 32 * 2000;
    fireEvent.scroll(grid);
    expect(drawn(view)).toContain('Row 3');
    expect(drawn(view)).toContain('Row 2001');
    expect(document.activeElement?.textContent).toBe('Row 3');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 640 });
    act(() => {
      resized?.();
    });
    expect(drawn(view)).toContain('Row 2020');
    expect(document.activeElement?.textContent).toBe('Row 3');
  });

  test('a key the list leaves to its caller moves to the row the caller names, and the handle focuses any row', () => {
    observeResizes();
    const handle: { current: WindowedRowsHandle | null } = { current: null };
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(5000)}
        rowHeight={ROW}
        rowKey={(row) => row}
        handle={handle}
        // ← goes to the first row, as a tree goes to a parent.
        moveFrom={(key) => (key === 'ArrowLeft' ? 0 : null)}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            {row}
          </div>
        )}
      />,
    );
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    act(() => {
      handle.current?.focusRow(1200);
    });
    expect(document.activeElement?.textContent).toBe('Row 1201');
    expect(grid.scrollTop).toBe(1201 * ROW - 320);
    fireEvent.keyDown(document.activeElement ?? grid, { key: 'ArrowLeft' });
    expect(document.activeElement?.textContent).toBe('Row 1');
    expect(grid.scrollTop).toBe(0);
  });

  test('an arrow held with Alt, Ctrl or ⌘ is not the list’s: it is left to the screen (a row moved among its siblings)', () => {
    const view = aList(50, 320);
    act(() => {
      view.getByText('Row 2').focus();
    });
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey'] as const) {
      const event = fireEvent.keyDown(document.activeElement ?? view.getByRole('grid'), {
        key: 'ArrowDown',
        [modifier]: true,
      });
      expect(event).toBe(true);
      expect(document.activeElement?.textContent).toBe('Row 2');
    }
  });

  test('↑ and the page keys walk by a row and by a screen, stop at the ends, and a key the list does not know is left alone', () => {
    const view = aList(5000, 320);
    const grid = view.getByRole('grid');
    act(() => {
      view.getByText('Row 1').focus();
    });
    const press = (key: string): void => {
      fireEvent.keyDown(document.activeElement ?? grid, { key });
    };
    press('ArrowUp');
    expect(document.activeElement?.textContent).toBe('Row 1');
    press('PageDown');
    // A screen of 320 px is ten rows of 32.
    expect(document.activeElement?.textContent).toBe('Row 11');
    press('ArrowUp');
    expect(document.activeElement?.textContent).toBe('Row 10');
    press('PageUp');
    expect(document.activeElement?.textContent).toBe('Row 1');
    press('PageUp');
    expect(document.activeElement?.textContent).toBe('Row 1');
    press('x');
    expect(document.activeElement?.textContent).toBe('Row 1');
  });

  test('a key pressed in a control inside a row is the control’s, not the list’s', () => {
    observeResizes();
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(5000)}
        rowHeight={ROW}
        rowKey={(row) => row}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            <button type="button">{`Open ${row}`}</button>
          </div>
        )}
      />,
    );
    const button = view.getByRole('button', { name: 'Open Row 1' });
    act(() => {
      button.focus();
    });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expectFocusOn(button);
  });

  test('rows of their own heights are placed by their offsets, and the window follows them as the list scrolls', () => {
    observeResizes();
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(5000)}
        rowHeight={ROW}
        // Every hundredth row is a heading twice as tall.
        heightOf={(row) => (Number(row.split(' ')[1]) % 100 === 1 ? ROW * 2 : ROW)}
        rowKey={(row) => row}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            {row}
          </div>
        )}
      />,
    );
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    expect(view.getByText('Row 2').style.transform).toBe(`translateY(${String(ROW * 2)}px)`);
    // Row 101 starts after 100 rows and one taller heading: 101 rows' worth.
    grid.scrollTop = ROW * 101;
    fireEvent.scroll(grid);
    expect(view.getByText('Row 101').style.transform).toBe(`translateY(${String(ROW * 101)}px)`);
    expect(view.getByText('Row 101').style.height).toBe(`${String(ROW * 2)}px`);
  });
});
