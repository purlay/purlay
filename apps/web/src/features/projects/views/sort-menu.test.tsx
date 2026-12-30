/**
 * The List's Sort chain (D-432), folded under the approved Sort menu's foot (D-457): it opens and shuts from the keyboard and
 * says so, a line per key turns or is removed (the middle one too) with the focus handed on, Add a sort offers only the keys the
 * chain does not hold and stops at three, and the Shift hint is a desk's alone. Overlays render into a portal, so queries run on
 * the whole document.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { ProjectField, TreeSort } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { WorkMenu } from '../parts/work-menu';
import { SortChainSection, SortMenu } from './sort-menu';
import { expectElements } from '../../../testing/expect-elements';

installDom();

/** What was brought into view: the test DOM scrolls nothing, so each call is written down. */
const scrolled: Element[] = [];
let original: PropertyDescriptor | undefined;
beforeEach(() => {
  scrolled.length = 0;
  original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: function (this: Element): void {
      scrolled.push(this);
    },
  });
});
afterEach(() => {
  if (original === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  else Object.defineProperty(Element.prototype, 'scrollIntoView', original);
});

const BUDGET: ProjectField = {
  id: '00000000-0000-4000-8000-0000000000b1',
  name: 'Sözleşme bedeli',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 2 },
};

/** The menu with its chain held as the screen holds it, each change written down. */
const Desk = ({
  start,
  changes,
}: {
  readonly start: TreeSort;
  readonly changes: TreeSort[];
}): React.JSX.Element => {
  const [chain, setChain] = useState(start);
  return (
    <SortMenu
      chain={chain}
      fields={[BUDGET]}
      drag="sort"
      onSort={(next) => {
        changes.push(next);
        setChain(next);
      }}
    />
  );
};

const drawDesk = async (
  start: TreeSort,
  locale: 'en' | 'tr' = 'en',
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly changes: TreeSort[];
}> => {
  const changes: TreeSort[] = [];
  const view = await renderApp(<Desk start={start} changes={changes} />, { locale });
  return { view, changes };
};

/** What a screen reader says after an element's name: the words of the elements its `aria-describedby` names. */
const descriptionOf = (element: HTMLElement): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((each) => each !== '')
    .map((each) => document.getElementById(each)?.textContent ?? '')
    .join(' ');

const openMenu = async (view: Awaited<ReturnType<typeof renderApp>>): Promise<HTMLElement> => {
  view.getByRole('button', { name: /^Sort|^Sırala/ }).focus();
  await person().keyboard('{Enter}');
  return await view.findByRole('menu');
};

/** Sort chain opened from the keyboard: End reaches it, the menu's last item while it is shut, and Enter opens it. */
const openChain = async (menu: HTMLElement, name = 'Sort chain'): Promise<HTMLElement> => {
  await person().keyboard('{End}');
  const fold = within(menu).getByRole('menuitem', { name });
  expectFocusOn(fold);
  await person().keyboard('{Enter}');
  return fold;
};

const removeOf = (menu: HTMLElement, name: RegExp): HTMLElement =>
  within(menu).getByRole('menuitem', { name });

describe('the Sort button (#2185)', () => {
  test('names the chain’s first key and counts the rest, so a long chain does not widen it; its tip says every key', async () => {
    const { view } = await drawDesk([
      { key: 'priority', dir: 'desc' },
      { key: 'due', dir: 'asc' },
      { key: `f:${BUDGET.id}`, dir: 'asc' },
    ]);
    // Its name is the words it shows, as a voice command reads them; the keys "+2" stands for are its tip.
    const button = view.getByRole('button', { name: 'Sort Priority +2' });
    // Shown on the keyboard's focus as on the pointer's, and said as the button's description.
    await person().tab();
    expectFocusOn(button);
    const tip = await view.findByRole('tooltip');
    expect(tip.textContent).toBe('Sort: Priority, Due, Sözleşme bedeli');
    expect(button.getAttribute('aria-describedby')).toBe(tip.id);
    view.unmount();
  });

  test('with one key, or none, it says that key alone', async () => {
    const one = await drawDesk([{ key: `f:${BUDGET.id}`, dir: 'asc' }]);
    expect(one.view.getByRole('button', { name: 'Sort Sözleşme bedeli' })).toBeDefined();
    one.view.unmount();
    const none = await drawDesk([]);
    expect(none.view.getByRole('button', { name: 'Sort Manual order' })).toBeDefined();
    none.view.unmount();
  });
});

describe('the Sort chain under the Sort menu (D-432, D-457)', () => {
  test('shut at first; Enter opens it and says so, the menu stays open, Enter again shuts it, and the focus stays on it', async () => {
    const { view } = await drawDesk([{ key: 'due', dir: 'asc' }]);
    const menu = await openMenu(view);
    expect(within(menu).queryByRole('group', { name: 'Sort chain' })).toBeNull();
    const fold = await openChain(menu);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    const part = within(menu).getByRole('group', { name: 'Sort chain' });
    expect(fold.getAttribute('aria-controls')).toBe(part.id);
    // Opened at a long menu's foot, the chain is brought into the menu's room rather than left under its edge.
    expectElements(scrolled, [part]);
    expect(within(part).getByText('Three sorts at most')).toBeDefined();
    expect(within(part).getByText('Shift+click a column head adds a sort')).toBeDefined();
    expectFocusOn(fold);
    // The arrows go on into the chain, in the order it is drawn: the key, its Remove, then Add a sort.
    await person().keyboard('{ArrowDown}');
    expectFocusOn(within(part).getByRole('menuitem', { name: 'Due' }));
    await person().keyboard('{ArrowDown}');
    expectFocusOn(removeOf(part, /^Remove sort 1, Due$/));
    await person().keyboard('{ArrowDown}');
    expectFocusOn(within(part).getByRole('menuitem', { name: 'Add a sort' }));
    await expectNoAxeViolations(menu);
    await person().keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{Enter}');
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(fold.getAttribute('aria-controls')).toBeNull();
    expect(within(menu).queryByRole('group', { name: 'Sort chain' })).toBeNull();
    expect(menu.isConnected).toBe(true);
    view.unmount();
  });

  test('a line says its place, key and direction; choosing it turns that key where it stands and keeps the menu open', async () => {
    const { view, changes } = await drawDesk([
      { key: 'due', dir: 'asc' },
      { key: 'priority', dir: 'desc' },
    ]);
    const menu = await openMenu(view);
    await openChain(menu);
    const priority = within(menu).getByRole('menuitem', { name: 'Priority' });
    expect(priority.textContent).toContain('2');
    expect(descriptionOf(priority)).toBe('Descending. Choose to turn it');
    await person().click(priority);
    expect(changes.at(-1)).toEqual([
      { key: 'due', dir: 'asc' },
      { key: 'priority', dir: 'asc' },
    ]);
    expect(menu.isConnected).toBe(true);
    expect(descriptionOf(within(menu).getByRole('menuitem', { name: 'Priority' }))).toBe(
      'Ascending. Choose to turn it',
    );
    view.unmount();
  });

  test('the middle key is removed, the one after it moves up, and the focus is on that line’s Remove, the arrows still going', async () => {
    const { view, changes } = await drawDesk([
      { key: 'due', dir: 'asc' },
      { key: 'priority', dir: 'desc' },
      { key: 'title', dir: 'asc' },
    ]);
    const menu = await openMenu(view);
    await openChain(menu);
    // From Sort chain: Due, its Remove, Priority, its Remove.
    await person().keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}');
    expectFocusOn(removeOf(menu, /^Remove sort 2, Priority$/));
    await person().keyboard('{Enter}');
    expect(changes.at(-1)).toEqual([
      { key: 'due', dir: 'asc' },
      { key: 'title', dir: 'asc' },
    ]);
    expectFocusOn(removeOf(menu, /^Remove sort 2, Item$/));
    await person().keyboard('{ArrowUp}');
    expectFocusOn(within(menu).getByRole('menuitem', { name: 'Item' }));
    // The last line removed hands the focus to the Remove before it; the only one, to Sort chain.
    await person().keyboard('{ArrowDown}');
    expectFocusOn(removeOf(menu, /^Remove sort 2, Item$/));
    await person().keyboard('{Enter}');
    expectFocusOn(removeOf(menu, /^Remove sort 1, Due$/));
    await person().keyboard('{Enter}');
    expect(changes.at(-1)).toEqual([]);
    expectFocusOn(within(menu).getByRole('menuitem', { name: 'Sort chain' }));
    view.unmount();
  });

  test('Add a sort offers the keys the chain does not hold, the fields after, and adds one at the end; at three it is gone and the bound stays', async () => {
    const { view, changes } = await drawDesk([{ key: 'due', dir: 'asc' }]);
    let menu = await openMenu(view);
    await openChain(menu);
    await person().click(within(menu).getByRole('menuitem', { name: 'Add a sort' }));
    const keys = await waitFor(() => {
      const sub = view.getAllByRole('menu').at(-1);
      if (sub === undefined || sub === menu) throw new Error('no submenu yet');
      return sub;
    });
    const offered = within(keys)
      .getAllByRole('menuitem')
      .map((each) => each.textContent);
    expect(offered).not.toContain('Due');
    expect(offered.slice(0, 2)).toEqual(['Priority', 'Start']);
    expect(offered.at(-1)).toBe('Sözleşme bedeli');
    await person().click(within(keys).getByRole('menuitem', { name: 'Sözleşme bedeli' }));
    expect(changes.at(-1)).toEqual([
      { key: 'due', dir: 'asc' },
      { key: `f:${BUDGET.id}`, dir: 'asc' },
    ]);
    // Adding closes the menu, as every key chosen does; the chain is still open when it opens again.
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });
    const scrolledBefore = scrolled.length;
    menu = await openMenu(view);
    const fold = within(menu).getByRole('menuitem', { name: 'Sort chain' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    // Drawn open with the menu, the chain leaves the menu where it opens.
    expect(scrolled).toHaveLength(scrolledBefore);
    await person().click(within(menu).getByRole('menuitem', { name: 'Add a sort' }));
    await person().click(await view.findByRole('menuitem', { name: 'Start' }));
    menu = await openMenu(view);
    expect(within(menu).queryByRole('menuitem', { name: 'Add a sort' })).toBeNull();
    expect(within(menu).getByText('Three sorts at most')).toBeDefined();
    expect(within(menu).getAllByRole('menuitem', { name: /^Remove sort/ })).toHaveLength(3);
    view.unmount();
  });

  test('in Turkish', async () => {
    const { view } = await drawDesk(
      [
        { key: 'due', dir: 'asc' },
        { key: 'priority', dir: 'desc' },
      ],
      'tr',
    );
    const menu = await openMenu(view);
    await openChain(menu, 'Sıralama zinciri');
    expect(removeOf(menu, /^2\. sıralamayı kaldır: Öncelik$/)).toBeDefined();
    expect(descriptionOf(within(menu).getByRole('menuitem', { name: 'Öncelik' }))).toBe(
      'Azalan. Seçince yönü döner',
    );
    expect(within(menu).getByText('En çok üç sıralama')).toBeDefined();
    expect(
      within(menu).getByText('Sütun başlığına Shift ile tıklamak sıralama ekler'),
    ).toBeDefined();
    view.unmount();
  });

  test('a phone’s, which draws no head, says no Shift hint', async () => {
    const view = await renderApp(
      <WorkMenu label="Display options" trigger={<button type="button">Options</button>}>
        <SortChainSection
          chain={[{ key: 'due', dir: 'asc' }]}
          onSort={() => undefined}
          fields={[]}
          open
          onOpenChange={() => undefined}
          desk={false}
        />
      </WorkMenu>,
    );
    await person().click(view.getByRole('button', { name: 'Options' }));
    const menu = await view.findByRole('menu');
    expect(within(menu).getByText('Three sorts at most')).toBeDefined();
    expect(within(menu).queryByText('Shift+click a column head adds a sort')).toBeNull();
    view.unmount();
  });
});
