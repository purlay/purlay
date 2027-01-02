/** Where the focus goes once the chosen items are deleted (#2992): never by which of two rules came first. */
import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { MAIN_ID } from '../../../ui/main';
import { placeAfterDelete } from './bulk-delete';
import { deleteAndPlace } from './chosen-changes';

installDom();

afterEach(() => {
  document.body.replaceChildren();
});

const drawn = (html: string): void => {
  document.body.innerHTML = html;
};

const PAGE = `<main id="${MAIN_ID}" tabindex="-1"><h1 tabindex="-1">Kira</h1></main>`;

const element = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`nothing is ${selector}`);
  return found;
};

describe('the focus after the chosen items are deleted', () => {
  test('goes to the item that takes their place', () => {
    drawn(PAGE);
    const asked: string[] = [];
    placeAfterDelete('b', { current: { focusItem: (itemId) => asked.push(itemId) } });
    expect(asked).toEqual(['b']);
    expectFocusOn(document.body);
  });

  test('goes to the page’s heading where no item is left', () => {
    drawn(PAGE);
    placeAfterDelete(undefined, { current: null });
    expectFocusOn(element('h1'));
  });

  test('goes to the panel that covers the page', () => {
    drawn(`${PAGE}<section aria-modal="true" tabindex="-1"></section>`);
    placeAfterDelete(undefined, { current: null });
    expectFocusOn(element('section'));
  });

  test('goes to the page itself where it has no heading to take it', () => {
    drawn(`<main id="${MAIN_ID}" tabindex="-1"></main>`);
    placeAfterDelete(undefined, { current: null });
    expectFocusOn(element('main'));
  });
});

describe('deleting from the bar or a row’s menu', () => {
  const deleting = async (): Promise<readonly string[]> => {
    const asked: string[] = [];
    await deleteAndPlace({
      deleteMany: () => Promise.resolve({ ids: [], unsure: false }),
      ids: ['a'],
      next: 'b',
      view: { current: { focusItem: (itemId) => asked.push(itemId) } },
      letGo: () => undefined,
    });
    return asked;
  };

  test('places the focus that is in the bar, which goes with the last chosen item', async () => {
    drawn(`${PAGE}<div data-selection-bar><button>Delete</button></div>`);
    element('button').focus();
    expect(await deleting()).toEqual(['b']);
  });

  test('leaves a focus the person put elsewhere where it is', async () => {
    drawn(`${PAGE}<button>Elsewhere</button>`);
    element('button').focus();
    expect(await deleting()).toEqual([]);
  });
});
