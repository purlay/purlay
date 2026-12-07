/**
 * An item's Dependencies in the panel (plan G2.5, design §6.29, G2 design §3.2): Blocked by, Blocks and Related with their
 * counts, another project's item named with its project; Add link with its kind and the find, a refusal said in the popover
 * with the loop's path; a link removed at once with Undo; who may remove a blocking link said before anything is sent; a guest
 * reads and changes nothing.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { CreateWorkItemLinkRequest, LinkedItem, WorkItemLinks } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { clearToasts, id, leave, must, open, settle, tallViewports } from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const RAF = id(6);
const linked = (n: number, over: Partial<LinkedItem> = {}): LinkedItem => ({
  id: id(n),
  key: `IZM-${String(n)}`,
  title: `Item ${String(n)}`,
  state: 'open',
  dueOn: null,
  projectId: id(700),
  projectName: 'Yeni şube açılışı — İzmir',
  archived: false,
  ...over,
});
const TED: LinkedItem = linked(500, {
  key: 'TED-9',
  title: 'Tedarikçi onayı',
  projectId: id(701),
  projectName: 'Tedarik',
});
const LINKS: WorkItemLinks = {
  itemId: RAF,
  blockedBy: [
    { linkId: id(601), item: linked(4, { title: 'Tadilat firması seçimi' }) },
    { linkId: id(602), item: TED },
  ],
  blocks: [],
  related: [{ linkId: id(603), item: linked(3, { title: 'Kira sözleşmesi', state: 'done' }) }],
};

/** The panel's Dependencies region, waited for: the first panel of a run can take longer than the screen to draw (coverage). */
const section = async (world: Awaited<ReturnType<typeof open>>): Promise<HTMLElement> => {
  const panel = await waitFor(() =>
    must(world.view.baseElement.querySelector<HTMLElement>('[data-item-panel]')),
  );
  return await within(panel).findByRole('region', { name: /^Dependencies/ });
};

describe('Dependencies in the panel', () => {
  test('lists what blocks it, what it blocks and what it is related to, another project’s item named with its project', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: { itemLinks: () => Promise.resolve(LINKS) },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(deps.textContent).toContain('Tedarikçi onayı');
    });
    expect(within(deps).getByRole('heading', { name: /Blocked by/ }).textContent).toContain('2');
    expect(deps.textContent).toContain('Tedarik');
    expect(deps.textContent).toContain('This item blocks nothing.');
    expect(deps.textContent).toContain('Kira sözleşmesi');
    await leave(world);
  });

  test('Add link: the kind first, then the find; Enter links, and the list is read again', async () => {
    const made: CreateWorkItemLinkRequest[] = [];
    let links: WorkItemLinks = { ...LINKS, blockedBy: [], related: [] };
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve(links),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        createLink: (_workspace, _itemId, input) => {
          made.push(input);
          links = {
            ...links,
            blockedBy: [{ linkId: id(610), item: linked(4, { title: 'Tadilat firması seçimi' }) }],
          };
          return Promise.resolve({ id: id(610), kind: 'blocks', sourceId: id(4), targetId: RAF });
        },
      },
    });
    const deps = await section(world);
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    const popover = await world.view.findByRole('dialog', { name: 'Add link' });
    await person().click(within(popover).getByRole('radio', { name: 'Blocked by' }));
    const find = within(popover).getByRole('combobox', { name: /Find an item/ });
    await person().type(find, 'Tadilat');
    // The item itself and what holds it are not offered as choices.
    await waitFor(() => {
      expect(within(popover).getByRole('option', { name: /Tadilat firması seçimi/ })).toBeDefined();
    });
    await person().keyboard('{Enter}');
    await waitFor(() => {
      expect(made).toEqual([{ kind: 'blocked_by', otherId: id(4) }]);
    });
    await waitFor(() => {
      expect(deps.textContent).toContain('Tadilat firması seçimi');
    });
    await leave(world);
  });

  test('a find with no match says where it looked and how to reach an older item elsewhere, never that no project has one', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve({ ...LINKS, blockedBy: [], related: [] }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
      },
    });
    const deps = await section(world);
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    const popover = await world.view.findByRole('dialog', { name: 'Add link' });
    await person().type(
      within(popover).getByRole('combobox', { name: /Find an item/ }),
      'raf listesi',
    );
    const said = await within(popover).findByRole('status');
    expect(said.textContent).not.toContain('in any project');
    expect(said.textContent).toContain('this project');
    expect(said.textContent).toContain('newest');
    expect(said.textContent).toContain('key');
    await leave(world);
  });

  test('a link that would make a loop is said in the popover, the loop numbered', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve({ ...LINKS, blockedBy: [], related: [] }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        createLink: () =>
          Promise.reject(
            new ApiError(
              409,
              'LINK_CYCLE',
              'loop',
              {},
              undefined,
              [],
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              [
                { id: id(4), key: 'IZM-4', title: 'Tadilat firması seçimi' },
                { id: RAF, key: 'IZM-6', title: 'Raf montajı' },
              ],
            ),
          ),
      },
    });
    const deps = await section(world);
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    const popover = await world.view.findByRole('dialog', { name: 'Add link' });
    await person().type(within(popover).getByRole('combobox', { name: /Find an item/ }), 'Tadilat');
    await within(popover).findByRole('option', { name: /Tadilat firması seçimi/ });
    await person().keyboard('{Enter}');
    await waitFor(() => {
      expect(popover.textContent).toContain('This link would make a loop.');
    });
    const loop = within(popover).getByRole('list', { name: 'The loop' });
    const steps = within(loop).getAllByRole('listitem');
    expect(steps).toHaveLength(2);
    // The server's path runs along the blocks: each item holds up the next, and the last would hold up the first.
    expect(steps[0]?.textContent).toBe('IZM-4 Tadilat firması seçimi holds up the next');
    expect(steps[1]?.textContent).toBe('IZM-6 Raf montajı would hold up the first');
    await leave(world);
  });

  test('a related link is removed at once, with Undo; a blocking link the person may not remove says who may', async () => {
    const removed: string[] = [];
    const world = await open({
      path: `?item=${RAF}`,
      role: 'member',
      over: {
        itemLinks: () => Promise.resolve(LINKS),
        removeLink: (_workspace, linkId) => {
          removed.push(linkId);
          return Promise.resolve();
        },
      },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(deps.textContent).toContain('Kira sözleşmesi');
    });
    await person().click(within(deps).getByRole('button', { name: 'Remove the link to IZM-3' }));
    await waitFor(() => {
      expect(removed).toEqual([id(603)]);
    });
    expect(await within(document.body).findByRole('button', { name: 'Undo' })).toBeDefined();
    // A member leads neither project: the blocking links show a lock that says who may.
    const lock = within(deps).getByRole('button', { name: 'Who can remove the link to IZM-4' });
    expect(lock.getAttribute('aria-disabled')).toBe('true');
    await person().click(lock);
    const who = await world.view.findByRole('dialog', { name: 'Who can remove this link' });
    expect(who.textContent).toContain('Lead: Ayşe Yılmaz');
    await settle();
    await leave(world);
  });

  test('the kind control moves focus with its choice: the arrow keys land on the newly checked radio', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve({ ...LINKS, blockedBy: [], related: [] }),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
      },
    });
    const deps = await section(world);
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    const popover = await world.view.findByRole('dialog', { name: 'Add link' });
    const radio = (name: string): HTMLElement => within(popover).getByRole('radio', { name });
    radio('Blocked by').focus();
    await person().keyboard('{ArrowRight}');
    expect(radio('Blocks').getAttribute('aria-checked')).toBe('true');
    expectFocusOn(radio('Blocks'));
    await person().keyboard('{ArrowLeft}{ArrowLeft}');
    expect(radio('Related').getAttribute('aria-checked')).toBe('true');
    expectFocusOn(radio('Related'));
    await leave(world);
  });

  test('after a keyboard remove focus stays in the list: the next row, else the one before, else Add link', async () => {
    const gone = new Set<string>();
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () =>
          Promise.resolve({
            ...LINKS,
            blockedBy: LINKS.blockedBy.filter((entry) => !gone.has(entry.linkId)),
          }),
        removeLink: (_workspace, linkId) => {
          gone.add(linkId);
          return Promise.resolve();
        },
      },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(deps.textContent).toContain('Kira sözleşmesi');
    });
    const rowButton = (key: string): HTMLElement =>
      within(deps).getByRole('button', { name: new RegExp(`^${key} `) });
    must(within(deps).getByRole('button', { name: 'Remove the link to IZM-4' })).focus();
    await person().keyboard('{Enter}');
    expectFocusOn(rowButton('TED-9'));
    must(within(deps).getByRole('button', { name: 'Remove the link to TED-9' })).focus();
    await person().keyboard('{Enter}');
    // Nothing is left beside it in Blocked by: focus goes to Add link, not to the page.
    expectFocusOn(within(deps).getByRole('button', { name: 'Add link' }));
    await leave(world);
  });

  test('a guest reads every group, with no Add link and no remove', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      guest: true,
      over: { itemLinks: () => Promise.resolve(LINKS) },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(deps.textContent).toContain('Tedarikçi onayı');
    });
    expect(within(deps).queryByRole('button', { name: 'Add link' })).toBeNull();
    expect(within(deps).queryByRole('button', { name: /^Remove the link/ })).toBeNull();
    await leave(world);
  });
});
