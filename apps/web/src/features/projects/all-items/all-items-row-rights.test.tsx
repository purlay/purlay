/**
 * What a row's keys and menu in the list over every project must hold (#2386): the field they open the panel at, what they
 * leave out for who may not, where the focus goes, and saying what the bar says.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { installInView, type InView } from '../../../testing/in-view';
import { person } from '../../../testing/user';
import {
  choose,
  inGebze,
  inIzmir,
  inNone,
  inOld,
  onPhone,
  openAllItems,
  type AllItemsWorld,
} from '../testing/all-items-world';
import { leave, must, settle, tallViewports } from '../testing/project-world';

let inView: InView;
let world: AllItemsWorld | null = null;
const visit = async (options: Parameters<typeof openAllItems>[0]): Promise<AllItemsWorld> => {
  world = await openAllItems(options);
  return world;
};
installDom();
tallViewports();

beforeEach(() => {
  inView = installInView();
});
afterEach(() => {
  jest.useRealTimers();
  inView.restore();
});

const scene = (name: string, body: () => Promise<void>): void => {
  test(name, async () => {
    try {
      await body();
    } finally {
      if (world !== null) await leave(world);
      world = null;
    }
  });
};

const THREE = [inIzmir(1), inGebze(2), inNone(3)];

const key = async (at: AllItemsWorld, n: number, pressed: string): Promise<void> => {
  const row = at.row(n);
  row.focus();
  fireEvent.keyDown(row, { key: pressed });
  await settle();
  await settle();
};

const menuOn = async (at: AllItemsWorld, n: number): Promise<HTMLElement> => {
  fireEvent.contextMenu(at.row(n), { clientX: 40, clientY: 40, button: 2 });
  await settle();
  return at.view.getByRole('menu');
};

const take = async (at: AllItemsWorld, n: number, name: RegExp): Promise<void> => {
  const menu = await menuOn(at, n);
  await person().click(within(menu).getByRole('menuitem', { name }));
  await settle();
  await settle();
};

const entries = (menu: HTMLElement): unknown[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map((entry) => entry.textContent);

const said = (at: AllItemsWorld, text: RegExp): number => at.view.queryAllByText(text).length;

const panel = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-item-panel]');

/** Whether the field asked for is open in the panel. */
const opened = (at: AllItemsWorld, field: 'w' | 'p' | 'a' | 'g' | 'd'): boolean => {
  const inside = within(must(panel()));
  const looks: Readonly<Record<typeof field, () => HTMLElement | null>> = {
    w: () => at.view.queryByRole('menuitemradio', { name: 'To do' }),
    p: () => at.view.queryByRole('menuitemradio', { name: 'Urgent' }),
    a: () => at.view.queryByRole('combobox', { name: 'Assignee' }),
    g: () => inside.queryByRole('textbox', { name: 'Estimate' }),
    d: () => at.view.queryByRole('dialog', { name: 'Due' }),
  };
  const found = looks[field]();
  return found !== null;
};

describe('the field the panel is asked to open at', () => {
  for (const field of ['w', 'p', 'a', 'g', 'd'] as const)
    scene(`${field.toUpperCase()} on a row opens that field in the panel`, async () => {
      const at = await visit({ items: THREE });
      await key(at, 1, field);
      await waitFor(() => {
        expect([field, opened(at, field)]).toEqual([field, true]);
      });
    });

  scene('Change due date opens the day picker, and a later Open asks for nothing', async () => {
    const at = await visit({ items: THREE });
    await take(at, 1, /^Change due date/);
    await waitFor(() => {
      expect(opened(at, 'd')).toBe(true);
    });
    await person().keyboard('{Escape}');
    await person().click(within(must(panel())).getByRole('button', { name: 'Close' }));
    await settle();
    await key(at, 1, 'Enter');
    expect(panel()).not.toBeNull();
    expect(opened(at, 'd')).toBe(false);
  });
});

describe('who may not', () => {
  scene('an archived project’s item has Open and the copies alone', async () => {
    const at = await visit({ items: [inOld(1)] });
    expect(entries(await menuOn(at, 1))).toEqual([expect.stringMatching(/^Open/), 'Copy']);
  });

  scene('a member has no Delete on an item somebody else made', async () => {
    const at = await visit({
      items: [inIzmir(1, { createdBy: IDS.alice }), inIzmir(2)],
      role: 'member',
    });
    expect(entries(await menuOn(at, 1))).not.toContain('Delete');
    await person().keyboard('{Escape}');
    await settle();
    expect(entries(await menuOn(at, 2))).toContain('Delete');
  });

  scene('a guest’s keys on a row change nothing and open nothing', async () => {
    const at = await visit({ items: THREE, guest: true });
    for (const pressed of ['i', 'd', '2', 'p']) await key(at, 1, pressed);
    expect(at.changed).toHaveLength(0);
    expect(at.here()).not.toContain('item=');
  });

  scene('I on an item that is the viewer’s already sends nothing', async () => {
    const at = await visit({ items: [inIzmir(1, { assigneeId: IDS.me })] });
    await key(at, 1, 'i');
    expect(at.changed).toHaveLength(0);
  });

  scene('the status the row has already, by its digit, sends and says nothing', async () => {
    const at = await visit({ items: THREE });
    await key(at, 1, '1');
    expect(at.changed).toHaveLength(0);
    expect(said(at, /Nothing to change/)).toBe(0);
  });

  scene('over chosen rows all archived every key says what the bar says', async () => {
    const at = await visit({ items: [inOld(1), inOld(2)] });
    await choose(at, 1, 2);
    const why = /These items are in an archived project/;
    const before = said(at, why);
    for (const pressed of ['p', 'd']) await key(at, 1, pressed);
    expect(at.view.queryByRole('option')).toBeNull();
    expect(at.view.queryByRole('dialog')).toBeNull();
    expect(said(at, why)).toBeGreaterThan(before);
  });
});

describe('a project not read yet', () => {
  scene('offers no copy of a key it does not know', async () => {
    const at = await visit({ items: [inGebze(1)], unread: true });
    const names = entries(await menuOn(at, 1));
    expect(names).toContain('Copy link');
    expect(names).not.toContain('Copy ID');
    expect(names).not.toContain('Copy branch name');
  });
});

describe('where the focus goes', () => {
  scene('back to the row once its menu is closed', async () => {
    const at = await visit({ items: THREE });
    at.row(2).focus();
    await menuOn(at, 2);
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(at.row(2));
  });

  scene('to the neighbour row once the row is deleted from its menu', async () => {
    const at = await visit({ items: THREE });
    at.row(1).focus();
    await take(at, 1, /^Delete/);
    expectFocusOn(at.row(2));
  });

  scene('not out of the panel of a row opened while the delete was on its way', async () => {
    const answer = Promise.withResolvers<undefined>();
    const at = await visit({ items: THREE, deleting: () => answer.promise });
    await take(at, 1, /^Delete/);
    await take(at, 2, /^Open/);
    await waitFor(() => {
      expect(panel()).not.toBeNull();
    });
    const inside = within(must(panel())).getByRole('button', { name: 'Close' });
    act(() => {
      inside.focus();
    });
    answer.resolve(undefined);
    await settle();
    await settle();
    expectFocusOn(inside);
  });
});

describe('a held press', () => {
  scene('the browser’s menu event during a hold opens no row menu', async () => {
    await onPhone(async () => {
      const at = await visit({ items: THREE });
      fireEvent.pointerDown(at.row(1), { button: 0, pointerType: 'mouse', clientX: 9, clientY: 9 });
      fireEvent.contextMenu(at.row(1), { clientX: 9, clientY: 9, button: 2 });
      await settle();
      expect(at.view.queryByRole('menu')).toBeNull();
      fireEvent.pointerUp(at.row(1), { pointerType: 'mouse' });
    });
  });
});
