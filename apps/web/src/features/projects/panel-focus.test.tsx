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

test('with no panel closing, the focus stays in the one that is open (#2729)', async () => {
  const focusItem: FocusItem = { current: null };
  const { container } = render(
    <>
      <Rows focusItem={focusItem} />
      <aside data-item-panel="">
        <button type="button" id="in-panel" />
      </aside>
    </>,
  );
  container.querySelector<HTMLElement>('#in-panel')?.focus();
  await focusAfterClosing(focusItem, ['next'], null);
  expect(document.activeElement?.id).toBe('in-panel');
});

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

/** Closes a panel whose item has no row on a page slow to draw, running `meanwhile` between two of its frames (#2131). */
const closeSlowly = async (
  meanwhile: () => void,
  focusItem: (id: string) => void = () => undefined,
): Promise<void> => {
  const waiting: FrameRequestCallback[] = [];
  globalThis.requestAnimationFrame = (callback): number => waiting.push(callback);
  const draw = async (): Promise<void> => {
    for (const callback of waiting.splice(0)) callback(0);
    await Promise.resolve();
  };
  render(
    <div data-screen="project">
      <div role="row" tabIndex={0} id="tab-stop" />
      <button id="elsewhere" type="button" />
    </div>,
  );
  const closed = focusAfterClosing({ current: focusItem }, ['gone', 'parent']);
  await draw();
  await draw();
  meanwhile();
  for (let frames = 0; frames < 6; frames += 1) await draw();
  await closed;
};

test('with no row to take it, the focus ends on the view’s tab stop', async () => {
  await closeSlowly(() => undefined);
  expect(document.activeElement?.id).toBe('tab-stop');
});

/** The candidates asked for: none is on screen. */
const askedAfter = async (meanwhile: () => void): Promise<readonly string[]> => {
  const asked: string[] = [];
  await closeSlowly(meanwhile, (id) => asked.push(id));
  return asked;
};

const press = (event: Event): void => {
  document.getElementById('elsewhere')?.dispatchEvent(event);
};

test('asks for no more rows once the address has changed, and leaves the focus off the body', async () => {
  const from = window.location.href;
  const asked = await askedAfter(() => {
    window.history.pushState({}, '', '?view=board');
  });
  expect(asked).toEqual(['gone']);
  expect(document.activeElement?.id).toBe('tab-stop');
  window.history.pushState({}, '', from);
});

for (const [what, event] of [
  ['a key that acts', (): Event => new KeyboardEvent('keydown', { bubbles: true, key: 'j' })],
  ['the pointer', (): Event => new Event('pointerdown', { bubbles: true })],
] as const)
  test(`asks for no more rows once the person has gone on by ${what}, and leaves the focus off the body`, async () => {
    const asked = await askedAfter(() => {
      press(event());
    });
    expect(asked).toEqual(['gone']);
    expect(document.activeElement?.id).toBe('tab-stop');
  });

for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])
  test(`a ${key} alone is not going on: the next row is still asked for`, async () => {
    const asked = await askedAfter(() => {
      press(new KeyboardEvent('keydown', { bubbles: true, key }));
    });
    expect(asked).toEqual(['gone', 'parent']);
  });
