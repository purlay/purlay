/** What stands at the window's foot, and where the toasts stand for it: which layers count for whom, and when it is read again. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { barAtFoot, sheetAtFoot, toastsAtFoot, useAboveFoot } from './window-foot';

installDom();

const HEIGHT = 844;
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
});

afterEach(() => {
  Reflect.deleteProperty(document.documentElement, 'clientHeight');
  if (offsetTop !== undefined) Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
});

const Desk = (): React.JSX.Element => <output>{useAboveFoot(['bar'], 'rest')}</output>;
const Phone = (): React.JSX.Element => (
  <output>{useAboveFoot(['bar', 'sheet', 'toasts'], 'rest')}</output>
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
