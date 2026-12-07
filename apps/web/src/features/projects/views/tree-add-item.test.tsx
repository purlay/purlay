/**
 * A stage's add line in the List (`tree-add-item.tsx`): when the reason it says under the line wraps as the window narrows, the
 * List draws the line as tall as that reason, and the same again whenever the reason's height changes.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { clearToasts, leave, must, open, settle, tallViewports } from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

describe('the add line of a stage', () => {
  let reasonHeight = 0;
  const watchers: (() => void)[] = [];
  let putBack: (() => void)[] = [];
  /** Puts a property on an object for one test and returns what puts the original back, as it was defined. */
  const stub = (target: object, key: string, definition: PropertyDescriptor): (() => void) => {
    const real = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, ...definition });
    return (): void => {
      if (real === undefined) Reflect.deleteProperty(target, key);
      else Object.defineProperty(target, key, real);
    };
  };
  beforeEach(() => {
    reasonHeight = 0;
    watchers.length = 0;
    class FakeObserver {
      constructor(callback: () => void) {
        watchers.push(callback);
      }
      observe(): void {
        // Nothing is watched: the test calls the callbacks itself.
      }
      disconnect(): void {
        // Nothing to let go.
      }
      unobserve(): void {
        // Nothing to let go.
      }
    }
    putBack = [
      // Only the box that holds the reason has a height here: the one whose only child is the alert.
      stub(HTMLElement.prototype, 'offsetHeight', {
        get(this: HTMLElement) {
          return this.children.length === 1 &&
            this.firstElementChild?.getAttribute('role') === 'alert'
            ? reasonHeight
            : 0;
        },
      }),
      stub(globalThis, 'ResizeObserver', { value: FakeObserver, writable: true }),
    ];
  });
  afterEach(() => {
    for (const restore of putBack) restore();
  });

  test('the line is drawn as tall as the reason under it, again as the reason wraps, and as it was once the reason goes', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Add item to Plan' }));
    await settle();
    const line = within(world.main()).getByPlaceholderText('Item title, then Enter');
    const row = must(line.closest<HTMLElement>('[role="row"]'));
    const heightOf = (): number => Number.parseFloat(row.style.height);
    const plain = heightOf();
    reasonHeight = 20;
    await person().type(line, '   {Enter}');
    await world.view.findByRole('alert');
    await settle();
    expect(heightOf()).toBe(plain + 20);
    // The reason wraps to a second line as the window narrows: the observer says so.
    reasonHeight = 44;
    act(() => {
      for (const watch of watchers) watch();
    });
    await settle();
    expect(heightOf()).toBe(plain + 44);
    // Typing lets the reason go: the line is its own height again.
    await person().type(line, 'a');
    await settle();
    expect(world.view.queryByRole('alert')).toBeNull();
    expect(heightOf()).toBe(plain);
    await leave(world);
  });
});
