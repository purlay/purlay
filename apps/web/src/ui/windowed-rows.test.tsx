/**
 * Long lists drawn in windows (D-366, design §6.25): of 5 000 rows only those in sight and a few either side are in the page,
 * a screen reader is told there are 5 000, the row with focus stays mounted and in sight as the arrows walk past the window,
 * a resize of the viewport redraws the window without losing the focused row, and a short list is drawn whole.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, render, within } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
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

describe('lines that come and go under the rows', () => {
  const LINE = 72;
  const isLine = (row: string): boolean => row.startsWith('Why ');
  const heightOf = (row: string): number => (isLine(row) ? LINE : ROW);
  /** Under each of the rows `refused` its line. */
  const withLines = (refused: ReadonlySet<number>): readonly string[] =>
    rowsOf(300).flatMap((row, at) =>
      refused.has(at + 1) ? [row, `Why ${String(at + 1)}`] : [row],
    );
  const EVEN = new Set(Array.from({ length: 150 }, (_, at) => (at + 1) * 2));

  const list = (rows: readonly string[]): React.JSX.Element => (
    <WindowedRows
      label="Items"
      rows={rows}
      rowHeight={ROW}
      heightOf={heightOf}
      isAside={isLine}
      rowKey={(row) => row}
      renderRow={(row, attributes) => (
        <div {...attributes} role="row">
          {row}
        </div>
      )}
    />
  );
  /** Where a row stands in sight, from the viewport's top; none where it is not drawn. */
  const placeOf = (view: ReturnType<typeof render>, words: string): number | null => {
    const row = view.queryByRole('row', { name: words });
    if (row === null) return null;
    const top = Number(/translateY\((-?[\d.]+)px\)/u.exec(row.style.transform)?.[1]);
    return top - view.getByRole('grid').scrollTop;
  };
  const scrolledTo = (rows: readonly string[], top: number): ReturnType<typeof render> => {
    observeResizes();
    const view = render(list(rows));
    const viewport = view.getByRole('grid');
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    viewport.scrollTop = top;
    fireEvent.scroll(viewport);
    return view;
  };

  test('put a hundred above, the row in sight stays where it is, and stays as they go', () => {
    const view = scrolledTo(rowsOf(300), 199 * ROW);
    expect(placeOf(view, 'Row 200')).toBe(0);
    view.rerender(list(withLines(EVEN)));
    expect(placeOf(view, 'Row 200')).toBe(0);
    expect(placeOf(view, 'Why 200')).toBe(ROW);
    view.rerender(list(rowsOf(300)));
    expect(placeOf(view, 'Row 200')).toBe(0);
  });

  test('at the very top they are seen as they come, and other rows moved move what is in sight', () => {
    const atTop = scrolledTo(rowsOf(300), 0);
    atTop.rerender(list(withLines(new Set([1]))));
    expect(placeOf(atTop, 'Row 1')).toBe(0);
    expect(placeOf(atTop, 'Why 1')).toBe(ROW);
    atTop.unmount();
    // A row made above: the scroll stays, as it does for every change the person asked for.
    const view = scrolledTo(rowsOf(300), 199 * ROW);
    view.rerender(list(['Row 0', ...withLines(EVEN)]));
    expect(view.getByRole('grid').scrollTop).toBe(199 * ROW);
  });

  /**
   * The viewport's scroll as a browser has it: never past the end of the rows as they are in the page, so rows that go cut it
   * short.
   */
  const scrollsWithinItsRows = (viewport: HTMLElement): void => {
    let top = viewport.scrollTop;
    const end = (): number =>
      Number.parseFloat(viewport.querySelector<HTMLElement>('[data-rows]')?.style.height ?? '') -
      viewport.clientHeight;
    Object.defineProperty(viewport, 'scrollTop', {
      configurable: true,
      get: () => Math.min(top, end()),
      set: (to: number) => {
        top = Math.max(0, Math.min(to, end()));
      },
    });
  };

  test('scrolled by hand with no scroll told yet, the lines keep the row the hand reached, not the one before (#2995)', () => {
    const view = scrolledTo(rowsOf(300), 199 * ROW);
    const viewport = view.getByRole('grid');
    scrollsWithinItsRows(viewport);
    // Down, then up: in the very frame the lines come, before the browser has said so.
    viewport.scrollTop = 209 * ROW;
    view.rerender(list(withLines(EVEN)));
    expect(placeOf(view, 'Row 210')).toBe(0);
    // Ten rows up, and the five lines among them: row 200, which the lines then leave.
    viewport.scrollTop -= 10 * ROW + 5 * LINE;
    view.rerender(list(rowsOf(300)));
    expect(placeOf(view, 'Row 200')).toBe(0);
    // To the very top: nothing is above, and nothing takes the hand back down.
    viewport.scrollTop = 0;
    view.rerender(list(withLines(EVEN)));
    expect(viewport.scrollTop).toBe(0);
  });

  test('lines that go at the list’s end cut the scroll short, and the row in sight still stays', () => {
    const view = scrolledTo(rowsOf(300), 0);
    const viewport = view.getByRole('grid');
    scrollsWithinItsRows(viewport);
    view.rerender(list(withLines(EVEN)));
    viewport.scrollTop = Number.MAX_SAFE_INTEGER;
    fireEvent.scroll(viewport);
    const before = placeOf(view, 'Row 300');
    view.rerender(list(rowsOf(300)));
    // Its own line went from under it, which the end of the list makes up for.
    expect(placeOf(view, 'Row 300')).toBe((before ?? 0) + LINE);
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

  test('a cell asked for again in the commit that focused it is still focused when it is asked for later (#2018)', () => {
    observeResizes();
    const handle: { current: WindowedRowsHandle | null } = { current: null };
    // The List's way (D-448): a cell is asked for by a layout effect after the commit that ends an editor, and the menu the
    // focus leaves ends once more as the cell takes it, asking for the same cell again in that same commit.
    const asked: { current: number | null } = { current: null };
    let askedAgain = false;
    const Caller = (): React.JSX.Element => {
      const [, setFocused] = useState(0);
      useLayoutEffect(() => {
        const at = asked.current;
        if (at === null) return;
        asked.current = null;
        handle.current?.focusCell(at, 'status');
        setFocused((times) => times + 1);
      });
      return (
        <WindowedRows
          label="Items"
          rows={rowsOf(50)}
          rowHeight={ROW}
          rowKey={(row) => row}
          handle={handle}
          cellsOf={() => ['title', 'status']}
          renderRow={(row, attributes, _index, stopCell) => (
            <div {...attributes} role="row">
              {['title', 'status'].map((column) => (
                <div
                  key={column}
                  role="gridcell"
                  data-cell={column}
                  tabIndex={stopCell === column ? 0 : -1}
                  onFocus={() => {
                    if (askedAgain) return;
                    askedAgain = true;
                    asked.current = 2;
                  }}
                >
                  {`${row} ${column}`}
                </div>
              ))}
            </div>
          )}
        />
      );
    };
    const view = render(<Caller />);
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    const cell = view.getByText('Row 3 status');
    asked.current = 2;
    view.rerender(<Caller />);
    expectFocusOn(cell);
    expect(askedAgain).toBe(true);
    // The focus goes elsewhere (a dialog under the cell) and comes back to the same cell by the keys.
    act(() => {
      cell.blur();
    });
    act(() => {
      handle.current?.focusCell(2, 'status');
    });
    expectFocusOn(cell);
  });

  test('the cell that holds the stop, asked for again, is focused without drawing the rows again (D-448: its editor closed)', () => {
    observeResizes();
    const handle: { current: WindowedRowsHandle | null } = { current: null };
    let drawnRows = 0;
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(50)}
        rowHeight={ROW}
        rowKey={(row) => row}
        handle={handle}
        cellsOf={() => ['title', 'status']}
        renderRow={(row, attributes, _index, stopCell) => {
          drawnRows += 1;
          return (
            <div {...attributes} role="row">
              {['title', 'status'].map((column) => (
                <div
                  key={column}
                  role="gridcell"
                  data-cell={column}
                  tabIndex={stopCell === column ? 0 : -1}
                >
                  {`${row} ${column}`}
                </div>
              ))}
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
    act(() => {
      handle.current?.focusCell(2, 'status');
    });
    const cell = view.getByText('Row 3 status');
    expectFocusOn(cell);
    // The cell's editor took the focus and is gone with it: the focus comes back to the cell, and no row is drawn for it.
    // Asked twice: React may render a component once more for a state set to what it holds just after it changed, which
    // asks nothing of the rows; the second time holds no such render.
    const editorGone = (): void => {
      act(() => {
        cell.blur();
      });
      act(() => {
        handle.current?.focusCell(2, 'status');
      });
      expectFocusOn(cell);
    };
    editorGone();
    drawnRows = 0;
    editorGone();
    expect(drawnRows).toBe(0);
    // Another column of the same row is still asked of a render, its cell taking the stop.
    act(() => {
      handle.current?.focusCell(2, 'title');
    });
    expectFocusOn(view.getByText('Row 3 title'));
    expect(view.getByText('Row 3 title').tabIndex).toBe(0);
    expect(drawnRows).toBeGreaterThan(0);
    // Another row asked first in the same turn, the cell asked last is still where the focus ends, as each ask is answered
    // in its order.
    act(() => {
      handle.current?.focusRow(5);
      handle.current?.focusCell(2, 'title');
    });
    expectFocusOn(view.getByText('Row 3 title'));
    expect(view.getByText('Row 3 title').tabIndex).toBe(0);
  });

  test('an arrow held with Alt or Ctrl is not the list’s: it is left to the screen (a row moved among its siblings)', () => {
    const view = aList(50, 320);
    act(() => {
      view.getByText('Row 2').focus();
    });
    for (const modifier of ['altKey', 'ctrlKey'] as const) {
      const event = fireEvent.keyDown(document.activeElement ?? view.getByRole('grid'), {
        key: 'ArrowDown',
        [modifier]: true,
      });
      expect(event).toBe(true);
      expect(document.activeElement?.textContent).toBe('Row 2');
    }
  });

  test('Ctrl or ⌘ with Home or End, and ⌘↑ ⌘↓, jump to the first and the last row (D-446)', () => {
    const view = aList(50, 320);
    act(() => {
      view.getByText('Row 20').focus();
    });
    const press = (init: Parameters<typeof fireEvent.keyDown>[1]): void => {
      fireEvent.keyDown(document.activeElement ?? view.getByRole('grid'), init);
    };
    press({ key: 'End', ctrlKey: true });
    expect(document.activeElement?.textContent).toBe('Row 50');
    press({ key: 'Home', metaKey: true });
    expect(document.activeElement?.textContent).toBe('Row 1');
    press({ key: 'ArrowDown', metaKey: true });
    expect(document.activeElement?.textContent).toBe('Row 50');
    press({ key: 'ArrowUp', metaKey: true });
    expect(document.activeElement?.textContent).toBe('Row 1');
    // Alt with a jump is someone else's.
    press({ key: 'End', ctrlKey: true, altKey: true });
    expect(document.activeElement?.textContent).toBe('Row 1');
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

describe('a head row of column heads inside the scroller (the List, D-429)', () => {
  const HEAD = 36;
  const COLUMNS = ['check', 'title', 'status', 'due'] as const;

  /** The list with a head of four columns: the box's holds a control, the rest are heads that take the focus themselves. */
  const aHeadedList = (
    count: number,
    height: number,
    extra: {
      readonly insetBottom?: number;
      readonly columns?: readonly string[];
      readonly minWidth?: number;
      readonly fit?: boolean;
    } = {},
  ): ReturnType<typeof render> & { readonly drawWith: (columns: readonly string[]) => void } => {
    observeResizes();
    const { columns: shown = COLUMNS, ...rest } = extra;
    const list = (columns: readonly string[]): React.ReactElement => (
      <WindowedRows
        label="Items"
        rows={rowsOf(count)}
        rowHeight={ROW}
        rowKey={(row) => row}
        colCount={columns.length}
        multiselectable
        {...rest}
        head={{
          height: HEAD,
          landing: 'title',
          columns,
          render: (cell) => (
            <div role="row" aria-rowindex={1}>
              {columns.map((column, at) =>
                column === 'check' ? (
                  <div key={column} role="columnheader" aria-colindex={at + 1}>
                    <button type="button" role="checkbox" aria-checked={false} {...cell(column)}>
                      Select all
                    </button>
                  </div>
                ) : (
                  <div key={column} role="columnheader" aria-colindex={at + 1} {...cell(column)}>
                    {column}
                  </div>
                ),
              )}
            </div>
          ),
        }}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            {row}
          </div>
        )}
      />
    );
    const view = render(list(shown));
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: height });
    act(() => {
      resized?.();
    });
    return {
      ...view,
      drawWith: (columns): void => {
        view.rerender(list(columns));
      },
    };
  };
  const head = (view: ReturnType<typeof render>, name: string): HTMLElement =>
    view.getByRole('columnheader', { name });
  const press = (key: string): void => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
  };
  const stops = (view: ReturnType<typeof render>): readonly string[] =>
    [...view.getByRole('grid').querySelectorAll('[tabindex="0"]')].map(
      (element) => element.textContent,
    );

  test('fitted, the viewport is as tall as its head, its rows and the room under them; else it fills its box', () => {
    const fitted = aHeadedList(3, 900, { fit: true, insetBottom: 56 });
    const grid = fitted.getByRole('grid');
    expect(grid.style.height).toBe(`${String(HEAD + 3 * ROW + 56)}px`);
    expect(grid.className).toContain('min-h-0');
    expect(grid.className).not.toContain('h-full');
    fitted.unmount();

    const filling = aHeadedList(3, 900);
    expect(filling.getByRole('grid').style.height).toBe('');
    expect(filling.getByRole('grid').className).toContain('h-full');
  });

  test('fitted, it keeps room for a sideways scrollbar, so the bar never makes it scroll', () => {
    const view = aHeadedList(3, 900, { fit: true });
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'offsetHeight', { configurable: true, value: 915 });
    act(() => {
      resized?.();
    });
    expect(grid.style.height).toBe(`${String(HEAD + 3 * ROW + 15)}px`);
  });

  test('the head is row 1 in a rowgroup of its own, the body rows follow from 2, and the count says both', () => {
    const view = aHeadedList(5000, 320);
    const grid = view.getByRole('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe('5001');
    expect(grid.getAttribute('aria-colcount')).toBe('4');
    expect(grid.getAttribute('aria-multiselectable')).toBe('true');
    const [head, body, ...more] = view.getAllByRole('rowgroup');
    expect(more).toHaveLength(0);
    if (head === undefined || body === undefined) throw new Error('the grid has no two rowgroups');
    expect(within(head).getAllByRole('columnheader')).toHaveLength(4);
    expect(view.getByText('Row 1').getAttribute('aria-rowindex')).toBe('2');
    expect(within(body).getByText('Row 1')).toBeDefined();
  });

  test('↑ from the first row enters the head at its landing column; ← → Home End walk the heads; ↓ goes back; one tab stop throughout', () => {
    const view = aHeadedList(50, 320);
    expect(stops(view)).toEqual(['Row 1']);
    act(() => {
      view.getByText('Row 1').focus();
    });
    press('ArrowUp');
    expectFocusOn(head(view, 'title'));
    expect(stops(view)).toEqual(['title']);
    press('ArrowRight');
    expectFocusOn(head(view, 'status'));
    press('End');
    expectFocusOn(head(view, 'due'));
    press('ArrowRight');
    expectFocusOn(head(view, 'due'));
    press('Home');
    // The box's head is its control: the focus lands on the checkbox itself.
    expectFocusOn(view.getByRole('checkbox', { name: 'Select all' }));
    press('ArrowLeft');
    expectFocusOn(view.getByRole('checkbox', { name: 'Select all' }));
    press('ArrowRight');
    press('ArrowRight');
    expect(stops(view)).toEqual(['status']);
    press('ArrowDown');
    expectFocusOn(view.getByText('Row 1'));
    expect(stops(view)).toEqual(['Row 1']);
    // The head remembers its column: ↑ again lands where the focus left it.
    press('ArrowUp');
    expectFocusOn(head(view, 'status'));
    press('Escape');
    expectFocusOn(view.getByText('Row 1'));
  });

  test('a row the handle focuses while the head holds the stop gets its walked cell with the stop: a cell without it is not focusable (D-446)', () => {
    observeResizes();
    const handle: { current: WindowedRowsHandle | null } = { current: null };
    const CELLS = ['title', 'status', 'due'] as const;
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(50)}
        rowHeight={ROW}
        rowKey={(row) => row}
        colCount={COLUMNS.length}
        handle={handle}
        cellsOf={() => CELLS}
        head={{
          height: HEAD,
          landing: 'title',
          columns: CELLS,
          render: (cell) => (
            <div role="row" aria-rowindex={1}>
              {CELLS.map((column, at) => (
                <div key={column} role="columnheader" aria-colindex={at + 1} {...cell(column)}>
                  {column}
                </div>
              ))}
            </div>
          ),
        }}
        renderRow={(row, attributes, _index, stopCell) => (
          <div {...attributes} role="row">
            {CELLS.map((column) => (
              <div
                key={column}
                role="gridcell"
                data-cell={column}
                {...(stopCell === column ? { tabIndex: 0 } : {})}
              >
                {`${row} ${column}`}
              </div>
            ))}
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
      view.getByText('Row 1 title').closest<HTMLElement>('[role="row"]')?.focus();
    });
    press('ArrowRight');
    press('ArrowRight');
    expectFocusOn(view.getByText('Row 1 status'));
    // Into the head, the column kept; then a row focused from outside the keys (a palette's jump, a panel closed).
    press('ArrowUp');
    expectFocusOn(head(view, 'status'));
    // A browser focuses no div without a tab index; this DOM does, so what the cell held when it was focused is read.
    const focusedWith: (string | null)[] = [];
    const focus = spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
      this: HTMLElement,
    ) {
      focusedWith.push(this.getAttribute('tabindex'));
    });
    act(() => {
      handle.current?.focusRow(3);
    });
    focus.mockRestore();
    expect(focusedWith).toEqual(['0']);
    expect(view.getByText('Row 4 status').getAttribute('tabindex')).toBe('0');
    expect(stops(view)).toEqual(['Row 4 status']);
  });

  test('says there is more to the right until the rows reach their end, as they scroll and as the frame changes', () => {
    const view = aHeadedList(50, 320, { minWidth: 1000 });
    const grid = view.getByRole('grid');
    const sized = (client: number, content: number, left: number): void => {
      Object.defineProperty(grid, 'clientWidth', { configurable: true, value: client });
      Object.defineProperty(grid, 'scrollWidth', { configurable: true, value: content });
      Object.defineProperty(grid, 'scrollLeft', {
        configurable: true,
        writable: true,
        value: left,
      });
    };
    sized(600, 1000, 0);
    act(() => {
      resized?.();
    });
    expect(grid.hasAttribute('data-more-x')).toBe(true);
    expect(grid.hasAttribute('data-scrolled-x')).toBe(false);
    sized(600, 1000, 400);
    fireEvent.scroll(grid);
    expect(grid.hasAttribute('data-more-x')).toBe(false);
    expect(grid.hasAttribute('data-scrolled-x')).toBe(true);
    // A wider frame holds every column: nothing to the right, nothing scrolled.
    sized(1200, 1200, 0);
    act(() => {
      resized?.();
    });
    expect(grid.hasAttribute('data-more-x')).toBe(false);
    expect(grid.hasAttribute('data-scrolled-x')).toBe(false);
  });

  test('a list that never scrolls sideways says nothing of more to the right', () => {
    const view = aHeadedList(50, 320);
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientWidth', { configurable: true, value: 600 });
    Object.defineProperty(grid, 'scrollWidth', { configurable: true, value: 1000 });
    act(() => {
      resized?.();
    });
    fireEvent.scroll(grid);
    expect(grid.hasAttribute('data-more-x')).toBe(false);
  });

  test('a head the keys reach is scrolled the least that shows it, at once, never by the focus itself', () => {
    const view = aHeadedList(50, 320);
    act(() => {
      view.getByText('Row 1').focus();
    });
    const scrolled = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(
      () => undefined,
    );
    const focused = spyOn(HTMLElement.prototype, 'focus');
    try {
      press('ArrowUp');
      press('ArrowRight');
      press('End');
      // Measured in a browser by projects-list-columns.e2e.ts: here, that each head asks the nearest scroll and no animation.
      const nearest: ScrollIntoViewOptions = { block: 'nearest', inline: 'nearest' };
      expect(scrolled.mock.contexts.map((each) => (each as HTMLElement).textContent)).toEqual([
        'title',
        'status',
        'due',
      ]);
      expect(scrolled.mock.calls).toEqual([[nearest], [nearest], [nearest]]);
      expect(focused.mock.calls).toEqual([
        [{ preventScroll: true }],
        [{ preventScroll: true }],
        [{ preventScroll: true }],
      ]);
    } finally {
      scrolled.mockRestore();
      focused.mockRestore();
    }
  });

  test('↓ from the head goes to the first row even when the tab stop was further down', () => {
    const view = aHeadedList(50, 320);
    act(() => {
      view.getByText('Row 5').focus();
    });
    act(() => {
      head(view, 'due').focus();
    });
    expect(stops(view)).toEqual(['due']);
    press('ArrowDown');
    expectFocusOn(view.getByText('Row 1'));
  });

  test('a key the head does not take is left alone', () => {
    const view = aHeadedList(50, 320);
    act(() => {
      head(view, 'status').focus();
    });
    const event = fireEvent.keyDown(head(view, 'status'), { key: 'Enter' });
    expect(event).toBe(true);
    expect(fireEvent.keyDown(head(view, 'status'), { key: 'ArrowRight', altKey: true })).toBe(true);
    expectFocusOn(head(view, 'status'));
  });

  test('without a head, ↑ on the first row stays there and the rows count from 1 (My work, the Board)', () => {
    const view = aList(50, 320);
    const grid = view.getByRole('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe('50');
    expect(grid.getAttribute('aria-colcount')).toBeNull();
    expect(grid.getAttribute('aria-multiselectable')).toBeNull();
    expect(view.queryAllByRole('rowgroup')).toHaveLength(0);
    expect(view.getByText('Row 1').getAttribute('aria-rowindex')).toBe('1');
    act(() => {
      view.getByText('Row 1').focus();
    });
    press('ArrowUp');
    expectFocusOn(view.getByText('Row 1'));
  });

  test('the rows in the window are found below the head: scrolled to row 101, rows from 96 are drawn', () => {
    const view = aHeadedList(5000, 320);
    const grid = view.getByRole('grid');
    grid.scrollTop = HEAD + ROW * 100;
    fireEvent.scroll(grid);
    expect(drawn(view)).toContain('Row 96');
    expect(drawn(view)).not.toContain('Row 90');
  });

  test('a page is the rows that show between the head and the foot', () => {
    const view = aHeadedList(5000, 320, { insetBottom: 64 });
    act(() => {
      view.getByText('Row 1').focus();
    });
    press('PageDown');
    // 320 − 36 − 64 = 220 px: six rows of 32.
    expect(document.activeElement?.textContent).toBe('Row 7');
  });

  test('a row the keys reach is kept 8 px clear of the sticky head going up, and of the foot going down', () => {
    const view = aHeadedList(5000, 320, { insetBottom: 64 });
    const grid = view.getByRole('grid');
    act(() => {
      view.getByText('Row 1').focus();
    });
    for (let step = 0; step < 30; step += 1) press('ArrowDown');
    expect(document.activeElement?.textContent).toBe('Row 31');
    // Row 31's bottom is the head and 31 rows down; it ends 64 + 8 above the viewport's foot.
    expect(grid.scrollTop).toBe(HEAD + 31 * ROW - 320 + 64 + 8);
    for (let step = 0; step < 20; step += 1) press('ArrowUp');
    expect(document.activeElement?.textContent).toBe('Row 11');
    // Row 11's top sits 8 px below the head, never under it.
    expect(grid.scrollTop).toBe(HEAD + 10 * ROW - HEAD - 8);
  });

  test('a row focused from outside the keys (Tab) while under the head is scrolled clear of it', () => {
    const view = aHeadedList(5000, 320);
    const grid = view.getByRole('grid');
    // Row 11 half under the head.
    grid.scrollTop = 10 * ROW + ROW / 2;
    fireEvent.scroll(grid);
    act(() => {
      view.getByText('Row 11').focus();
    });
    expect(grid.scrollTop).toBe(10 * ROW - 8);
  });

  test('a row pressed with the pointer while partly under the head stays where it is, so the press lands on what it was over', () => {
    const view = aHeadedList(5000, 320, { insetBottom: 64 });
    const grid = view.getByRole('grid');
    grid.scrollTop = 10 * ROW + ROW / 2;
    fireEvent.scroll(grid);
    const row = view.getByText('Row 11');
    // A press focuses on its way down; the click that follows must find the same control under the pointer.
    fireEvent.pointerDown(row);
    act(() => {
      row.focus();
    });
    fireEvent.click(row);
    expect(grid.scrollTop).toBe(10 * ROW + ROW / 2);
    // Near the bar at the foot likewise: nothing scrolls under a pointer.
    const low = view.getByText('Row 18');
    fireEvent.pointerDown(low);
    act(() => {
      low.focus();
    });
    fireEvent.click(low);
    expect(grid.scrollTop).toBe(10 * ROW + ROW / 2);
  });

  test('after a press, the next focus the keys bring is cleared of the head again', () => {
    const view = aHeadedList(5000, 320);
    const grid = view.getByRole('grid');
    grid.scrollTop = 10 * ROW + ROW / 2;
    fireEvent.scroll(grid);
    const pressed = view.getByText('Row 15');
    fireEvent.pointerDown(pressed);
    act(() => {
      pressed.focus();
    });
    fireEvent.click(pressed);
    act(() => {
      view.getByText('Row 11').focus();
    });
    expect(grid.scrollTop).toBe(10 * ROW - 8);
  });

  test('a press that never clicked (a drag) ends once the focus leaves the list', () => {
    const view = aHeadedList(5000, 320);
    const grid = view.getByRole('grid');
    grid.scrollTop = 10 * ROW + ROW / 2;
    fireEvent.scroll(grid);
    const pressed = view.getByText('Row 15');
    fireEvent.pointerDown(pressed);
    act(() => {
      pressed.focus();
    });
    act(() => {
      pressed.blur();
    });
    act(() => {
      view.getByText('Row 11').focus();
    });
    expect(grid.scrollTop).toBe(10 * ROW - 8);
  });

  test('a head that holds the tab stop and then goes (a column hidden, a narrower window) hands the stop back to the rows', () => {
    const view = aHeadedList(5000, 320);
    act(() => {
      view.getByText('Row 1').focus();
    });
    press('ArrowUp');
    press('End');
    expectFocusOn(head(view, 'due'));
    view.drawWith(['check', 'title', 'status']);
    // Without the column the grid would have no stop at all, and Tab would pass it by.
    expect(stops(view)).toEqual(['Row 1']);
    // Drawn again, the column does not take the stop back from the row.
    view.drawWith(COLUMNS);
    expect(stops(view)).toEqual(['Row 1']);
  });

  test('↑ from the first row lands on the landing column when the head last left is gone', () => {
    const view = aHeadedList(5000, 320);
    act(() => {
      view.getByText('Row 1').focus();
    });
    press('ArrowUp');
    press('End');
    press('ArrowDown');
    view.drawWith(['check', 'title', 'status']);
    press('ArrowUp');
    expectFocusOn(head(view, 'title'));
  });

  test('on a head, ↑ and Space do not scroll the list (nothing is above the head; a head is not a button)', () => {
    const view = aHeadedList(5000, 320);
    act(() => {
      view.getByText('Row 1').focus();
    });
    press('ArrowUp');
    const title = head(view, 'title');
    expectFocusOn(title);
    // `fireEvent` answers false when the default was prevented.
    expect(fireEvent.keyDown(title, { key: 'ArrowUp' })).toBe(false);
    expect(fireEvent.keyDown(title, { key: ' ' })).toBe(false);
    expectFocusOn(title);
    // The box's head is a control: Space is its own, to choose every row.
    press('Home');
    const box = view.getByRole('checkbox', { name: 'Select all' });
    expect(fireEvent.keyDown(box, { key: ' ' })).toBe(true);
  });

  test('the head says once rows run under it, so it can lift with an edge', () => {
    const view = aHeadedList(5000, 320);
    const grid = view.getByRole('grid');
    const group = view.getAllByRole('rowgroup')[0];
    expect(group?.hasAttribute('data-scrolled')).toBe(false);
    grid.scrollTop = 4;
    fireEvent.scroll(grid);
    expect(group?.hasAttribute('data-scrolled')).toBe(true);
    grid.scrollTop = 0;
    fireEvent.scroll(grid);
    expect(group?.hasAttribute('data-scrolled')).toBe(false);
  });
});

describe('a heading held under the head, and a foot (the List, D-445)', () => {
  /** Every tenth row heads the nine after it. */
  const headOf = (index: number): number => Math.floor(index / 10) * 10;
  const aGrouped = (): ReturnType<typeof render> => {
    observeResizes();
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(5000)}
        rowHeight={ROW}
        rowKey={(row) => row}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            {row}
          </div>
        )}
        stuck={{
          levels: [{ height: ROW, headOf }],
          render: (index) => <span>{`Held ${String(index + 1)}`}</span>,
        }}
        foot={{
          height: ROW,
          columns: [],
          landing: 'title',
          render: (rowIndex) => (
            <div role="row" aria-rowindex={rowIndex}>
              Totals
            </div>
          ),
        }}
      />,
    );
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    return view;
  };
  const held = (view: ReturnType<typeof render>): HTMLElement | null =>
    view.container.querySelector<HTMLElement>('[data-stuck-heading]');
  const scrollTo = (view: ReturnType<typeof render>, top: number): void => {
    const grid = view.getByRole('grid');
    grid.scrollTop = top;
    fireEvent.scroll(grid);
  };

  test('holds the heading whose rows run under the head, hidden from a screen reader; none at the top', () => {
    const view = aGrouped();
    expect(held(view)?.getAttribute('aria-hidden')).toBe('true');
    expect(held(view)?.textContent).toBe('');
    scrollTo(view, ROW * 3);
    expect(held(view)?.textContent).toBe('Held 1');
    scrollTo(view, ROW * 12);
    expect(held(view)?.textContent).toBe('Held 11');
    // Back at the top, the heading is in its own row again.
    scrollTo(view, 0);
    expect(held(view)?.textContent).toBe('');
  });

  test('the next heading coming up under it pushes it up by as much as it overlaps', () => {
    const view = aGrouped();
    scrollTo(view, ROW * 9 + ROW / 2);
    expect(held(view)?.textContent).toBe('Held 1');
    const copy = held(view)?.querySelector<HTMLElement>('.h-full');
    expect(copy?.style.transform).toBe(`translateY(${String(-ROW / 2)}px)`);
    // At the head, the next heading's own row is in sight: nothing is held over it.
    scrollTo(view, ROW * 10);
    expect(held(view)?.textContent).toBe('');
    scrollTo(view, ROW * 10 + 1);
    expect(held(view)?.textContent).toBe('Held 11');
  });

  test('a second level is held under the first, pushed up by the next heading of either (D-542)', () => {
    observeResizes();
    // Every tenth row heads its group; the next and the fifth after it head its two parts.
    const partOf = (index: number): number | null => {
      const place = index % 10;
      return place === 0 ? null : index - place + (place < 6 ? 1 : 6);
    };
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(5000)}
        rowHeight={ROW}
        rowKey={(row) => row}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            {row}
          </div>
        )}
        stuck={{
          levels: [
            { height: ROW, headOf },
            { height: ROW, headOf: partOf },
          ],
          render: (index) => <span>{`Held ${String(index)}`}</span>,
        }}
      />,
    );
    const grid = view.getByRole('grid');
    Object.defineProperty(grid, 'clientHeight', { configurable: true, value: 320 });
    act(() => {
      resized?.();
    });
    const copies = (): (readonly [string | null, string])[] =>
      [...(held(view)?.querySelectorAll<HTMLElement>('.h-full') ?? [])].map((copy) => [
        copy.textContent,
        copy.style.transform,
      ]);
    scrollTo(view, ROW * 2);
    expect(copies()).toEqual([
      ['Held 0', ''],
      ['Held 1', ''],
    ]);
    // The next part pushes the part's copy, not the group's.
    scrollTo(view, ROW * 4.5);
    expect(copies()).toEqual([
      ['Held 0', ''],
      ['Held 1', `translateY(${String(-ROW / 2)}px)`],
    ]);
    // The next group pushes the part out first, then the group's own copy.
    scrollTo(view, ROW * 8.5);
    expect(copies()).toEqual([
      ['Held 0', ''],
      ['Held 6', `translateY(${String(-ROW / 2)}px)`],
    ]);
    scrollTo(view, ROW * 9.5);
    expect(copies()).toEqual([['Held 0', `translateY(${String(-ROW / 2)}px)`]]);
    scrollTo(view, 0);
    expect(copies()).toEqual([]);
  });

  test('a foot is the grid’s last row, counted in it', () => {
    const view = aGrouped();
    const grid = view.getByRole('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe('5001');
    expect(view.getByText('Totals').getAttribute('aria-rowindex')).toBe('5001');
  });
});

describe('what covers the foot of the rows', () => {
  test('leaves room after the last row as tall as it is, so the last rows scroll out from under it', () => {
    observeResizes();
    const view = render(
      <WindowedRows
        label="Items"
        rows={rowsOf(7)}
        rowHeight={ROW}
        rowKey={(row) => row}
        insetBottom={56}
        renderRow={(row, attributes) => (
          <div {...attributes} role="row">
            {row}
          </div>
        )}
      />,
    );
    const rows = view.container.querySelector<HTMLElement>('[data-rows]');
    expect(rows?.style.marginBottom).toBe('56px');
  });
});
