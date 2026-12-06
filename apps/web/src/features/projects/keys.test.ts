/**
 * The module's one layer of single keys (design §6.34, G1.3): which key does what, where, and when none does — never while a
 * field, a menu or a dialog has the focus, never with a modifier, never a key chat binds.
 */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { itemKeyFrom, typingAt } from './keys';

installDom();

const press = (
  key: string,
  over: Partial<Parameters<typeof itemKeyFrom>[0]> = {},
): Parameters<typeof itemKeyFrom>[0] => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
  repeat: false,
  ...over,
});

describe('a single key', () => {
  test('I assigns, D opens the date, C makes an item, on a row, a card or the open panel', () => {
    for (const on of ['row', 'card', 'panel'] as const) {
      expect(itemKeyFrom(press('i'), on)).toEqual({ kind: 'assign-me' });
      expect(itemKeyFrom(press('D', { shiftKey: true }), on)).toEqual({ kind: 'due' });
      expect(itemKeyFrom(press('c'), on)).toEqual({ kind: 'new-item' });
    }
    // C anywhere on the screen; I and D need an item.
    expect(itemKeyFrom(press('c'), 'screen')).toEqual({ kind: 'new-item' });
    expect(itemKeyFrom(press('i'), 'screen')).toBeNull();
    expect(itemKeyFrom(press('d'), 'screen')).toBeNull();
  });

  test('the Turkish layout’s I key, which types ı, assigns too', () => {
    expect(itemKeyFrom(press('ı'), 'row')).toEqual({ kind: 'assign-me' });
    expect(itemKeyFrom(press('İ', { shiftKey: true }), 'row')).toEqual({ kind: 'assign-me' });
  });

  test('a number sets the status of a row or a card; J and K walk the items in the panel', () => {
    expect(itemKeyFrom(press('3'), 'row')).toEqual({ kind: 'status', index: 2 });
    expect(itemKeyFrom(press('1'), 'card')).toEqual({ kind: 'status', index: 0 });
    expect(itemKeyFrom(press('0'), 'row')).toBeNull();
    expect(itemKeyFrom(press('j'), 'panel')).toEqual({ kind: 'step', by: 1 });
    expect(itemKeyFrom(press('k'), 'panel')).toEqual({ kind: 'step', by: -1 });
    expect(itemKeyFrom(press('j'), 'row')).toBeNull();
  });

  test('no key with a modifier, during a composition, already handled, or held down', () => {
    expect(itemKeyFrom(press('c', { metaKey: true }), 'row')).toBeNull();
    expect(itemKeyFrom(press('c', { ctrlKey: true }), 'row')).toBeNull();
    expect(itemKeyFrom(press('d', { altKey: true }), 'row')).toBeNull();
    expect(itemKeyFrom(press('i', { isComposing: true }), 'row')).toBeNull();
    expect(itemKeyFrom(press('i', { defaultPrevented: true }), 'row')).toBeNull();
    expect(itemKeyFrom(press('c', { repeat: true }), 'row')).toBeNull();
  });

  test('T is kept for the timer (G3) and binds nothing yet; nor do the keys chat binds on a message', () => {
    for (const key of ['t', 'r', 'ArrowUp', 'ArrowDown'])
      expect(itemKeyFrom(press(key), 'row')).toBeNull();
  });
});

describe('where a key is typing', () => {
  const inBody = <T extends HTMLElement>(element: T): T => {
    document.body.append(element);
    return element;
  };

  test('a field, a text area, an editable text and a select are typed in', () => {
    expect(typingAt(inBody(document.createElement('input')))).toBe(true);
    expect(typingAt(inBody(document.createElement('textarea')))).toBe(true);
    expect(typingAt(inBody(document.createElement('select')))).toBe(true);
    const editable = inBody(document.createElement('div'));
    editable.setAttribute('contenteditable', 'true');
    expect(typingAt(editable)).toBe(true);
    document.body.replaceChildren();
  });

  test('a menu, a list box and a dialog keep their keys; the item panel, a dialog on a phone, does not', () => {
    for (const role of ['menu', 'listbox', 'dialog', 'alertdialog']) {
      const holder = inBody(document.createElement('div'));
      holder.setAttribute('role', role);
      const button = document.createElement('button');
      holder.append(button);
      expect(typingAt(button)).toBe(true);
    }
    const panel = inBody(document.createElement('aside'));
    panel.setAttribute('role', 'dialog');
    panel.dataset['itemPanel'] = '';
    const close = document.createElement('button');
    panel.append(close);
    expect(typingAt(close)).toBe(false);
    expect(typingAt(inBody(document.createElement('button')))).toBe(false);
    document.body.replaceChildren();
  });
});
