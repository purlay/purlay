/**
 * Tab round the phone's item panel and the toasts beside it (G1.9): past the panel's last stop to a toast's Undo, past the toasts
 * back to the panel's first; Shift+Tab the other way.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { tabRound } from './phone-cycle';

installDom();

// jsdom lays nothing out: every element is given a box, so each counts as shown.
// The prototype is held, not looked up again at the end: the DOM's globals may be gone by then.
let rects: PropertyDescriptor | undefined;
let element: object | undefined;
beforeAll(() => {
  element = Element.prototype;
  rects = Object.getOwnPropertyDescriptor(element, 'getClientRects');
  Object.defineProperty(element, 'getClientRects', {
    configurable: true,
    value: () => [new DOMRect(0, 0, 10, 10)],
  });
});
afterAll(() => {
  if (element !== undefined && rects !== undefined)
    Object.defineProperty(element, 'getClientRects', rects);
});

const world = (): {
  readonly panel: HTMLElement;
  readonly first: HTMLButtonElement;
  readonly last: HTMLButtonElement;
  readonly undo: HTMLButtonElement;
} => {
  document.body.replaceChildren();
  const panel = document.createElement('aside');
  panel.dataset['itemPanel'] = '';
  panel.setAttribute('aria-modal', 'true');
  const first = document.createElement('button');
  const last = document.createElement('button');
  panel.append(first, last);
  const toasts = document.createElement('div');
  toasts.dataset['workToasts'] = '';
  const undo = document.createElement('button');
  toasts.append(undo);
  document.body.append(panel, toasts);
  return { panel, first, last, undo };
};

/** A Tab pressed on `target`; whether the round took it. */
const tab = (panel: HTMLElement, target: HTMLElement, shiftKey = false): boolean => {
  const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
  Object.defineProperty(event, 'target', { value: target });
  tabRound(event, panel);
  return event.defaultPrevented;
};

describe('Tab on a phone while the panel is open', () => {
  test('goes from the panel’s last stop to a toast’s Undo, and from there round to the panel’s first', () => {
    const { panel, first, last, undo } = world();
    expect(tab(panel, last)).toBe(true);
    expectFocusOn(undo);
    expect(tab(panel, undo)).toBe(true);
    expectFocusOn(first);
  });

  test('Shift+Tab goes the other way; within the panel the browser’s own order is kept', () => {
    const { panel, first, last, undo } = world();
    expect(tab(panel, first, true)).toBe(true);
    expectFocusOn(undo);
    expect(tab(panel, undo, true)).toBe(true);
    expectFocusOn(last);
    expect(tab(panel, first)).toBe(false);
  });

  test('with no toast, the round is the panel alone', () => {
    const { panel, first, last, undo } = world();
    undo.remove();
    expect(tab(panel, last)).toBe(true);
    expectFocusOn(first);
  });
});
