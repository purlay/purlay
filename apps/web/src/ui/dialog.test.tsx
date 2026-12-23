import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { openerOf } from './dialog';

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
