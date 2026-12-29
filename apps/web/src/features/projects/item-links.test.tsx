/**
 * An item's Dependencies in the panel (plan G2.5, design §6.29, G2 design §3.2): Blocked by, Blocks and Related with their
 * counts, another project's item named with its project; Add link with its kind and the find, a refusal said in the popover
 * with the loop's path; a link removed at once with Undo; who may remove a blocking link said before anything is sent; a guest
 * reads and changes nothing.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type {
  CreateWorkItemLinkRequest,
  LinkedItem,
  OverviewRow,
  Project,
  ProjectPage,
  WorkItem,
  WorkItemLinks,
  WorkItemPage,
  WorkItemQuery,
} from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { IDS, aUser } from '../../testing/fixtures';
import { person } from '../../testing/user';
import {
  PROJECT,
  PROJECT_ID,
  ROW,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  recordOf,
  settle,
  tallViewports,
} from './testing/project-world';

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
  startsOn: null,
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
  test.each([
    [503, 'DATABASE_UNAVAILABLE', true],
    [403, 'FORBIDDEN', false],
  ] as const)('a later read answered %i %s keeps the links: %p', async (status, code, kept) => {
    let failing = false;
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () =>
          failing ? Promise.reject(new ApiError(status, code, 'x')) : Promise.resolve(LINKS),
      },
    });
    const region = await section(world);
    await waitFor(() => {
      expect(region.textContent).toContain('Tedarikçi onayı');
    });
    failing = true;
    await act(() => world.view.world.client.refetchQueries());
    await settle();
    expect(region.textContent.includes('Tedarikçi onayı')).toBe(kept);
  });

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
    // The find holds nothing, so marks nothing selected; the field names the active row (#2480).
    const active = find.getAttribute('aria-activedescendant') ?? '';
    expect(document.getElementById(active)?.hasAttribute('data-highlighted')).toBe(true);
    expect(within(popover).queryByRole('option', { selected: true })).toBeNull();
    await person().keyboard('{Enter}');
    await waitFor(() => {
      expect(made).toEqual([{ kind: 'blocked_by', otherId: id(4) }]);
    });
    await waitFor(() => {
      expect(deps.textContent).toContain('Tadilat firması seçimi');
    });
    await leave(world);
  });

  test('a link made or removed reads the overview again: what holds a project moves its health (plan G5)', async () => {
    let links: WorkItemLinks = { ...LINKS, blockedBy: [], related: [] };
    let overviews = 0;
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve(links),
        projects: () => Promise.resolve({ data: [], nextCursor: null }),
        workItems: () => Promise.resolve({ data: [], nextCursor: null }),
        projectOverview: () => {
          overviews += 1;
          return Promise.resolve({ rows: [ROW], noProjectCount: 0, myOpenCount: 1 });
        },
        createLink: () => {
          links = {
            ...links,
            blockedBy: [{ linkId: id(611), item: linked(4, { title: 'Tadilat firması seçimi' }) }],
          };
          return Promise.resolve({ id: id(611), kind: 'blocks', sourceId: id(4), targetId: RAF });
        },
      },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(overviews).toBeGreaterThan(0);
    });
    const before = overviews;
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    const popover = await world.view.findByRole('dialog', { name: 'Add link' });
    await person().click(within(popover).getByRole('radio', { name: 'Blocked by' }));
    await person().type(within(popover).getByRole('combobox', { name: /Find an item/ }), 'Tadilat');
    await waitFor(() => {
      expect(within(popover).getByRole('option', { name: /Tadilat firması seçimi/ })).toBeDefined();
    });
    await person().keyboard('{Enter}');
    await waitFor(() => {
      expect(overviews).toBeGreaterThan(before);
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

const NO_LINKS: WorkItemLinks = { ...LINKS, blockedBy: [], related: [] };
const FIND_OVER = {
  projects: (): Promise<ProjectPage> => Promise.resolve({ data: [], nextCursor: null }),
  workItems: (): Promise<WorkItemPage> => Promise.resolve({ data: [], nextCursor: null }),
};

const overviewRow = (projectId: string, name: string, leadId: string | null): OverviewRow => ({
  projectId,
  name,
  leadId,
  health: 'on_track',
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 1,
  overdueItems: 0,
  totalItems: 1,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
});

/** The lock of a blocking link the person may not remove, opened: what it says of who may. */
const whoMay = async (
  world: Awaited<ReturnType<typeof open>>,
  deps: HTMLElement,
  key: string,
): Promise<string> => {
  await waitFor(() => {
    expect(deps.textContent).toContain(key);
  });
  await person().click(
    within(deps).getByRole('button', { name: `Who can remove the link to ${key}` }),
  );
  return (await world.view.findByRole('dialog', { name: 'Who can remove this link' })).textContent;
};

describe('who may remove a blocking link, said before anything is sent', () => {
  const blockedBy = (far: LinkedItem): WorkItemLinks => ({
    ...NO_LINKS,
    blockedBy: [{ linkId: id(601), item: far }],
  });

  test('an end in no project says only an owner or an admin may, and why', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      role: 'member',
      over: {
        itemLinks: () =>
          Promise.resolve(blockedBy(linked(9, { projectId: null, projectName: null }))),
      },
    });
    const said = await whoMay(world, await section(world), 'IZM-9');
    expect(said).toContain('Only an owner or an admin can remove it. One end is in no project.');
    await leave(world);
  });

  test('a project with no lead says so, for an item in the same project and for one in another', async () => {
    const headless = { ...PROJECT, leadId: null };
    const same = await open({
      path: `?item=${RAF}`,
      role: 'member',
      project: headless,
      over: { itemLinks: () => Promise.resolve(blockedBy(linked(4))) },
    });
    expect(await whoMay(same, await section(same), 'IZM-4')).toContain(
      `Only an owner or an admin can remove it. ${PROJECT.name} has no lead.`,
    );
    await leave(same);
    const across = await open({
      path: `?item=${RAF}`,
      role: 'member',
      project: headless,
      over: { itemLinks: () => Promise.resolve(blockedBy(TED)) },
    });
    expect(await whoMay(across, await section(across), 'TED-9')).toContain(
      `Only an owner or an admin can remove it. ${PROJECT.name} has no lead.`,
    );
    await leave(across);
  });

  test('another project with no lead says that one has none, by the name the item carries or else the overview’s', async () => {
    const overview = {
      rows: [overviewRow(id(701), 'Tedarik zinciri', null)],
      noProjectCount: 0,
      myOpenCount: 0,
    };
    const named = await open({
      path: `?item=${RAF}`,
      role: 'member',
      over: {
        itemLinks: () => Promise.resolve(blockedBy(TED)),
        projectOverview: () => Promise.resolve(overview),
      },
    });
    expect(await whoMay(named, await section(named), 'TED-9')).toContain('Tedarik has no lead.');
    await leave(named);
    const unnamed = await open({
      path: `?item=${RAF}`,
      role: 'member',
      over: {
        itemLinks: () => Promise.resolve(blockedBy({ ...TED, projectName: null })),
        projectOverview: () => Promise.resolve(overview),
      },
    });
    expect(await whoMay(unnamed, await section(unnamed), 'TED-9')).toContain(
      'Tedarik zinciri has no lead.',
    );
    await leave(unnamed);
  });

  test('the lead of the project is named from the overview’s people when the members list does not hold them', async () => {
    const zeynep = { ...aUser('zeynep', IDS.bob), displayName: 'Zeynep Kaya' };
    const world = await open({
      path: `?item=${RAF}`,
      role: 'member',
      project: { ...PROJECT, leadId: zeynep.id },
      over: {
        itemLinks: () => Promise.resolve(blockedBy(linked(4))),
        projectOverview: () =>
          Promise.resolve({
            rows: [overviewRow(PROJECT_ID, PROJECT.name, zeynep.id)],
            noProjectCount: 0,
            myOpenCount: 0,
            people: [zeynep],
          }),
      },
    });
    expect(await whoMay(world, await section(world), 'IZM-4')).toContain('Lead: Zeynep Kaya.');
    await leave(world);
  });
});

describe('a link in an archived project', () => {
  test('says so beside the item and, where it blocks, that it still does; it offers no way to remove it', async () => {
    const archived = linked(500, {
      key: 'ESK-2',
      title: 'Eski tedarik',
      projectId: id(702),
      projectName: 'Eski proje',
      archived: true,
    });
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () =>
          Promise.resolve({ ...NO_LINKS, blockedBy: [{ linkId: id(601), item: archived }] }),
      },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(deps.textContent).toContain('Eski tedarik');
    });
    expect(deps.textContent).toContain('(archived project)');
    expect(deps.textContent).toContain(
      'Eski proje is archived. Restore it to change this link; until then it still blocks.',
    );
    expect(within(deps).queryByRole('button', { name: /^Remove the link/ })).toBeNull();
    expect(within(deps).queryByRole('button', { name: /^Who can remove/ })).toBeNull();
    await leave(world);
  });
});

describe('a linked item and the list of links', () => {
  test('opening a linked item of this project opens it in the panel', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: { itemLinks: () => Promise.resolve(LINKS) },
    });
    const deps = await section(world);
    await person().click(await within(deps).findByRole('button', { name: /^IZM-4 / }));
    await waitFor(() => {
      expect(world.here()).toContain(`item=${id(4)}`);
    });
    await leave(world);
  });

  test('a list that could not be read says so and is read again on Retry', async () => {
    let asked = 0;
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve(LINKS);
        },
      },
    });
    const deps = await section(world);
    await waitFor(() => {
      expect(deps.textContent).toContain('Check your connection and try again.');
    });
    await person().click(within(deps).getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(deps.textContent).toContain('Tedarikçi onayı');
    });
    expect(asked).toBe(2);
    await leave(world);
  });

  test('a link just made is marked as arrived, and the mark goes after a moment', async () => {
    let links: WorkItemLinks = NO_LINKS;
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        ...FIND_OVER,
        itemLinks: () => Promise.resolve(links),
        createLink: () => {
          links = { ...NO_LINKS, blockedBy: [{ linkId: id(610), item: linked(4) }] };
          return Promise.resolve({ id: id(610), kind: 'blocks', sourceId: id(4), targetId: RAF });
        },
      },
    });
    const deps = await section(world);
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    const popover = await world.view.findByRole('dialog', { name: 'Add link' });
    await person().type(within(popover).getByRole('combobox', { name: /Find an item/ }), 'Tadilat');
    await within(popover).findByRole('option', { name: /Tadilat firması seçimi/ });
    await person().keyboard('{Enter}');
    const row = await waitFor(() => must(deps.querySelector<HTMLElement>('li.animate-arrive')));
    expect(row.textContent).toContain('IZM-4');
    // The mark is a moment's (1.2 s), not the row's state.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1800));
    });
    expect(deps.querySelector('li.animate-arrive')).toBeNull();
    await leave(world);
  });
});

describe('taking a link away', () => {
  const removeRelated = async (world: Awaited<ReturnType<typeof open>>): Promise<HTMLElement> => {
    const deps = await section(world);
    await person().click(
      await within(deps).findByRole('button', { name: 'Remove the link to IZM-3' }),
    );
    return deps;
  };

  test('Undo links the same two items again, in the same way', async () => {
    const made: CreateWorkItemLinkRequest[] = [];
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve(LINKS),
        removeLink: () => Promise.resolve(),
        createLink: (_workspace, _itemId, input) => {
          made.push(input);
          return Promise.resolve({ id: id(611), kind: 'relates', sourceId: RAF, targetId: id(3) });
        },
      },
    });
    await removeRelated(world);
    await person().click(await world.view.findByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(made).toEqual([{ kind: 'relates', otherId: id(3) }]);
    });
    await leave(world);
  });

  test('an Undo the server refuses says why in a toast', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve(LINKS),
        removeLink: () => Promise.resolve(),
        createLink: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
      },
    });
    await removeRelated(world);
    await person().click(await world.view.findByRole('button', { name: 'Undo' }));
    expect(await world.view.findByText('Check your connection and try again.')).toBeDefined();
    await leave(world);
  });

  test('a removal the server refuses to this person puts the link back and says it stays, with the reason', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve(LINKS),
        removeLink: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
      },
    });
    const deps = await removeRelated(world);
    expect(await world.view.findByText('The link stays.')).toBeDefined();
    expect(world.view.getByText(/^This is no longer available\./)).toBeDefined();
    expect(within(deps).getByRole('button', { name: 'Remove the link to IZM-3' })).toBeDefined();
    await leave(world);
  });

  test('any other failure puts the link back and says what went wrong', async () => {
    const world = await open({
      path: `?item=${RAF}`,
      over: {
        itemLinks: () => Promise.resolve(LINKS),
        removeLink: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
      },
    });
    const deps = await removeRelated(world);
    expect(await world.view.findByText('Check your connection and try again.')).toBeDefined();
    expect(world.view.queryByText('The link stays.')).toBeNull();
    expect(within(deps).getByRole('button', { name: 'Remove the link to IZM-3' })).toBeDefined();
    await leave(world);
  });
});

type Over = Partial<Api>;

describe('the find in Add link', () => {
  const tedItem: WorkItem = {
    ...recordOf(item(9, { title: 'Tedarikçi onayı' })),
    projectId: id(701),
  };
  const NEWEST: readonly WorkItem[] = [
    recordOf(item(4, { title: 'Tadilat firması seçimi' })),
    tedItem,
    { ...recordOf(item(11, { title: 'Başıboş iş' })), projectId: null, number: null },
  ];
  const TED_PROJECT: Project = { ...PROJECT, id: id(701), key: 'TED', name: 'Tedarik' };

  const openFind = async (
    over: Over,
  ): Promise<{ world: Awaited<ReturnType<typeof open>>; popover: HTMLElement }> => {
    const world = await open({ path: `?item=${RAF}`, over });
    const deps = await section(world);
    await person().click(within(deps).getByRole('button', { name: 'Add link' }));
    return { world, popover: await world.view.findByRole('dialog', { name: 'Add link' }) };
  };

  test('before anything is typed it lists the newest items, by project, naming a key only where a project has one', async () => {
    const { world, popover } = await openFind({
      itemLinks: () =>
        Promise.resolve({ ...NO_LINKS, related: [{ linkId: id(603), item: linked(4) }] }),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: () => Promise.resolve({ data: [...NEWEST], nextCursor: null }),
    });
    await within(popover).findByRole('option', { name: /Tedarikçi onayı/ });
    expect(popover.textContent).toContain('Recently made');
    const groups = within(popover)
      .getAllByRole('group')
      .map((group) => group.getAttribute('aria-label'));
    expect(groups).toContain('Tedarik');
    expect(groups).toContain('No project');
    expect(within(popover).getByRole('option', { name: /Tedarikçi onayı/ }).textContent).toContain(
      'TED-9',
    );
    const loose = within(popover).getByRole('option', { name: /Başıboş iş/ });
    expect(loose.textContent).toBe('Başıboş iş');
    // An item already linked is shown and cannot be picked again.
    const already = within(popover).getByRole('option', { name: /Tadilat firması seçimi/ });
    expect(already.getAttribute('aria-disabled')).toBe('true');
    expect(already.textContent).toContain('Already linked');
    await leave(world);
  });

  test('a click on a result links it, and one that cannot be picked sends nothing', async () => {
    const made: CreateWorkItemLinkRequest[] = [];
    const { world, popover } = await openFind({
      itemLinks: () =>
        Promise.resolve({ ...NO_LINKS, related: [{ linkId: id(603), item: linked(4) }] }),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: () => Promise.resolve({ data: [...NEWEST], nextCursor: null }),
      createLink: (_workspace, _itemId, input) => {
        made.push(input);
        return Promise.resolve({ id: id(612), kind: 'blocks', sourceId: id(9), targetId: RAF });
      },
    });
    await person().click(
      await within(popover).findByRole('option', { name: /Tadilat firması seçimi/ }),
    );
    expect(made).toEqual([]);
    await person().click(within(popover).getByRole('option', { name: /Tedarikçi onayı/ }));
    await waitFor(() => {
      expect(made).toEqual([{ kind: 'blocked_by', otherId: id(9) }]);
    });
    await leave(world);
  });

  test('typing a key asks the server for that key, and offers what it answers', async () => {
    const asked: (WorkItemQuery | undefined)[] = [];
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: (_workspace, query) => {
        asked.push(query);
        return Promise.resolve({ data: [tedItem], nextCursor: null });
      },
    });
    await person().type(within(popover).getByRole('combobox', { name: /Find an item/ }), 'ted-9');
    await waitFor(() => {
      expect(asked.at(-1)).toEqual({ key: 'TED-9' });
    });
    expect(await within(popover).findByRole('option', { name: /Tedarikçi onayı/ })).toBeDefined();
    await leave(world);
  });

  test('a key searched again, its answer already held, has its first result chosen as it did the first time', async () => {
    const found: WorkItem = {
      ...recordOf(item(12, { title: 'Nakliye planı' })),
      projectId: id(701),
    };
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: (_workspace, query) =>
        Promise.resolve({
          data: query !== undefined && 'key' in query ? [found] : [...NEWEST],
          nextCursor: null,
        }),
    });
    const find = within(popover).getByRole('combobox', { name: /Find an item/ });
    const chosen = (): string =>
      document.getElementById(find.getAttribute('aria-activedescendant') ?? '')?.textContent ?? '';
    const searchByKey = async (): Promise<void> => {
      await person().type(find, 'ted-12');
      await within(popover).findByRole('option', { name: /Nakliye planı/ });
      await waitFor(() => {
        expect(chosen()).toContain('Nakliye planı');
      });
    };
    await searchByKey();
    await person().clear(find);
    await within(popover).findByRole('option', { name: /Tedarikçi onayı/ });
    await searchByKey();
    await leave(world);
  });

  test('says it could not search, and searches again on Retry', async () => {
    let asked = 0;
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [], nextCursor: null }),
      workItems: () => {
        asked += 1;
        return asked === 1
          ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
          : Promise.resolve({ data: [], nextCursor: null });
      },
    });
    const said = await within(popover).findByRole('status');
    expect(said.textContent).toContain('Couldn’t search.');
    await person().click(within(said).getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    expect(within(popover).queryByText('Couldn’t search.')).toBeNull();
    await leave(world);
  });

  test('Home and End go to the first and the last that can be picked, and the one reached is scrolled to', async () => {
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: () => Promise.resolve({ data: [...NEWEST], nextCursor: null }),
    });
    const find = within(popover).getByRole('combobox', { name: /Find an item/ });
    const active = (): HTMLElement =>
      must(document.getElementById(find.getAttribute('aria-activedescendant') ?? ''));
    await within(popover).findByRole('option', { name: /Başıboş iş/ });
    const scrolled: string[] = [];
    const last = within(popover).getByRole('option', { name: /Başıboş iş/ });
    last.scrollIntoView = (): void => {
      scrolled.push(last.textContent);
    };
    await person().keyboard('{End}');
    expect(active().textContent).toBe('Başıboş iş');
    expect(scrolled).toEqual(['Başıboş iş']);
    await person().keyboard('{Home}');
    expect(active().textContent).toContain('Tadilat firması seçimi');
    await leave(world);
  });

  test('an arrow pressed before anything is found leaves the first one found to be picked', async () => {
    let answer: (page: WorkItemPage) => void = () => undefined;
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    const find = within(popover).getByRole('combobox', { name: /Find an item/ });
    await person().keyboard('{ArrowUp}');
    act(() => {
      answer({ data: [...NEWEST], nextCursor: null });
    });
    const first = await within(popover).findByRole('option', { name: /Tadilat firması seçimi/ });
    expect(find.getAttribute('aria-activedescendant')).toBe(first.id);
    await leave(world);
  });

  test('an Enter that ends a composition links nothing', async () => {
    const made: CreateWorkItemLinkRequest[] = [];
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [TED_PROJECT], nextCursor: null }),
      workItems: () => Promise.resolve({ data: [...NEWEST], nextCursor: null }),
      createLink: (_workspace, _itemId, input) => {
        made.push(input);
        return Promise.resolve({ id: id(612), kind: 'blocks', sourceId: id(9), targetId: RAF });
      },
    });
    await within(popover).findByRole('option', { name: /Tedarikçi onayı/ });
    // In Safari's order: the Enter comes after the composition says it ended.
    const find = within(popover).getByRole('combobox', { name: /Find an item/ });
    fireEvent.compositionStart(find);
    fireEvent.compositionEnd(find);
    fireEvent.keyDown(find, { key: 'Enter' });
    await settle();
    expect(made).toEqual([]);
    await leave(world);
  });

  test('shows placeholders while the first answer is awaited and a word is typed', async () => {
    const { world, popover } = await openFind({
      itemLinks: () => Promise.resolve(NO_LINKS),
      projects: () => Promise.resolve({ data: [], nextCursor: null }),
      workItems: () => new Promise(() => undefined),
    });
    await person().type(within(popover).getByRole('combobox', { name: /Find an item/ }), 'zzz');
    expect(popover.querySelectorAll('.skeleton-shimmer')).toHaveLength(3);
    await leave(world);
  });

  describe('a link the server refuses is said in words that fit the refusal', () => {
    const exists = (kind: 'blocks' | 'relates'): ApiError =>
      new ApiError(
        409,
        'LINK_EXISTS',
        'x',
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
        null,
        { id: id(615), kind, sourceId: id(4), targetId: RAF },
      );
    const REFUSALS: readonly (readonly [string, ApiError, string])[] = [
      [
        'already linked as blocking, naming both keys',
        exists('blocks'),
        'These two are already linked. IZM-4 blocks IZM-6.',
      ],
      ['already linked as related', exists('relates'), 'These two are already linked as related.'],
      [
        'an item under what it would block',
        new ApiError(400, 'VALIDATION_FAILED', 'x'),
        'An item can’t block what it is under.',
      ],
      [
        'fifty links held',
        new ApiError(409, 'LINKS_LIMIT', 'x'),
        'This item holds 50 links, the most it can.',
      ],
      [
        'too many dependencies',
        new ApiError(409, 'WAIT_GRAPH_TOO_LARGE', 'x'),
        'Too many dependencies to check.',
      ],
      [
        'a failure of the network',
        new ApiError(0, 'NETWORK', 'offline'),
        'Check your connection and try again.',
      ],
    ];
    for (const [name, failure, said] of REFUSALS)
      test(name, async () => {
        const { world, popover } = await openFind({
          ...FIND_OVER,
          itemLinks: () => Promise.resolve(NO_LINKS),
          createLink: () => Promise.reject(failure),
        });
        await person().type(
          within(popover).getByRole('combobox', { name: /Find an item/ }),
          'Tadilat',
        );
        await within(popover).findByRole('option', { name: /Tadilat firması seçimi/ });
        await person().keyboard('{Enter}');
        const alert = await within(popover).findByRole('alert');
        expect(alert.textContent).toContain(said);
        await leave(world);
      });
  });
});
