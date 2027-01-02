/**
 * A row's item keys and its menu in the list over every project (#2386): the project List's own (D-417, D-531), on the chosen
 * rows where the row is one of several chosen, else on that row alone. What is a project's alone is left out or said.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { installInView, type InView } from '../../../testing/in-view';
import { person } from '../../../testing/user';
import {
  choose,
  inGebze,
  inIzmir,
  inNone,
  inOld,
  openAllItems,
  type AllItemsWorld,
} from '../testing/all-items-world';
import { id, leave, settle, tallViewports } from '../testing/project-world';

let inView: InView;
let world: AllItemsWorld | null = null;
const visit = async (options: Parameters<typeof openAllItems>[0]): Promise<AllItemsWorld> => {
  world = await openAllItems(options);
  return world;
};
installDom();
tallViewports();
// Loaded before, so that how long a chunk takes on a busy machine is no part of what a test waits for.
beforeAll(async () => {
  await import('../../../app/deferred');
});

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

const entries = (menu: HTMLElement): unknown[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map((entry) => entry.textContent);

const assignees = (at: AllItemsWorld): (string | null)[] =>
  [1, 2, 3].map((n) => at.held.get(id(n))?.assigneeId ?? null);

const toasts = (at: AllItemsWorld, text: RegExp): number => at.view.queryAllByText(text).length;

const THREE = [inIzmir(1), inGebze(2), inNone(3)];

describe('item keys on a row', () => {
  scene('I gives the row alone to the viewer, with one Undo', async () => {
    const at = await visit({ items: THREE });
    await key(at, 1, 'i');
    expect(at.changed).toHaveLength(1);
    expect(at.changed[0]?.changes.map((change) => change.itemId)).toEqual([id(1)]);
    await person().click(at.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(assignees(at)).toEqual([null, null, null]);
  });

  scene('I takes a row from whoever has it, and sends nothing for one already mine', async () => {
    const at = await visit({
      items: [inIzmir(1, { assigneeId: IDS.alice }), inGebze(2, { assigneeId: IDS.me })],
    });
    await key(at, 2, 'i');
    expect(at.changed).toEqual([]);
    expect(toasts(at, /^Nothing to change/u)).toBe(0);
    await key(at, 1, 'i');
    expect(at.changed[0]?.changes.map((change) => change.itemId)).toEqual([id(1)]);
    expect([1, 2].map((n) => at.held.get(id(n))?.assigneeId)).toEqual([IDS.me, IDS.me]);
  });

  scene(
    'on one of several chosen a key is for them all; outside the choice, for it alone',
    async () => {
      const at = await visit({ items: THREE });
      await choose(at, 1);
      await choose(at, 2);
      await key(at, 3, 'i');
      expect(at.changed.at(-1)?.changes.map((change) => change.itemId)).toEqual([id(3)]);
      await key(at, 1, 'i');
      expect(at.changed.at(-1)?.changes.map((change) => change.itemId)).toEqual([id(1), id(2)]);
      expect(at.chosen()).toEqual([1, 2]);
    },
  );

  scene(
    'a digit sets the status of that item’s project; across projects it says why not',
    async () => {
      const at = await visit({ items: [inGebze(1), inIzmir(2), inGebze(3)] });
      await key(at, 1, '2');
      expect(at.held.get(id(1))?.state).toBe('done');
      await choose(at, 2);
      await choose(at, 3);
      const sent = at.changed.length;
      await key(at, 2, '1');
      expect(at.changed).toHaveLength(sent);
      expect(toasts(at, /Each project has its own statuses/)).toBeGreaterThan(0);
    },
  );

  scene('W, P, A and G open the field in the row’s panel; D the due date', async () => {
    const at = await visit({ items: THREE });
    for (const pressed of ['d', 'w', 'p', 'a', 'g']) {
      await key(at, 1, pressed);
      expect(at.here()).toContain(`item=${id(1)}`);
    }
    expect(at.changed).toHaveLength(0);
  });

  scene('L says where labels are changed, and is nobody’s on an item of no project', async () => {
    const at = await visit({ items: THREE });
    await key(at, 3, 'l');
    expect(toasts(at, /project’s own List/)).toBe(0);
    await key(at, 1, 'l');
    expect(toasts(at, /project’s own List/)).toBeGreaterThan(0);
    expect(at.here()).not.toContain('item=');
  });

  scene('a guest and an archived project’s item take no key', async () => {
    const at = await visit({ items: [inOld(1)] });
    await key(at, 1, 'i');
    await key(at, 1, 'd');
    expect(at.changed).toHaveLength(0);
    expect(at.here()).not.toContain('item=');
  });
});

describe('the row’s menu', () => {
  scene('has the List row’s entries, in order, with their keys, and nothing to move', async () => {
    const at = await visit({ items: THREE });
    const menu = await menuOn(at, 1);
    expect(entries(menu)).toEqual([
      expect.stringMatching(/^Open/),
      expect.stringMatching(/^Assign to me.*I$/),
      expect.stringMatching(/^Change due date.*D$/),
      'Copy',
      'Delete',
    ]);
    await expectNoAxeViolations(document.body);
  });

  scene('on one of several chosen is the menu for them all; outside, its own', async () => {
    const at = await visit({ items: THREE });
    await choose(at, 1);
    await choose(at, 2);
    const theirs = await menuOn(at, 2);
    expect(theirs.textContent).toContain('2 selected');
    expect(within(theirs).queryByRole('menuitem', { name: /^Open/ })).toBeNull();
    await person().click(within(theirs).getByRole('menuitem', { name: /^Assign to me/ }));
    await settle();
    expect(at.changed.at(-1)?.changes.map((change) => change.itemId)).toEqual([id(1), id(2)]);
    const own = await menuOn(at, 3);
    expect(within(own).getByRole('menuitem', { name: /^Open/ })).toBeTruthy();
  });

  scene('Shift+F10 opens it under the row, and Delete deletes that row alone', async () => {
    const at = await visit({ items: THREE });
    await choose(at, 2);
    at.row(1).focus();
    fireEvent.keyDown(at.row(1), { key: 'F10', shiftKey: true });
    await settle();
    await person().click(at.view.getByRole('menuitem', { name: 'Delete' }));
    await settle();
    await settle();
    expect(at.deleted.flatMap((request) => request.itemIds)).toEqual([id(1)]);
    expect(at.chosen()).toEqual([2]);
  });

  scene('offers a guest Open and the copies alone', async () => {
    const at = await visit({ items: THREE, guest: true });
    const menu = await menuOn(at, 1);
    expect(entries(menu)).toEqual([expect.stringMatching(/^Open/), 'Copy']);
  });
});

const choices = (at: AllItemsWorld): unknown[] =>
  at.view.queryAllByRole('option').map((option) => option.textContent);

/** The choices come in the palette, a chunk of its own: read as the first field is opened, so they are waited for. */
const offered = async (at: AllItemsWorld): Promise<unknown[]> => {
  await at.view.findAllByRole('option');
  return choices(at);
};

const pickChoice = async (at: AllItemsWorld, name: RegExp): Promise<void> => {
  await person().click(await at.view.findByRole('option', { name }));
  await settle();
  await settle();
};

const ONE_PROJECT = [inGebze(1), inGebze(2)];

const chooseTwo = async (
  items: Parameters<typeof openAllItems>[0]['items'],
): Promise<AllItemsWorld> => {
  const at = await visit({ items });
  await choose(at, 1);
  await choose(at, 2);
  return at;
};

describe('a field’s key on several chosen rows', () => {
  scene('W offers their project’s statuses and gives them all the one picked', async () => {
    const at = await chooseTwo(ONE_PROJECT);
    await key(at, 1, 'w');
    expect(await offered(at)).toHaveLength(3);
    await pickChoice(at, /Teslim edildi/);
    expect(at.changed.at(-1)?.changes.map((change) => change.itemId)).toEqual([id(1), id(2)]);
  });

  scene('a digit of their one project changes them at once', async () => {
    const at = await chooseTwo(ONE_PROJECT);
    await key(at, 1, '2');
    expect(at.changed.at(-1)?.changes.map((change) => change.itemId)).toEqual([id(1), id(2)]);
  });

  scene('P, A and G offer their choices over rows of several projects', async () => {
    const at = await chooseTwo(THREE);
    await key(at, 1, 'p');
    await pickChoice(at, /High/);
    expect(at.changed.at(-1)?.changes.map((change) => change.set.priority)).toEqual([
      'high',
      'high',
    ]);
    for (const pressed of ['a', 'g']) {
      await key(at, 1, pressed);
      expect((await offered(at)).length).toBeGreaterThan(0);
      fireEvent.keyDown(at.view.getByRole('combobox'), { key: 'Escape' });
      await settle();
    }
  });

  scene('W over several projects says why not, and L says where labels are', async () => {
    const at = await chooseTwo(THREE);
    await key(at, 1, 'w');
    expect(choices(at)).toHaveLength(0);
    expect(toasts(at, /Each project has its own statuses/)).toBeGreaterThan(0);
    await key(at, 1, 'l');
    expect(toasts(at, /project’s own List/)).toBeGreaterThan(0);
  });

  scene('D opens one day picker at the row', async () => {
    const at = await chooseTwo(THREE);
    await key(at, 1, 'd');
    expect(at.view.getByRole('dialog')).toBeTruthy();
    expect(at.here()).not.toContain('item=');
  });
});

describe('what the menu’s entries do', () => {
  const take = async (at: AllItemsWorld, n: number, name: RegExp): Promise<void> => {
    const menu = await menuOn(at, n);
    await person().click(within(menu).getByRole('menuitem', { name }));
    await settle();
  };
  const copied = (): Promise<string> => navigator.clipboard.readText();

  scene('Open and Change due date open the row’s panel', async () => {
    const at = await visit({ items: THREE });
    await take(at, 1, /^Open/);
    expect(at.here()).toContain(`item=${id(1)}`);
    await take(at, 2, /^Change due date/);
    expect(at.here()).toContain(`item=${id(2)}`);
  });

  scene('the copies are of that row, and of the chosen ones from one of them', async () => {
    person();
    const at = await visit({ items: THREE });
    const copy = async (name: string): Promise<string> => {
      await take(at, 1, /^Copy$/);
      await person().click(at.view.getByRole('menuitem', { name }));
      await settle();
      return await copied();
    };
    expect(await copy('Copy ID')).toBe('IZM-1');
    expect(await copy('Copy link')).toContain(id(1));
    expect(await copy('Copy branch name')).toContain('izm-1');
    await choose(at, 1);
    await choose(at, 2);
    await take(at, 1, /^Copy IDs/);
    expect(await copied()).toBe('IZM-1\nGBZ-2');
    await take(at, 1, /^Copy links/);
    expect(await copied()).toContain(id(2));
    await take(at, 1, /^Delete/);
    await settle();
    expect(at.deleted.flatMap((request) => request.itemIds)).toEqual([id(1), id(2)]);
  });

  scene('Assign to me gives that row alone to the viewer', async () => {
    const at = await visit({ items: THREE });
    await take(at, 2, /^Assign to me/);
    expect(at.changed.at(-1)?.changes.map((change) => change.itemId)).toEqual([id(2)]);
  });
});
