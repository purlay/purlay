import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { expectFocusOn } from '../testing/focus';
import { focusHome, openerOf } from './dialog';

installDom();

const byId = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`no #${id}`);
  return element;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('openerOf', () => {
  test('is what has the focus, and for an item of a menu the menu’s button', () => {
    document.body.innerHTML = `
      <button id="button"></button>
      <div role="menu" aria-labelledby="button"><div role="menuitem" id="item"></div></div>`;
    expect(openerOf(byId('button'))).toBe(byId('button'));
    expect(openerOf(byId('item'))).toBe(byId('button'));
  });

  test('for an item of a submenu is the button of the menu over it: the submenu’s own goes with that menu', () => {
    document.body.innerHTML = `
      <button id="button"></button>
      <div role="menu" aria-labelledby="button"><div role="menuitem" id="sub"></div></div>
      <div role="menu" aria-labelledby="sub"><div role="menuitem" id="item"></div></div>`;
    expect(openerOf(byId('item'))).toBe(byId('button'));
  });

  test('is nothing for the page itself', () => {
    expect(openerOf(document.body)).toBeNull();
    expect(openerOf(null)).toBeNull();
  });
});

describe('focusHome', () => {
  const page = `
    <button id="button"></button>
    <div role="menu" aria-labelledby="button" id="menu"><div role="menuitem" tabindex="-1" id="item"></div></div>`;

  test('is the item itself while its menu is still open, so the arrow keys go on in it', () => {
    document.body.innerHTML = page;
    expect(focusHome(byId('item'))()).toBe(true);
    expectFocusOn(byId('item'));
  });

  test('is the menu’s button once the menu has gone, or is on its way out', () => {
    document.body.innerHTML = page;
    const goHome = focusHome(byId('item'));
    byId('menu').dataset['state'] = 'closed';
    expect(goHome()).toBe(true);
    expectFocusOn(byId('button'));
    byId('button').blur();
    byId('menu').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('button'));
  });

  test('is the menu’s button where the item is there but takes no focus: hidden, or inert', () => {
    document.body.innerHTML = page;
    const goHome = focusHome(byId('item'));
    // A hidden or an inert element ignores the call, which this document does not know of.
    byId('item').focus = (): void => undefined;
    expect(goHome()).toBe(true);
    expectFocusOn(byId('button'));
  });

  test('is nowhere, and says so, where nothing had the focus or all of it has gone', () => {
    document.body.innerHTML = page;
    expect(focusHome(document.body)()).toBe(false);
    const goHome = focusHome(byId('button'));
    byId('button').remove();
    expect(goHome()).toBe(false);
  });
});
