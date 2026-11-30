/**
 * Long lists drawn in windows (D-366, design §6.25): of 5 000 rows only those in sight and a few either side are in the page,
 * a screen reader is told there are 5 000, the row with focus stays mounted and in sight as the arrows walk past the window,
 * a resize of the viewport redraws the window without losing the focused row, and a short list is drawn whole.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { WINDOW_ALL_BELOW, WindowedRows, windowOf, type WindowedRowsHandle } from './windowed-rows';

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
});
