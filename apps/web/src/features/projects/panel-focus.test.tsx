/** Where the focus goes once the item panel has closed, on a page that draws later than its frames pass. */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { installDom } from '../../testing/dom';
import { focusAfterClosing } from './panel-focus';

installDom();

const realFrame = globalThis.requestAnimationFrame;
beforeEach(() => {
  // Every frame passes at once, before React has drawn anything it was asked: a busy page's late draw.
  globalThis.requestAnimationFrame = (callback): number => {
    callback(0);
    return 0;
  };
});
afterEach(() => {
  globalThis.requestAnimationFrame = realFrame;
});

type FocusItem = React.RefObject<((itemId: string) => void) | null>;

/** Rows as the List's: one asked for takes the focus once it is drawn, and one that is not here takes nothing. */
const Rows = ({ focusItem }: { readonly focusItem: FocusItem }): React.JSX.Element => {
  const [asked, setAsked] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    focusItem.current = (itemId): void => {
      if (itemId !== 'gone') setAsked(itemId);
    };
  }, [focusItem]);
  useLayoutEffect(() => {
    if (asked !== null) list.current?.querySelector<HTMLElement>(`#${asked}`)?.focus();
  }, [asked]);
  return (
    <div ref={list}>
      <div id="stage" tabIndex={-1} />
      <div id="next" tabIndex={-1} />
    </div>
  );
};

test('the first candidate on screen keeps the focus, however late the page draws: the one after it is not asked too', async () => {
  const focusItem: FocusItem = { current: null };
  render(<Rows focusItem={focusItem} />);
  await focusAfterClosing(focusItem, ['next', 'stage']);
  expect(document.activeElement?.id).toBe('next');
});

test('a panel closed again before the page drew a frame is the one that says where the focus goes', async () => {
  const waiting: FrameRequestCallback[] = [];
  globalThis.requestAnimationFrame = (callback): number => waiting.push(callback);
  const focusItem: FocusItem = { current: null };
  render(<Rows focusItem={focusItem} />);
  const first = focusAfterClosing(focusItem, ['stage']);
  const second = focusAfterClosing(focusItem, ['next', 'stage']);
  const both = Promise.all([first, second]);
  // The frames come at last, each to both closes in the order they asked: more of them than the two closes can wait for.
  for (let frames = 0; frames < 20; frames += 1) {
    for (const callback of waiting.splice(0)) callback(0);
    await Promise.resolve();
  }
  await both;
  expect(document.activeElement?.id).toBe('next');
});

test('a candidate that is not on screen is passed over for the one after it', async () => {
  const focusItem: FocusItem = { current: null };
  render(<Rows focusItem={focusItem} />);
  await focusAfterClosing(focusItem, ['gone', 'stage']);
  expect(document.activeElement?.id).toBe('stage');
});
