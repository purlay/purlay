/**
 * The sidebar list's one Tab stop (left menu v1 §3), on a list of its own: Tab enters on the last focused item, else the
 * current place, else the first, and leaves on the next Tab; ↑ ↓ Home End walk the reachable items; → unfolds a folded
 * section and ← folds an open one, and nothing else moves on those keys.
 */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { useRoving } from './roving';

installDom();

/** A list as the sidebar draws one: a fold head over its rows, a current place, and a link after the list. */
const List = ({ current = false }: { readonly current?: boolean }): React.JSX.Element => {
  const roving = useRoving();
  const [open, setOpen] = useState(true);
  const [clicks, setClicks] = useState(0);
  return (
    <>
      <button type="button">Before</button>
      <div ref={roving.ref} onKeyDown={roving.onKeyDown} onFocus={roving.onFocus}>
        <button
          type="button"
          data-rove="head"
          data-fold=""
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          Channels
        </button>
        <div hidden={!open}>
          <a href="#general" data-rove="general">
            General
          </a>
          <a href="#design" data-rove="design" {...(current ? { 'data-rove-current': '' } : {})}>
            Design
          </a>
        </div>
        <button
          type="button"
          data-rove="plain"
          onClick={() => {
            setClicks(clicks + 1);
          }}
        >
          Plain {clicks}
        </button>
        <span>Not an item</span>
      </div>
      <button type="button">After</button>
    </>
  );
};

describe('a roving list', () => {
  test('is one Tab stop: Tab enters on the first item, and the next Tab leaves the list', async () => {
    const view = render(<List />);
    await person().click(view.getByRole('button', { name: 'Before' }));
    await person().tab();
    expectFocusOn(view.getByRole('button', { name: 'Channels' }));
    await person().tab();
    expectFocusOn(view.getByRole('button', { name: 'After' }));
  });

  test('Tab enters on the current place when nothing in it was focused yet', async () => {
    const view = render(<List current />);
    await person().click(view.getByRole('button', { name: 'Before' }));
    await person().tab();
    expectFocusOn(view.getByRole('link', { name: 'Design' }));
  });

  test('↑ ↓ walk in reading order and stop at the ends; Home and End jump; Tab comes back to the last one', async () => {
    const view = render(<List />);
    await person().click(view.getByRole('button', { name: 'Before' }));
    await person().tab();
    await person().keyboard('{ArrowUp}');
    expectFocusOn(view.getByRole('button', { name: 'Channels' }));
    await person().keyboard('{ArrowDown}{ArrowDown}');
    expectFocusOn(view.getByRole('link', { name: 'Design' }));
    await person().keyboard('{End}{ArrowDown}');
    expectFocusOn(view.getByRole('button', { name: /^Plain/ }));
    await person().keyboard('{Home}');
    expectFocusOn(view.getByRole('button', { name: 'Channels' }));
    await person().keyboard('{ArrowDown}');
    await person().tab();
    await person().tab({ shift: true });
    expectFocusOn(view.getByRole('link', { name: 'General' }));
  });

  test('← folds an open section and → unfolds it; its rows are then not walked', async () => {
    const view = render(<List />);
    const head = view.getByRole('button', { name: 'Channels' });
    await person().click(view.getByRole('button', { name: 'Before' }));
    await person().tab();
    await person().keyboard('{ArrowLeft}');
    expect(head.getAttribute('aria-expanded')).toBe('false');
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('button', { name: /^Plain/ }));
    await person().keyboard('{ArrowUp}{ArrowRight}');
    expect(head.getAttribute('aria-expanded')).toBe('true');
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('link', { name: 'General' }));
  });

  test('→ on an open section, ← on a folded one, and ← → on an item that is not a fold head do nothing', async () => {
    const view = render(<List />);
    const head = view.getByRole('button', { name: 'Channels' });
    await person().click(view.getByRole('button', { name: 'Before' }));
    await person().tab();
    await person().keyboard('{ArrowRight}');
    expect(head.getAttribute('aria-expanded')).toBe('true');
    await person().keyboard('{ArrowLeft}{ArrowLeft}');
    expect(head.getAttribute('aria-expanded')).toBe('false');
    await person().keyboard('{ArrowDown}');
    const plain = view.getByRole('button', { name: 'Plain 0' });
    expectFocusOn(plain);
    await person().keyboard('{ArrowLeft}{ArrowRight}');
    // Not pressed: a plain item is not folded by the arrows.
    expect(plain.textContent).toBe('Plain 0');
    expectFocusOn(plain);
  });

  test('a key with a modifier is not the list’s: focus stays and nothing folds', async () => {
    const view = render(<List />);
    const head = view.getByRole('button', { name: 'Channels' });
    await person().click(view.getByRole('button', { name: 'Before' }));
    await person().tab();
    for (const modifier of ['Alt', 'Meta', 'Control', 'Shift']) {
      await person().keyboard(`{${modifier}>}{ArrowDown}{ArrowLeft}{/${modifier}}`);
      expectFocusOn(head);
      expect(head.getAttribute('aria-expanded')).toBe('true');
    }
  });
});
