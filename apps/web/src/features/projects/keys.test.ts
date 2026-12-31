/**
 * The module's one layer of single keys (design §6.34, G1.3): which key does what, where, and when none does — never while a
 * field, a menu or a dialog has the focus, never with a modifier, never a key chat binds.
 */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../../testing/dom';
import { singleKeyAllowed } from '../shortcuts/single-keys';
import {
  ideaKeyFrom as ideaKeyGated,
  itemKeyFrom as itemKeyGated,
  typingAt,
  type IdeaKey,
  type IdeaKeyPlace,
  type ItemKey,
  type KeyPlace,
  type KeyPress,
} from './keys';

installDom();

/** With single keys on, as everybody has them until they turn them off (D-453). */
const allOn = (): boolean => true;
/** With single keys turned off. */
const allOff = (key: string): boolean => singleKeyAllowed(key, false);
const itemKeyFrom = (press: KeyPress, place: KeyPlace): ItemKey | null =>
  itemKeyGated(press, place, allOn);
const ideaKeyFrom = (press: KeyPress, place: IdeaKeyPlace): IdeaKey | null =>
  ideaKeyGated(press, place, allOn);

const press = (key: string, over: Partial<KeyPress> = {}): KeyPress => ({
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

  test('M picks up a card, and asks nothing of a row, the panel or the screen', () => {
    expect(itemKeyFrom(press('m'), 'card')).toEqual({ kind: 'carry' });
    expect(itemKeyFrom(press('M', { shiftKey: true }), 'card')).toEqual({ kind: 'carry' });
    for (const on of ['row', 'panel', 'screen'] as const)
      expect(itemKeyFrom(press('m'), on)).toBeNull();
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

  test('W, P, A, L and G open a field of the item (D-531)', () => {
    for (const on of ['row', 'card', 'panel'] as const)
      for (const [key, field] of [
        ['w', 'status'],
        ['p', 'priority'],
        ['a', 'assignee'],
        ['l', 'labels'],
        ['g', 'estimate'],
      ] as const) {
        expect(itemKeyFrom(press(key), on)).toEqual({ kind: 'field', field });
        expect(itemKeyFrom(press(key.toUpperCase(), { shiftKey: true }), on)).toEqual({
          kind: 'field',
          field,
        });
        expect(itemKeyFrom(press(key), 'screen')).toBeNull();
        expect(itemKeyFrom(press(key, { metaKey: true }), on)).toBeNull();
        expect(itemKeyGated(press(key), on, allOff)).toBeNull();
      }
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

  test('an idea’s panel, a dialog on a phone, leaves Fikirler its keys too (D-452)', () => {
    const panel = inBody(document.createElement('aside'));
    panel.setAttribute('role', 'dialog');
    panel.dataset['ideaPanel'] = '';
    const vote = document.createElement('button');
    panel.append(vote);
    expect(typingAt(vote)).toBe(false);
    document.body.replaceChildren();
  });

  test('the review session, a dialog over the page, takes its card’s keys (D-452: the one exception to the gate)', () => {
    const session = inBody(document.createElement('div'));
    session.setAttribute('role', 'dialog');
    session.dataset['ideaReview'] = '';
    const skip = document.createElement('button');
    session.append(skip);
    expect(typingAt(skip)).toBe(false);
    // A menu or a dialog opened over it still holds its own keys.
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    session.append(menu);
    expect(typingAt(item)).toBe(true);
    document.body.replaceChildren();
  });
});

describe('a single key in Fikirler (D-452)', () => {
  test('C captures an idea wherever the focus is on the screen', () => {
    for (const on of ['row', 'panel', 'screen'] as const)
      expect(ideaKeyFrom(press('C', { shiftKey: true }), on)).toEqual({ kind: 'capture' });
  });

  test('a digit on an idea’s row or in its open panel is a step of its score, nowhere else', () => {
    expect(ideaKeyFrom(press('7'), 'row')).toEqual({ kind: 'score', digit: '7' });
    expect(ideaKeyFrom(press('0'), 'row')).toBeNull();
    expect(ideaKeyFrom(press('5'), 'panel')).toEqual({ kind: 'score', digit: '5' });
    expect(ideaKeyFrom(press('3'), 'screen')).toBeNull();
  });

  test('in the panel J and K step, Y S H decide; on a row they do nothing', () => {
    expect(ideaKeyFrom(press('j'), 'panel')).toEqual({ kind: 'step', by: 1 });
    expect(ideaKeyFrom(press('K', { shiftKey: true }), 'panel')).toEqual({ kind: 'step', by: -1 });
    expect(ideaKeyFrom(press('y'), 'panel')).toEqual({ kind: 'decide', value: 'do' });
    expect(ideaKeyFrom(press('s'), 'panel')).toEqual({ kind: 'decide', value: 'later' });
    expect(ideaKeyFrom(press('h'), 'panel')).toEqual({ kind: 'decide', value: 'no' });
    for (const key of ['j', 'y', 's', 'h']) expect(ideaKeyFrom(press(key), 'row')).toBeNull();
  });

  test('on the review card the digits score, Y S H decide, J skips and K goes back; C captures nothing there', () => {
    expect(ideaKeyFrom(press('8'), 'review')).toEqual({ kind: 'score', digit: '8' });
    expect(ideaKeyFrom(press('j'), 'review')).toEqual({ kind: 'step', by: 1 });
    expect(ideaKeyFrom(press('k'), 'review')).toEqual({ kind: 'step', by: -1 });
    expect(ideaKeyFrom(press('Y', { shiftKey: true }), 'review')).toEqual({
      kind: 'decide',
      value: 'do',
    });
    expect(ideaKeyFrom(press('c'), 'review')).toBeNull();
    expect(ideaKeyFrom(press('3', { metaKey: true }), 'review')).toBeNull();
  });

  test('the same gate: no modifier, composition, handled or held key; nor Projects’ I and D', () => {
    expect(ideaKeyFrom(press('c', { metaKey: true }), 'row')).toBeNull();
    expect(ideaKeyFrom(press('y', { ctrlKey: true }), 'panel')).toBeNull();
    expect(ideaKeyFrom(press('2', { altKey: true }), 'row')).toBeNull();
    expect(ideaKeyFrom(press('s', { isComposing: true }), 'panel')).toBeNull();
    expect(ideaKeyFrom(press('h', { defaultPrevented: true }), 'panel')).toBeNull();
    expect(ideaKeyFrom(press('1', { repeat: true }), 'row')).toBeNull();
    for (const key of ['i', 'd', 't', 'r']) expect(ideaKeyFrom(press(key), 'row')).toBeNull();
  });
});

describe('with single keys turned off (D-453)', () => {
  test('no letter or digit asks for anything in Projects, wherever the focus is', () => {
    for (const place of ['row', 'card', 'panel', 'screen'] as const)
      for (const key of ['c', 'C', 'i', 'ı', 'İ', 'd', '1', '9', 'j', 'k'])
        expect(itemKeyGated(press(key), place, allOff)).toBeNull();
  });

  test('nor in Fikirler: no capture, no score, no step, no decision, the review session’s card included', () => {
    for (const place of ['row', 'panel', 'review', 'screen'] as const)
      for (const key of ['c', '1', '5', '9', 'j', 'k', 'y', 'Y', 's', 'h'])
        expect(ideaKeyGated(press(key), place, allOff)).toBeNull();
  });

  test('the gate is asked about the key as it was pressed', () => {
    const asked: string[] = [];
    const record = (key: string): boolean => {
      asked.push(key);
      return true;
    };
    expect(itemKeyGated(press('İ', { shiftKey: true }), 'row', record)).toEqual({
      kind: 'assign-me',
    });
    expect(ideaKeyGated(press('Y', { shiftKey: true }), 'panel', record)).toEqual({
      kind: 'decide',
      value: 'do',
    });
    expect(asked).toEqual(['İ', 'Y']);
  });
});
