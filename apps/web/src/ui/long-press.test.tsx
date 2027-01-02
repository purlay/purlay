/** The app's one long press (`ui/long-press.ts`), on a hook of its own with faked time: what holds, and each way it ends. */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { LONG_PRESS_MS, useLongPress, type HoldingPointers, type LongPress } from './long-press';

installDom();

const held: string[] = [];
let press: LongPress<string>;

const Row = ({
  pointers,
  subject = 'row',
  said = '',
}: {
  readonly pointers: HoldingPointers;
  readonly subject?: string | null;
  readonly said?: string;
}): React.JSX.Element => {
  press = useLongPress<string>(pointers, (what, at) => {
    held.push(`${what}${said} ${String(at.x)},${String(at.y)}`);
  });
  return (
    <button
      type="button"
      onPointerDown={(event) => {
        press.pointerDown(event, subject);
      }}
      onPointerMove={press.pointerMove}
    >
      row
    </button>
  );
};

const draw = (
  pointers: HoldingPointers = 'finger',
): { readonly row: HTMLElement; readonly view: ReturnType<typeof render> } => {
  const view = render(<Row pointers={pointers} />);
  return { view, row: view.getByRole('button') };
};

const down = (row: HTMLElement, pointerType = 'touch', button = 0): void => {
  fireEvent.pointerDown(row, { pointerType, button, clientX: 30, clientY: 200 });
};
const wait = (ms = LONG_PRESS_MS): void => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};
const visibility = (state: DocumentVisibilityState): void => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  fireEvent(document, new Event('visibilitychange'));
};

beforeEach(() => {
  jest.useFakeTimers();
  held.length = 0;
});
afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
  jest.useRealTimers();
});

describe('what holds', () => {
  test('a finger still for the half second, told where it went down, and its click is the hold’s once', () => {
    const { row } = draw();
    down(row);
    wait(LONG_PRESS_MS - 1);
    expect(held).toEqual([]);
    expect(press.holding()).toBe(true);
    wait(1);
    expect(held).toEqual(['row 30,200']);
    expect(press.holding()).toBe(true);
    expect(press.consumeClick()).toBe(true);
    expect(press.consumeClick()).toBe(false);
    expect(press.holding()).toBe(false);
  });

  test('where only a finger holds, a pen and a mouse do not', () => {
    const { row } = draw('finger');
    down(row, 'pen');
    wait();
    down(row, 'mouse');
    wait();
    expect(held).toEqual([]);
  });

  test('where the main button holds, a pen and a mouse’s main button do, and its other buttons do not', () => {
    const { row } = draw('main-button');
    down(row, 'mouse', 2);
    wait();
    expect(held).toEqual([]);
    down(row, 'mouse');
    wait();
    down(row, 'pen');
    wait();
    expect(held).toHaveLength(2);
  });

  test('a press that is nobody’s holds nothing, and ends the one before it', () => {
    const { row, view } = draw();
    down(row);
    view.rerender(<Row pointers="finger" subject={null} />);
    down(row);
    wait();
    expect(held).toEqual([]);
  });

  test('what is held is told to the latest that asked', () => {
    const { row, view } = draw();
    down(row);
    view.rerender(<Row pointers="finger" said="!" />);
    wait();
    expect(held).toEqual(['row! 30,200']);
  });
});

describe('what ends a press in flight', () => {
  const ends = (name: string, end: (row: HTMLElement) => void): void => {
    test(name, () => {
      const { row } = draw();
      down(row);
      act(() => {
        end(row);
      });
      wait();
      expect(held).toEqual([]);
    });
  };

  ends('a drift past 10px, which is a scroll', (row) => {
    fireEvent.pointerMove(row, { clientX: 30, clientY: 211 });
  });
  ends('the pointer lifted or taken', () => {
    press.letGo();
  });
  ends('the window losing the focus', () => {
    fireEvent(window, new Event('blur'));
  });
  ends('the page hidden', () => {
    visibility('hidden');
  });

  test('not a drift of 10px, nor the page coming into sight', () => {
    const { row } = draw();
    down(row);
    fireEvent.pointerMove(row, { clientX: 30, clientY: 210 });
    visibility('visible');
    wait();
    expect(held).toHaveLength(1);
  });

  test('a second press begins the half second again', () => {
    const { row } = draw();
    down(row);
    wait(LONG_PRESS_MS - 100);
    down(row);
    wait(100);
    expect(held).toEqual([]);
    wait(LONG_PRESS_MS - 100);
    expect(held).toHaveLength(1);
  });

  test('its owner leaving the page', () => {
    const { row, view } = draw();
    down(row);
    view.unmount();
    wait();
    expect(held).toEqual([]);
  });

  test('a hold whose click never came claims no later one: the next press lets it go', () => {
    const { row } = draw();
    down(row);
    wait();
    down(row, 'mouse');
    expect(press.consumeClick()).toBe(false);
  });
});

describe('the browser telling the long press itself', () => {
  test('after a finger’s press it is taken as held: no wait, and the click spoken for', () => {
    const { row } = draw();
    down(row);
    expect(press.takeOver()).toBe(true);
    wait();
    expect(held).toEqual([]);
    expect(press.consumeClick()).toBe(true);
  });

  test('after a mouse’s, where only a finger holds, it is the browser’s own', () => {
    const { row } = draw();
    down(row, 'mouse');
    expect(press.takeOver()).toBe(false);
    expect(press.consumeClick()).toBe(false);
  });
});
