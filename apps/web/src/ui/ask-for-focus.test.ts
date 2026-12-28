import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { expectFocusOn } from '../testing/focus';
import { askForFocus, focusOnArrival, forgetWaiting, giveToWaiting } from './ask-for-focus';
import { focusHome, isNowhere } from './focus-home';
import { MAIN_ID, takeFocus } from './main';

installDom();

const byId = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`no #${id}`);
  return element;
};

/** The page, and over it a layer with a field in it that has the focus. */
const drawLayer = (role: string, state = 'open'): void => {
  document.body.innerHTML = `
    <button id="opener"></button>
    <main id="${MAIN_ID}" tabindex="-1"><input id="box" /><h2 id="title" tabindex="-1"></h2></main>
    <div role="${role}" data-state="${state}" id="layer"><input id="field" /></div>`;
  byId('field').focus();
};

const closeLayer = (): void => {
  byId('layer').remove();
};

afterEach(() => {
  document.body.replaceChildren();
  forgetWaiting();
  window.history.replaceState(null, '', '/');
});

describe('what comes late', () => {
  for (const role of ['dialog', 'alertdialog', 'menu'])
    test(`takes nothing from an open ${role} over it`, () => {
      drawLayer(role);
      focusOnArrival(byId('box'));
      takeFocus(byId(MAIN_ID), true);
      expectFocusOn(byId('field'));
    });

  test('takes the focus where nothing is open, or what was is on its way out', () => {
    drawLayer('dialog', 'closed');
    focusOnArrival(byId('box'));
    expectFocusOn(byId('box'));
    closeLayer();
    focusOnArrival(byId('title'));
    expectFocusOn(byId('title'));
  });

  test('takes it inside the layer itself, and in one that lies over another', () => {
    drawLayer('dialog');
    byId('field').blur();
    focusOnArrival(byId('field'));
    expectFocusOn(byId('field'));
    byId('layer').insertAdjacentHTML(
      'afterend',
      '<div role="dialog" data-state="open"><input id="upper" /></div>',
    );
    focusOnArrival(byId('upper'));
    expectFocusOn(byId('upper'));
    focusOnArrival(byId('field'));
    expectFocusOn(byId('upper'));
  });

  test('is nothing where there is nothing to focus', () => {
    drawLayer('dialog');
    focusOnArrival(null);
    focusOnArrival(undefined);
    expectFocusOn(byId('field'));
  });
});

describe('as the window closes, what waited', () => {
  test('has the focus where nobody had it before, or the page itself did', () => {
    for (const before of [null, MAIN_ID]) {
      drawLayer('dialog');
      const goHome = focusHome(before === null ? document.body : byId(before));
      focusOnArrival(byId('box'));
      closeLayer();
      expect(goHome()).toBe(true);
      expectFocusOn(byId('box'));
    }
  });

  test('leaves it to what opened the window, and asks no more', () => {
    drawLayer('dialog');
    const goHome = focusHome(byId('opener'));
    focusOnArrival(byId('box'));
    closeLayer();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('opener'));
    byId('opener').blur();
    giveToWaiting();
    expect(isNowhere()).toBe(true);
  });

  test('has it where what opened the window has gone', () => {
    drawLayer('dialog');
    const goHome = focusHome(byId('opener'));
    byId('opener').remove();
    focusOnArrival(byId('box'));
    closeLayer();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('box'));
  });

  test('is asked in turn: the page leaves the focus with the field that came before it', () => {
    drawLayer('dialog');
    const goHome = focusHome(document.body);
    focusOnArrival(byId('box'));
    takeFocus(byId(MAIN_ID), true);
    closeLayer();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('box'));
  });

  test('waits on behind a window that is still open under the one that closed', () => {
    drawLayer('dialog');
    byId('layer').insertAdjacentHTML(
      'afterend',
      '<div role="menu" data-state="open" id="menu"></div>',
    );
    focusOnArrival(byId('box'));
    byId('menu').remove();
    giveToWaiting();
    expectFocusOn(byId('field'));
    closeLayer();
    giveToWaiting();
    expectFocusOn(byId('box'));
  });

  test('waits on where a window gives the focus back to what opened it in a layer still open over the page', () => {
    drawLayer('dialog');
    const goHome = focusHome(byId('field'));
    byId('layer').insertAdjacentHTML(
      'afterend',
      '<div role="dialog" data-state="open" id="upper"></div>',
    );
    byId('field').blur();
    focusOnArrival(byId('box'));
    byId('upper').remove();
    expect(goHome()).toBe(true);
    expectFocusOn(byId('field'));
    closeLayer();
    giveToWaiting();
    expectFocusOn(byId('box'));
  });

  test('has it where what opened the window is in a layer that is closing too', () => {
    drawLayer('dialog');
    const goHome = focusHome(byId('field'));
    byId('field').blur();
    focusOnArrival(byId('box'));
    byId('layer').dataset['state'] = 'closed';
    expect(goHome()).toBe(true);
    expectFocusOn(byId('box'));
  });

  test('has nothing from the next window where it asked behind a menu that gave the focus back', () => {
    drawLayer('menu');
    focusOnArrival(byId('box'));
    closeLayer();
    byId('opener').focus();
    byId('opener').blur();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="dialog" data-state="open" id="next"></div>',
    );
    const goHome = focusHome(document.body);
    byId('next').remove();
    expect(goHome()).toBe(false);
    expect(isNowhere()).toBe(true);
  });

  test('has nothing once it has gone, or the person has gone to another page', () => {
    let asked = 0;
    const ask = (): void => {
      askForFocus(byId('box'), () => {
        asked++;
      });
    };
    drawLayer('dialog');
    ask();
    byId('box').remove();
    closeLayer();
    giveToWaiting();
    drawLayer('dialog');
    ask();
    window.history.replaceState(null, '', '/elsewhere');
    closeLayer();
    giveToWaiting();
    expect(asked).toBe(0);
  });
});
