/**
 * The one tip of a list of cut-off titles (`clipped-title-tip.tsx`): said for a row whose words are cut by an ellipsis, from the
 * keyboard's focus at once and from the pointer after a moment, never for a title that fits, and gone with Escape.
 */
import { installDom } from '../testing/dom';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { useClippedTitleTip } from './clipped-title-tip';

installDom();

const List = (): React.JSX.Element => {
  const { rowEvents, tip } = useClippedTitleTip();
  return (
    <div>
      <button type="button" data-row="long" {...rowEvents('A long title')}>
        <span data-words="long" style={{ textOverflow: 'ellipsis' }}>
          A long ti
        </span>
      </button>
      <button type="button" data-row="short" {...rowEvents('Short')}>
        <span data-words="short" style={{ textOverflow: 'ellipsis' }}>
          Short
        </span>
      </button>
      {tip}
    </div>
  );
};

const cut = (
  view: ReturnType<typeof render>,
  which: string,
  scroll: number,
  client: number,
): void => {
  const words = view.container.querySelector(`[data-words="${which}"]`);
  if (words === null) throw new Error('the words are drawn');
  Object.defineProperty(words, 'scrollWidth', { configurable: true, value: scroll });
  Object.defineProperty(words, 'clientWidth', { configurable: true, value: client });
};
const row = (view: ReturnType<typeof render>, which: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(`[data-row="${which}"]`);
  if (found === null) throw new Error('the row is drawn');
  return found;
};

describe('the clipped title tip', () => {
  test('keyboard focus on a clipped row says the whole title at once; Escape takes it away', () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    act(() => {
      row(view, 'long').focus();
    });
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toBe('A long title');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    view.unmount();
  });

  // A Tab to a row below the fold scrolls it into view, and that scroll is heard a frame after the focus.
  test('the scroll that brings the keyboard’s row into view does not lose its tip', async () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    act(() => {
      row(view, 'long').focus();
    });
    fireEvent.scroll(document.body);
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toBe('A long title');
    view.unmount();
  });

  test('a row whose title fits says nothing', async () => {
    const view = render(<List />);
    cut(view, 'short', 60, 60);
    act(() => {
      row(view, 'short').focus();
    });
    fireEvent.pointerEnter(row(view, 'short'));
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    view.unmount();
  });

  test('the pointer on a clipped row says it after a moment, and leaving takes it away', async () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    fireEvent.pointerEnter(row(view, 'long'), { pointerType: 'mouse' });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 550));
    });
    expect(document.body.querySelector('[role="tooltip"]')?.textContent).toBe('A long title');
    fireEvent.pointerLeave(row(view, 'long'));
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    view.unmount();
  });

  test('a press, a scroll and the row losing focus each take the tip away', () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    const tip = (): Element | null => document.body.querySelector('[role="tooltip"]');
    const open = (): void => {
      act(() => {
        row(view, 'long').blur();
        row(view, 'long').focus();
      });
      expect(tip()).not.toBeNull();
    };
    open();
    fireEvent.pointerDown(document);
    expect(tip()).toBeNull();
    open();
    fireEvent.scroll(document.body);
    expect(tip()).toBeNull();
    open();
    act(() => {
      row(view, 'long').blur();
    });
    expect(tip()).toBeNull();
    view.unmount();
  });

  test('unmounting clears a tip on its way and takes the listeners of an open one off the document', async () => {
    const cleared: unknown[] = [];
    const clear = window.clearTimeout.bind(window);
    window.clearTimeout = ((id?: number) => {
      cleared.push(id);
      clear(id);
    }) as typeof window.clearTimeout;
    const removed: string[] = [];
    const remove = document.removeEventListener.bind(document);
    document.removeEventListener = ((
      type: string,
      ...rest: [EventListenerOrEventListenerObject, never]
    ) => {
      removed.push(type);
      remove(type, ...rest);
    }) as typeof document.removeEventListener;
    try {
      const waiting = render(<List />);
      cut(waiting, 'long', 120, 60);
      fireEvent.pointerEnter(row(waiting, 'long'), { pointerType: 'mouse' });
      const before = cleared.length;
      waiting.unmount();
      expect(cleared.length).toBeGreaterThan(before);
      await new Promise((resolve) => setTimeout(resolve, 550));
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();

      const open = render(<List />);
      cut(open, 'long', 120, 60);
      act(() => {
        row(open, 'long').focus();
      });
      removed.length = 0;
      open.unmount();
      expect(removed).toContain('keydown');
      expect(removed).toContain('pointerdown');
      expect(removed).toContain('scroll');
    } finally {
      window.clearTimeout = clear;
      document.removeEventListener = remove;
    }
  });

  test('Escape closes the tip alone while it is open, and goes on to the layer under it when it is not', () => {
    const view = render(<List />);
    cut(view, 'long', 120, 60);
    const heard: string[] = [];
    const listen = (event: KeyboardEvent): void => {
      heard.push(event.key);
    };
    document.addEventListener('keydown', listen);
    act(() => {
      row(view, 'long').focus();
    });
    fireEvent.keyDown(row(view, 'long'), { key: 'Escape' });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    expect(heard).toEqual([]);
    fireEvent.keyDown(row(view, 'long'), { key: 'Escape' });
    expect(heard).toEqual(['Escape']);
    document.removeEventListener('keydown', listen);
    view.unmount();
  });

  describe('where the tip is put', () => {
    const place = (rect: { left: number; top: number; bottom: number }): HTMLElement => {
      const view = render(<List />);
      cut(view, 'long', 120, 60);
      const long = row(view, 'long');
      long.getBoundingClientRect = (): DOMRect => ({
        ...rect,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      act(() => {
        long.focus();
      });
      const tip = document.body.querySelector<HTMLElement>('[role="tooltip"]');
      if (tip === null) throw new Error('the tip is drawn');
      return tip;
    };
    const sized = (run: () => void): void => {
      const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
      const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
        configurable: true,
        get: () => 200,
      });
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
        configurable: true,
        get: () => 30,
      });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
      try {
        run();
      } finally {
        if (width) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', width);
        if (height) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height);
      }
    };

    test('under its row, at the row’s left edge', () => {
      sized(() => {
        const tip = place({ left: 300, top: 100, bottom: 140 });
        expect(tip.style.left).toBe('300px');
        expect(tip.style.top).toBe('148px');
      });
    });

    test('kept inside the window’s right edge, and its left', () => {
      sized(() => {
        expect(place({ left: 900, top: 100, bottom: 140 }).style.left).toBe('792px');
      });
      sized(() => {
        expect(place({ left: -40, top: 100, bottom: 140 }).style.left).toBe('8px');
      });
    });

    test('above its row when there is no room below', () => {
      sized(() => {
        expect(place({ left: 300, top: 740, bottom: 780 }).style.top).toBe('702px');
      });
    });
  });
});
