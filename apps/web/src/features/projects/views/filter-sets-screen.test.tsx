/**
 * A saved view with "or" sets and relative days on a project's screen (D-542): applied, counted on the Filter button, cleared
 * from its menu and saved over as any other; its days the workspace's; and a view that keeps more than this build shows, which
 * says so as it opens.
 */
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { within } from '@testing-library/react';
import type {
  ProjectViewsReceived,
  SavedViewReceived,
  UpdateSavedViewRequest,
} from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();
afterEach(async () => {
  setSystemTime();
  await clearToasts();
});

const MORE_KEPT = 'This view uses options this version can’t show.';

const view = (over: Partial<SavedViewReceived>): SavedViewReceived => ({
  id: id(501),
  projectId: PROJECT_ID,
  name: 'Benimkiler',
  kind: 'list',
  visibility: 'personal',
  definition: { v: 1 },
  createdBy: IDS.me,
  position: 0,
  createdAt: '2026-12-04T10:00:00.000Z',
  updatedAt: '2026-12-04T10:00:00.000Z',
  ...over,
});
const holding = (one: SavedViewReceived): (() => Promise<ProjectViewsReceived>) => {
  return () => Promise.resolve({ views: [one], defaults: { project: null, mine: null } });
};
const titles = (world: World): string[] =>
  ['Kira sözleşmesi', 'Tadilat firması seçimi', 'Açılış daveti', 'Raf montajı'].filter((title) =>
    [...world.main().querySelectorAll('[data-item-row]')].some((row) =>
      row.textContent.includes(title),
    ),
  );

/** The stage's own row, its name and then its count: the page's head names the stage too. */
const STAGE_ROW = /Hazırlık\d/;

/** Nothing counted on the Filter button, and a stage no filter here finds is back. */
const expectUnfiltered = (world: World): void => {
  const main = within(world.main());
  expect(main.getByRole('button', { name: /^Filter/ }).textContent).toBe('Filter');
  expect(world.main().textContent).toMatch(STAGE_ROW);
};

describe('a view with “or” sets (D-542, #2285)', () => {
  const either = view({
    definition: {
      v: 1,
      filter: {
        any: [
          { assignees: [IDS.me], due: { kind: 'before', day: '2026-12-01' } },
          { priorities: ['high'] },
        ],
      },
    },
  });

  test('opens applied and counted, saves a change over itself, and is cleared from the Filter menu', async () => {
    const saved: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${either.id}`,
      over: {
        projectViews: holding(either),
        updateSavedView: (_workspace, _project, _view, request) => {
          saved.push(request);
          return Promise.resolve({ ...either, updatedAt: '2026-12-05T10:00:00.000Z' });
        },
      },
    });
    const main = within(world.main());
    expect(titles(world)).toEqual(['Kira sözleşmesi', 'Tadilat firması seçimi']);
    expect(world.main().textContent).not.toMatch(STAGE_ROW);
    expect(main.queryByText(MORE_KEPT)).toBeNull();
    const filter = main.getByRole('button', { name: /^Filter/ });
    expect(filter.textContent).toBe('Filter3');
    await person().click(filter);
    await person().click(
      await world.view.findByRole('menuitemcheckbox', { name: 'Hide finished' }),
    );
    await settle();
    // The sets hold beside what the menu adds.
    expect(titles(world)).toEqual(['Tadilat firması seçimi']);
    await person().click(main.getAllByRole('button', { name: 'Save view' })[0] ?? world.main());
    await settle();
    expect(saved.map((request) => request.definition?.filter)).toEqual([
      {
        hideFinished: true,
        any: [
          { assignees: [IDS.me], due: { kind: 'before', day: '2026-12-01' } },
          { priorities: ['high'] },
        ],
      },
    ]);
    await person().click(main.getByRole('button', { name: /^Filter/ }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Show everything' }));
    await settle();
    expect(world.here()).toContain('or=');
    expectUnfiltered(world);
    await leave(world);
  });

  test('More filters opens beside a clause it has no words for, and its Clear takes that away too', async () => {
    const soon = view({
      definition: {
        v: 1,
        filter: { due: { kind: 'range', range: 'today' }, start: { kind: 'none' } },
      },
    });
    const world = await open({
      path: `?view=${soon.id}`,
      over: { projectViews: holding(soon) },
    });
    const filter = within(world.main()).getByRole('button', { name: /^Filter/ });
    expect(filter.textContent).toBe('Filter2');
    expect(titles(world)).toEqual([]);
    await person().click(filter);
    await person().click(await world.view.findByRole('menuitem', { name: 'More filters…' }));
    const panel = await world.view.findByRole('dialog', { name: 'More filters' });
    // No day field stands open for a range, which is neither Before… nor Between….
    expect(within(panel).queryByRole('button', { name: /^Due/ })).toBeNull();
    await person().click(within(panel).getByRole('button', { name: 'Clear' }));
    await settle();
    expectUnfiltered(world);
    await leave(world);
  });
});

describe('a relative day is the workspace’s, not the browser’s (D-375, #2387)', () => {
  // Sunday 27 December, 22:30 in UTC: Monday the 28th in Istanbul, Sunday still in New York. One of the two is never the
  // zone of the machine this runs on.
  const instant = new Date('2026-12-27T22:30:00.000Z');
  const thisWeek = view({
    definition: { v: 1, filter: { due: { kind: 'range', range: 'this_week' } } },
  });
  const items = ITEMS.map((each) =>
    each.title === 'Raf montajı'
      ? { ...each, dueOn: '2026-12-28' }
      : each.title === 'Tadilat firması seçimi'
        ? { ...each, dueOn: '2026-12-27' }
        : each,
  );

  for (const [zone, shown] of [
    ['Europe/Istanbul', 'Raf montajı'],
    ['America/New_York', 'Tadilat firması seçimi'],
  ] as const)
    test(`This week in ${zone}`, async () => {
      setSystemTime(instant);
      const world = await open({
        path: `?view=${thisWeek.id}`,
        zone,
        items,
        over: { projectViews: holding(thisWeek) },
      });
      expect(titles(world)).toEqual([shown]);
      await leave(world);
    });
});

describe('a view that keeps more than this build shows says so as it opens (D-542)', () => {
  const lines = (world: World): number => within(world.main()).queryAllByText(MORE_KEPT).length;

  test('one with a second level, untouched; the standard List beside it says nothing', async () => {
    const twoLevels = view({
      name: 'Kim ne yapıyor',
      definition: { v: 1, group: 'status', subgroup: 'assignee' },
    });
    const world = await open({
      path: `?view=${twoLevels.id}`,
      over: { projectViews: holding(twoLevels) },
    });
    expect(lines(world)).toBe(1);
    expect(within(world.main()).queryByText('Modified')).toBeNull();
    await person().click(within(world.main()).getByRole('link', { name: 'List' }));
    await settle();
    expect(lines(world)).toBe(0);
    await leave(world);
  });

  test('one this build cannot read at all, which opens plain', async () => {
    const later = view({ definition: { v: 2, zoom: 'week' } });
    const world = await open({ path: `?view=${later.id}`, over: { projectViews: holding(later) } });
    expect(lines(world)).toBe(1);
    await leave(world);
  });
});
