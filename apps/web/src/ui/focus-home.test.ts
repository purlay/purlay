import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { expectFocusOn } from '../testing/focus';
import { focusHome, focusStays, lateFocus, openerOf, rememberHome } from './focus-home';
import { fieldFocusFor, MAIN_ID, takeFocus } from './main';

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

  for (const state of ['hidden', 'inert'])
    test(`goes on to the next place where the one it was told is ${state}, and so takes no focus (#2602)`, () => {
      document.body.innerHTML = `${page}<button id="told" ${state}></button>`;
      const goHome = focusHome(byId('button'));
      // Ignores the call, which this document does not know of.
      byId('told').focus = (): void => undefined;
      expect(goHome({ first: () => byId('told') })).toBe(true);
      expectFocusOn(byId('button'));
    });

  test('is nowhere, and says so, where nothing had the focus or all of it has gone', () => {
    document.body.innerHTML = page;
    expect(focusHome(document.body)()).toBe(false);
    const goHome = focusHome(byId('button'));
    byId('button').remove();
    expect(goHome()).toBe(false);
  });

  test('leaves the focus with whatever has taken it meanwhile', () => {
    document.body.innerHTML = '<button id="button"></button><input id="next" />';
    const goHome = focusHome(byId('button'));
    byId('next').focus();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('next'));
  });

  test('is the name of the panel the opener has gone from, before what is under the panel; one that takes no focus is passed over', () => {
    const panel = (name: string): string => `
      <button id="under"></button>
      <aside data-item-panel aria-labelledby="name"><h2 id="name"${name}></h2><button id="line"></button></aside>`;
    for (const [name, home] of [
      [' tabindex="-1"', 'name'],
      ['', 'under'],
    ] as const) {
      document.body.innerHTML = panel(name);
      byId('under').focus();
      byId('line').focus();
      const goHome = focusHome(byId('line'));
      byId('line').remove();
      expect(goHome()).toBe(true);
      expectFocusOn(byId(home));
    }
  });

  test('takes it back from a layer’s own box, where the layer’s trap put it as what had it was removed (#2602)', () => {
    // A phone's drawer with a group in it: the group's menu button opened a dialog, and both have since lost the group.
    document.body.innerHTML = `
      <div role="dialog" id="drawer" tabindex="-1">
        <button id="options"></button><button id="group"></button>
      </div>`;
    byId('group').focus();
    const goHome = focusHome(byId('group'));
    byId('group').remove();
    byId('drawer').focus();
    expect(goHome({ first: () => byId('options') })).toBe(true);
    expectFocusOn(byId('options'));
  });

  test('takes it back from that box to the opener, where the opener is still in the layer', () => {
    document.body.innerHTML = `<div role="dialog" id="drawer" tabindex="-1"><button id="button"></button></div>`;
    const goHome = focusHome(byId('button'));
    byId('drawer').focus();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('button'));
  });

  test('leaves the focus on the box of a window opened meanwhile: where it would go is not in it', () => {
    document.body.innerHTML = `
      <button id="button"></button><div role="dialog" id="next" tabindex="-1"><button></button></div>`;
    const goHome = focusHome(byId('button'));
    byId('next').focus();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('next'));
  });

  test('from a dialog that is closing is where that dialog came from; from one still open, what was pressed in it', () => {
    document.body.innerHTML = `
      <button id="button"></button>
      <div role="dialog" data-state="open" id="first"><button id="inside"></button></div>`;
    rememberHome(byId('first'), focusHome(byId('button')));
    expect(focusHome(byId('inside'))()).toBe(true);
    expectFocusOn(byId('inside'));

    byId('first').dataset['state'] = 'closed';
    const goHome = focusHome(byId('inside'));
    byId('first').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('button'));
  });
});

describe('a home that has gone by the time a window closes (#2543)', () => {
  const page = `<main id="${MAIN_ID}" tabindex="-1"></main><button id="control"></button><div id="picker" role="dialog" data-state="open"><input id="field" /><input id="day" /><input id="next-day" /></div>`;

  test('gives way to what had the focus before it: the picker’s button, the row a menu was asked on', () => {
    document.body.innerHTML = page;
    byId('control').focus();
    byId('field').focus();
    const goHome = focusHome(document.activeElement);
    byId('picker').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('control'));
  });

  test('also where it went before the window was drawn, as a menu’s item does', () => {
    document.body.innerHTML = page;
    byId('control').focus();
    byId('field').focus();
    byId('picker').remove();
    const goHome = focusHome(document.activeElement);
    expect(goHome()).toBe(true);
    expectFocusOn(byId('control'));
  });

  test('is still there however far the person walked in the layer over it', () => {
    document.body.innerHTML = page;
    byId('control').focus();
    for (let turn = 0; turn < 20; turn += 1)
      for (const id of ['field', 'day', 'next-day']) byId(id).focus();
    const goHome = focusHome(document.activeElement);
    byId('picker').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('control'));
  });

  test('is what holds the control where that has gone too: the row of a message’s own button', () => {
    document.body.innerHTML = `<main id="" tabindex="-1"><article id="row" tabindex="0"><button id="more"></button></article></main>
      <div role="menu"><div role="menuitem" tabindex="-1" id="forward"></div></div>`;
    byId('row').focus();
    byId('more').focus();
    byId('forward').focus();
    const goHome = focusHome(document.activeElement);
    byId('forward').closest('[role="menu"]')?.remove();
    byId('more').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('row'));
  });

  test('is looked for after what the window was told to do, where that found nothing', () => {
    document.body.innerHTML = page;
    byId('control').focus();
    byId('field').focus();
    const goHome = focusHome(document.activeElement);
    byId('picker').remove();
    expect(goHome({ otherwise: () => undefined })).toBe(true);
    expectFocusOn(byId('control'));
  });

  test('is not looked for where the person had put the focus down, nor on another page', () => {
    document.body.innerHTML = page;
    byId('control').focus();
    byId('control').blur();
    expect(focusHome(document.body)()).toBe(false);
    byId('control').focus();
    byId('field').focus();
    const goHome = focusHome(document.activeElement);
    byId('picker').remove();
    const from = window.location.pathname;
    window.history.pushState({}, '', '/elsewhere');
    // The page's own area there, never its body.
    expect(goHome()).toBe(true);
    expectFocusOn(byId(MAIN_ID));
    window.history.pushState({}, '', from);
  });

  test('is never on the page under a panel that covers it: in the panel, then the panel itself', () => {
    const panel = `<div id="panel" role="dialog" aria-modal="true" tabindex="-1"><button id="in-panel"></button></div>`;
    document.body.innerHTML = `${page}${panel}`;
    byId('control').focus();
    byId('field').focus();
    const goHome = focusHome(document.activeElement);
    byId('picker').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('panel'));
  });

  test('is not held back by the window that is closing, still drawn as it leaves', () => {
    document.body.innerHTML = page;
    byId('control').focus();
    byId('field').focus();
    const goHome = focusHome(document.activeElement);
    byId('field').blur();
    byId('picker').setAttribute('aria-modal', 'true');
    byId('picker').dataset['state'] = 'closed';
    expect(goHome()).toBe(true);
    expectFocusOn(byId('control'));
  });

  test('comes after what the window was told to do instead', () => {
    document.body.innerHTML = `${page}<button id="told"></button>`;
    byId('control').focus();
    byId('field').focus();
    const goHome = focusHome(document.activeElement);
    byId('picker').remove();
    const otherwise = (): void => {
      byId('told').focus();
    };
    expect(goHome({ otherwise })).toBe(true);
    expectFocusOn(byId('told'));
  });
});

describe('focusStays', () => {
  test('where it was when asked, or nowhere since; not once it is on something else, the page’s own part included', () => {
    document.body.innerHTML = `<main id="${MAIN_ID}" tabindex="-1"></main><button id="button"></button><input id="next" />`;
    byId('button').focus();
    const stays = focusStays();
    expect(stays()).toBe(true);
    byId('button').blur();
    expect(stays()).toBe(true);
    byId('next').focus();
    expect(stays()).toBe(false);
    byId(MAIN_ID).focus();
    expect(stays()).toBe(false);
  });
});

describe('lateFocus', () => {
  const page = `<main id="${MAIN_ID}" tabindex="-1"></main><a href="#x" id="link"></a><button id="button"></button>`;

  test('may be taken from where it was, from nowhere, and from the page itself', () => {
    document.body.innerHTML = page;
    byId('link').focus();
    const mayTake = lateFocus();
    expect(mayTake()).toBe(true);
    byId('link').blur();
    expect(mayTake()).toBe(true);
    byId(MAIN_ID).focus();
    expect(mayTake()).toBe(true);
  });

  test('is not taken where a navigation gave the page the focus over its fields, until the next one that does not', () => {
    document.body.innerHTML = page;
    const mayTake = lateFocus();
    takeFocus(byId(MAIN_ID), false);
    expect(mayTake()).toBe(false);
    byId(MAIN_ID).blur();
    expect(mayTake()).toBe(false);
    // A channel just made asks for its field there.
    fieldFocusFor.current = window.location.pathname;
    takeFocus(byId(MAIN_ID), false);
    expect(mayTake()).toBe(true);
    fieldFocusFor.current = null;
    takeFocus(byId(MAIN_ID), false);
    takeFocus(byId(MAIN_ID), true);
    expect(mayTake()).toBe(true);
  });

  test('is not taken from somebody who has gone on', () => {
    document.body.innerHTML = page;
    byId('link').focus();
    const mayTake = lateFocus();
    byId('button').focus();
    expect(mayTake()).toBe(false);
  });
});
