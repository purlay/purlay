/** What stands at the window's foot, and where the toasts stand for it: which layers count for whom, and when it is read again. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import {
  aToast,
  barAtFoot,
  composerAtFoot,
  coversFoot,
  keepFocusClearSoon,
  SHEET_BUTTONS,
  sheetAtFoot,
  toastsAtFoot,
  useAboveFoot,
  useToastsPlace,
} from './window-foot';
import { roomOverFoot } from './room-over-foot';

installDom();

const HEIGHT = 844;
const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');

/** Each element is fixed, its top where its `data-top` says. */
beforeEach(() => {
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: HEIGHT,
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement): number {
      return Number(this.dataset['top']);
    },
  });
  // Laid out, each reaches the window's foot, as a phone's do.
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement): number {
      return HEIGHT - Number(this.dataset['top']);
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(document.documentElement, 'clientHeight');
  if (offsetTop !== undefined) Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
  if (offsetHeight !== undefined)
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
});

const Desk = (): React.JSX.Element => <output>{useAboveFoot(['bar'], 'rest')}</output>;
const Phone = (): React.JSX.Element => (
  <output>{useAboveFoot(['bar', 'composer', 'sheet', 'toasts'], 'rest')}</output>
);
const said = (container: HTMLElement): readonly (string | null)[] =>
  [...container.querySelectorAll('output')].map((each) => each.textContent);

const fixed = { position: 'fixed' } as const;
const Page = ({
  bar,
  sheet,
  toasts,
}: {
  readonly bar?: number;
  readonly sheet?: number;
  readonly toasts?: number;
}): React.JSX.Element => (
  <>
    <Desk />
    <Phone />
    {bar === undefined ? null : <div ref={barAtFoot} data-bar="" data-top={bar} style={fixed} />}
    {sheet === undefined ? null : <div ref={sheetAtFoot} data-top={sheet} style={fixed} />}
    {toasts === undefined ? null : <div ref={toastsAtFoot} data-top={toasts} style={fixed} />}
  </>
);

/** Gives an element the place a browser would, from the window's top. */
const place = (element: HTMLElement, top: number, height: number): void => {
  element.dataset['top'] = String(top);
  element.getBoundingClientRect = (): DOMRect => new DOMRect(0, top, 390, height);
  Object.defineProperty(element, 'offsetHeight', { configurable: true, value: height });
};
/** One that scrolls with its sheet. */
const placeIn = (sheet: HTMLElement, element: HTMLElement, top: number, height: number): void => {
  place(element, top, height);
  element.getBoundingClientRect = (): DOMRect => new DOMRect(0, top - sheet.scrollTop, 390, height);
};
const nextFrame = (): Promise<void> =>
  act(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      }),
  );

describe('a sheet that leaves the toasts no room over it', () => {
  const Sheet = ({ toast }: { readonly toast: boolean }): React.JSX.Element => (
    <>
      <Phone />
      <div ref={sheetAtFoot} data-sheet="" style={fixed}>
        <input aria-label="First" />
        <div contentEditable suppressContentEditableWarning aria-label="Text" role="textbox">
          words
        </div>
        <input aria-label="Last" />
        <div {...SHEET_BUTTONS} style={{ marginTop: 16 }}>
          <button type="button">Create</button>
        </div>
      </div>
      {toast && <div {...aToast(1)} style={fixed} />}
    </>
  );
  /** A sheet from `top` to the foot with 100 of scrolling left, its buttons 100 tall, and a toast from 600 to 736. */
  const laidOut = (
    sheetTop: number,
    sheetHeight = HEIGHT - sheetTop,
  ): {
    readonly view: ReturnType<typeof render>;
    readonly sheet: HTMLElement;
    readonly buttons: HTMLElement;
  } => {
    const view = render(<Sheet toast />);
    const part = (selector: string): HTMLElement => {
      const found = view.container.querySelector<HTMLElement>(selector);
      if (found === null) throw new Error(selector);
      return found;
    };
    const sheet = part('[data-sheet]');
    const buttons = part('[data-sheet-buttons]');
    place(sheet, sheetTop, sheetHeight);
    place(buttons, HEIGHT - 100, 100);
    place(part('[data-toast]'), 600, 136);
    placeIn(sheet, view.getByLabelText('First'), 100, 44);
    placeIn(sheet, view.getByLabelText('Text'), 160, 500);
    placeIn(sheet, view.getByLabelText('Last'), 690, 44);
    Object.defineProperty(sheet, 'scrollHeight', { configurable: true, value: sheetHeight + 100 });
    Object.defineProperty(sheet, 'clientHeight', { configurable: true, value: sheetHeight });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    return { view, sheet, buttons };
  };

  test('has them over its buttons, and one that leaves room has them over itself', () => {
    const { view } = laidOut(10);
    expect(said(view.container)).toEqual(['calc(var(--space-2) + 100px)']);
    view.unmount();
    const low = laidOut(400);
    expect(said(low.view.container)).toEqual(['calc(var(--space-2) + 444px)']);
  });

  test('follows its buttons as it is scrolled: under the foot they are nothing', () => {
    const { view, sheet, buttons } = laidOut(10);
    place(buttons, HEIGHT + 50, 100);
    act(() => {
      sheet.dispatchEvent(new Event('scroll'));
    });
    expect(said(view.container)).toEqual(['rest']);
  });

  test('slides so that the field with the focus is not under a toast, making the room its end lacks', async () => {
    const { view, sheet, buttons } = laidOut(10);
    view.getByLabelText('First').focus();
    await nextFrame();
    expect(sheet.scrollTop).toBe(0);
    view.getByLabelText('Last').focus();
    await nextFrame();
    // From 734, its foot, to 8 over the toast's top at 600; 100 of it was there.
    expect(sheet.scrollTop).toBe(142);
    expect(buttons.style.marginTop).toBe('58px');
    view.rerender(<Sheet toast={false} />);
    keepFocusClearSoon();
    await nextFrame();
    expect(buttons.style.marginTop).toBe('');
  });

  test('does not answer the person’s own scrolling: once for a focus and once for a toast, and never as the toasts follow', async () => {
    const { view, sheet, buttons } = laidOut(10);
    view.getByLabelText('Last').focus();
    for (let frame = 0; frame < 8; frame += 1) await nextFrame();
    expect(sheet.scrollTop).toBe(142);
    // Scrolled up by hand: the field is under the toast again, the buttons under the foot, and the toasts are told.
    sheet.scrollTop = 40;
    place(buttons, HEIGHT + 50, 100);
    act(() => {
      sheet.dispatchEvent(new Event('scroll'));
    });
    keepFocusClearSoon();
    for (let frame = 0; frame < 8; frame += 1) await nextFrame();
    expect(sheet.scrollTop).toBe(40);
    // A toast that comes, or grows, is another matter; one that goes and leaves another is not.
    const toast = view.container.querySelector<HTMLElement>('[data-toast]');
    if (toast === null) throw new Error('no toast');
    const second = document.createElement('div');
    second.dataset['toast'] = '';
    second.style.position = 'fixed';
    place(second, 580, 20);
    view.container.append(second);
    keepFocusClearSoon();
    await nextFrame();
    expect(sheet.scrollTop).toBe(162);
    for (let frame = 0; frame < 8; frame += 1) await nextFrame();
    sheet.scrollTop = 40;
    second.remove();
    keepFocusClearSoon();
    await nextFrame();
    expect(sheet.scrollTop).toBe(40);
    place(toast, 590, 146);
    keepFocusClearSoon();
    await nextFrame();
    expect(sheet.scrollTop).toBe(152);
  });

  test('slides for a field behind its buttons too, and not for one under toasts that stand over the whole sheet', async () => {
    const { view, sheet } = laidOut(10);
    placeIn(sheet, view.getByLabelText('Last'), 800, 44);
    view.getByLabelText('Last').focus();
    await nextFrame();
    expect(sheet.scrollTop).toBe(252);
    view.unmount();
    const low = laidOut(740);
    placeIn(low.sheet, low.view.getByLabelText('Last'), 790, 44);
    low.view.getByLabelText('Last').focus();
    await nextFrame();
    expect(low.sheet.scrollTop).toBe(0);
  });

  test('keeps the start of a field too tall for the room, and the caret’s line of a text', async () => {
    const { view, sheet } = laidOut(10);
    const text = view.getByLabelText('Text');
    text.focus();
    await nextFrame();
    expect(sheet.scrollTop).toBe(68);
    sheet.scrollTop = 0;
    const caret = document.createRange();
    caret.selectNodeContents(text);
    caret.getBoundingClientRect = (): DOMRect => new DOMRect(20, 610 - sheet.scrollTop, 1, 20);
    const selection = document.getSelection();
    if (selection === null) throw new Error('no selection');
    const real = document.getSelection.bind(document);
    document.getSelection = (): Selection =>
      Object.create(selection, {
        rangeCount: { value: 1 },
        getRangeAt: { value: () => caret },
      }) as Selection;
    view.getByLabelText('First').focus();
    text.focus();
    await nextFrame();
    document.getSelection = real;
    expect(sheet.scrollTop).toBe(38);
  });

  test('is left where it is at a desk, where it does not stand along the foot', async () => {
    const { view, sheet } = laidOut(10, 700);
    view.getByLabelText('Last').focus();
    await nextFrame();
    expect(sheet.scrollTop).toBe(0);
  });
});

describe('a dialog’s pinned foot', () => {
  const at = (position: 'sticky' | 'static'): HTMLElement => {
    const { container } = render(
      <div role="dialog">
        <button type="button">Use</button>
        <div ref={roomOverFoot} data-top="764" style={{ position }} />
      </div>,
    );
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) throw new Error('no dialog');
    return dialog;
  };

  test('is kept clear as the keyboard scrolls to what it reaches; one that scrolls along takes no room', () => {
    // 80 high, and 8 between.
    expect(at('sticky').style.scrollPaddingBottom).toBe('88px');
    expect(at('static').style.scrollPaddingBottom).toBe('');
  });

  test('a focus moved under it without scrolling is scrolled clear; one in sight is left where it is', () => {
    const button = at('sticky').querySelector('button');
    if (button === null) throw new Error('no button');
    let bottom = 40;
    let scrolled = 0;
    button.getBoundingClientRect = (): DOMRect => new DOMRect(0, bottom - 32, 60, 32);
    button.scrollIntoView = (): void => {
      scrolled += 1;
    };
    const foot = button.nextElementSibling;
    if (foot === null) throw new Error('no foot');
    foot.getBoundingClientRect = (): DOMRect => new DOMRect(0, 144, 360, 81);
    act(() => {
      button.focus({ preventScroll: true });
    });
    expect(scrolled).toBe(0);
    button.blur();
    bottom = 191;
    act(() => {
      button.focus({ preventScroll: true });
    });
    expect(scrolled).toBe(1);

    // A press, held or let go, is the pointer's, until a key is.
    const again = (): void => {
      button.blur();
      act(() => {
        button.focus({ preventScroll: true });
      });
    };
    fireEvent.pointerDown(button);
    again();
    expect(scrolled).toBe(1);
    fireEvent.pointerUp(button);
    document.documentElement.setAttribute('data-pointer', '');
    again();
    expect(scrolled).toBe(1);
    document.documentElement.removeAttribute('data-pointer');
    again();
    expect(scrolled).toBe(2);
    // The window made smaller: what has the focus is under the foot again, and is scrolled clear.
    fireEvent(window, new Event('resize'));
    expect(scrolled).toBe(3);
  });
});

describe('what stands at the window’s foot', () => {
  test('lifts what stands above it to 8 over the highest layer it asks about, and lets it down as that goes', () => {
    const view = render(<Page />);
    expect(said(view.container)).toEqual(['rest', 'rest']);
    view.rerender(<Page bar={744} />);
    expect(said(view.container)).toEqual([
      'calc(var(--space-2) + 100px)',
      'calc(var(--space-2) + 100px)',
    ]);
    // A sheet and the shell's toasts are a phone's concern alone.
    view.rerender(<Page bar={744} sheet={544} toasts={444} />);
    expect(said(view.container)).toEqual([
      'calc(var(--space-2) + 100px)',
      'calc(var(--space-2) + 400px)',
    ]);
    view.rerender(<Page sheet={544} />);
    expect(said(view.container)).toEqual(['rest', 'calc(var(--space-2) + 300px)']);
    view.rerender(<Page />);
    expect(said(view.container)).toEqual(['rest', 'rest']);
  });

  test('Chat’s composer lifts a phone’s toasts alone, and nothing under a dialog does', () => {
    const Channel = ({ dialog }: { readonly dialog: boolean }): React.JSX.Element => (
      <>
        <Desk />
        <Phone />
        <div ref={composerAtFoot} data-top={744} style={fixed} />
        {dialog && <div ref={coversFoot} data-top={0} style={fixed} />}
      </>
    );
    const view = render(<Channel dialog={false} />);
    expect(said(view.container)).toEqual(['rest', 'calc(var(--space-2) + 100px)']);
    view.rerender(<Channel dialog />);
    expect(said(view.container)).toEqual(['rest', 'rest']);
  });

  test('a sheet in the middle of a wider window lifts nothing, and the bar behind it counts no more', () => {
    const view = render(<Page bar={744} sheet={300} />);
    const sheet = view.container.querySelector<HTMLElement>('[data-top="300"]');
    if (sheet === null) throw new Error('no sheet');
    place(sheet, 300, 244);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(said(view.container)[1]).toBe('rest');
  });

  test('is read again as the first toast comes: what was pushed down since does not hold it up', () => {
    const view = render(<Page bar={644} />);
    const bar = view.container.querySelector<HTMLElement>('[data-bar]');
    if (bar === null) throw new Error('no bar');
    bar.dataset['top'] = '744';
    view.rerender(<Page bar={744} toasts={700} />);
    expect(said(view.container)[0]).toBe('calc(var(--space-2) + 100px)');
  });

  test.each([
    { width: 844, height: 844, top: 744, fits: 3 },
    { width: 360, height: 400, top: 214, fits: 2 },
    { width: 360, height: 400, top: 60, fits: 1 },
    { width: 900, height: 400, top: 214, fits: Infinity },
  ])(
    '$width by $height with its foot at $top has room for $fits',
    ({ width, height, top, fits }) => {
      const Stack = (): React.JSX.Element => (
        <output>{useToastsPlace(['composer'], 'rest').fits}</output>
      );
      const root = document.documentElement;
      Object.defineProperty(root, 'clientHeight', { configurable: true, value: height });
      Object.defineProperty(root, 'clientWidth', { configurable: true, value: width });
      const view = render(
        <>
          <Stack />
          <div ref={composerAtFoot} data-top={top} style={fixed} />
        </>,
      );
      Reflect.deleteProperty(root, 'clientWidth');
      expect(said(view.container)).toEqual([String(fits)]);
    },
  );

  test('is read again as the window changes, and is nothing below the window or where nothing is laid out', () => {
    const view = render(<Page bar={744} />);
    const bar = view.container.querySelector<HTMLElement>('[data-bar]');
    if (bar === null) throw new Error('no bar');
    const read = (change: () => void): string | null | undefined => {
      change();
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      return said(view.container)[0];
    };
    expect(
      read(() => {
        bar.dataset['top'] = '644';
      }),
    ).toBe('calc(var(--space-2) + 200px)');
    expect(
      read(() => {
        bar.dataset['top'] = '900';
      }),
    ).toBe('rest');
    expect(
      read(() => {
        bar.dataset['top'] = '644';
        bar.style.position = 'static';
      }),
    ).toBe('rest');
  });
});
