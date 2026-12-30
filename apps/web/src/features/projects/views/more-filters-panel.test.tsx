/**
 * More filters… (addendum A2) and the finished hidden said in the summary (addendum A3): a popover anchored on Filter, in the
 * menu's look, whose choices apply at once and are kept in the address; its footer clears them and says how many items are shown.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import type { ProjectSnapshot } from '@purlay/types';
import { typeDay } from '../../../testing/date';
import { installDom } from '../../../testing/dom';
import { IDS, NO_PROFILE, aUser } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  DOING,
  ITEMS,
  PROJECT,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

const BUG = id(903);

afterEach(async () => {
  await clearToasts();
});

const moreFilters = async (world: World): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
  await person().click(await world.view.findByRole('menuitem', { name: 'More filters…' }));
  return await world.view.findByRole('dialog', { name: 'More filters' });
};

const shownRows = (world: World): string[] =>
  [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent);

describe('More filters… (addendum A2)', () => {
  test('opens from the Filter menu after Hide finished: Status, Assignee with Nobody first, Priority, Type and Due', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    const menu = await world.view.findByRole('menu');
    const entries = [...menu.querySelectorAll('[role^="menuitem"]')].map(
      (each) => each.textContent,
    );
    expect(entries.at(-1)).toBe('More filters…');
    expect(entries.indexOf('More filters…')).toBe(entries.indexOf('Hide finished') + 1);
    await person().click(within(menu).getByRole('menuitem', { name: 'More filters…' }));
    const panel = await world.view.findByRole('dialog', { name: 'More filters' });
    expect(
      [...panel.querySelectorAll('[data-filter-section]')].map((section) =>
        section.getAttribute('aria-label'),
      ),
      // One type of work (Task; a stage is never what a filter finds): no Type.
    ).toEqual(['Status', 'Assignee', 'Priority', 'Due']);
    const people = within(
      panel.querySelector<HTMLElement>('[data-filter-section][aria-label="Assignee"]') ??
        document.body,
    )
      .getAllByRole('checkbox')
      .map((each) => each.textContent);
    expect(people[0]).toBe('—Nobody');
    // Four priorities: an item with none is found by not filtering on it.
    expect(
      within(
        panel.querySelector<HTMLElement>('[data-filter-section][aria-label="Priority"]') ??
          document.body,
      )
        .getAllByRole('checkbox')
        .map((each) => each.textContent),
    ).toEqual(['!Urgent', 'High', 'Medium', 'Low']);
    expect(within(panel).getByText('4 items shown')).toBeDefined();
    await leave(world);
  });

  test('a choice applies at once and is kept in the address; the count follows; Clear lets the choices go', async () => {
    const world = await open();
    const panel = await moreFilters(world);
    await person().click(within(panel).getByRole('checkbox', { name: 'In progress' }));
    await settle();
    expect(world.here()).toContain(`status=${DOING}`);
    expect(shownRows(world)).toEqual([
      expect.stringContaining('Tadilat firması seçimi') as unknown as string,
    ]);
    expect(within(panel).getByText('1 of 4 items shown')).toBeDefined();
    expect(
      within(panel).getByRole('checkbox', { name: 'In progress' }).getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(within(panel).getByRole('checkbox', { name: 'Nobody' }));
    await settle();
    expect(world.here()).toContain('assignee=none');
    expect(within(world.main()).getByRole('button', { name: /^Filter/ }).textContent).toBe(
      'Filter2',
    );
    await person().click(within(panel).getByRole('button', { name: 'Clear' }));
    await settle();
    expect(world.here()).not.toContain('status=');
    expect(world.here()).not.toContain('assignee=');
    expect(within(panel).getByText('4 items shown')).toBeDefined();
    await leave(world);
  });

  test('Before… opens the day field; a day typed in its picker narrows to the items due before it; No due date is a choice of its own', async () => {
    const world = await open();
    const panel = await moreFilters(world);
    within(panel).getByRole('button', { name: 'Before…' }).focus();
    await person().keyboard('{Enter}');
    const field = await within(panel).findByRole('button', { name: 'Due before: Pick a day' });
    await typeDay(within(panel), 'Due before', '22.11.2026');
    await settle();
    expect(world.here()).toContain('due=before%3A2026-11-22');
    expect(shownRows(world)).toEqual([expect.stringContaining('Raf montajı') as unknown as string]);
    // The picker closed on its own, the panel under it still open and the focus back on the field.
    expect(world.view.queryByRole('dialog', { name: 'Due before' })).toBeNull();
    expect(panel.isConnected).toBe(true);
    expectFocusOn(field);
    expect(field.textContent).toBe('Nov 22, 2026');
    await person().click(within(panel).getByRole('checkbox', { name: 'No due date' }));
    await settle();
    expect(world.here()).toContain('due=none');
    await leave(world);
  });

  test('the day picker over the panel keeps its keys: arrows walk its month, Escape closes it alone, Clear day lets Before go', async () => {
    const world = await open({ path: '?due=before%3A2026-11-22' });
    const panel = await moreFilters(world);
    const field = within(panel).getByRole('button', { name: 'Due before: Nov 22, 2026' });
    field.focus();
    await person().keyboard('{Enter}');
    const picker = await world.view.findByRole('dialog', { name: 'Due before' });
    await person().keyboard('{ArrowDown}');
    // The month's next week, not the panel's next choice.
    expect(document.activeElement?.getAttribute('data-day')).toBe('2026-11-29');
    await person().keyboard('{Escape}');
    expect(picker.isConnected).toBe(false);
    expect(panel.isConnected).toBe(true);
    expectFocusOn(field);
    expect(world.here()).toContain('due=before%3A2026-11-22');
    await person().keyboard('{Enter}');
    const again = await world.view.findByRole('dialog', { name: 'Due before' });
    // Named for what it does here, beside the filter for items with no due date.
    within(again).getByRole('button', { name: 'Clear day' }).focus();
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).not.toContain('due=');
    expect(panel.isConnected).toBe(true);
    // The field stays, empty, the focus back on it.
    expectFocusOn(within(panel).getByRole('button', { name: 'Due before: Pick a day' }));
    await leave(world);
  });

  test('Type is offered where the project has more than one type of work, its stages never among them', async () => {
    const bug = { id: BUG, name: 'Bug', position: 2, glyph: 'bug' as const, contains: false };
    const world = await open({
      project: { ...PROJECT, types: [...PROJECT.types, bug] },
      items: [
        ...ITEMS,
        item(7, { parentId: ITEMS[0]?.id ?? null, depth: 2, typeId: BUG, title: 'Kapı kilidi' }),
      ],
    });
    const panel = await moreFilters(world);
    const types = panel.querySelector<HTMLElement>('[data-filter-section][aria-label="Type"]');
    expect(
      within(types ?? document.body)
        .getAllByRole('checkbox')
        .map((each) => each.textContent),
    ).toEqual(['Task', 'Bug']);
    await person().click(within(panel).getByRole('checkbox', { name: 'Bug' }));
    await settle();
    expect(shownRows(world)).toEqual([expect.stringContaining('Kapı kilidi') as unknown as string]);
    await leave(world);
  });
});

describe('More filters… beyond its first choices', () => {
  const NAMES = ['Ayşe', 'Barış', 'Çağla', 'Deniz', 'Ekin', 'Fatma'];
  const SIX = NAMES.map((name, at) => ({
    user: aUser(name.toLowerCase(), `00000000-0000-4000-8000-00000000f10${String(at)}`),
    role: 'member' as const,
    joinedAt: '2026-09-09T08:00:00.000Z',
    profile: NO_PROFILE,
  }));
  const withSix = { members: (): Promise<typeof SIX> => Promise.resolve(SIX) };
  const peopleOf = (panel: HTMLElement): string[] =>
    within(
      panel.querySelector<HTMLElement>('[data-filter-section][aria-label="Assignee"]') ??
        document.body,
    )
      .getAllByRole('checkbox')
      .map((each) => each.textContent.replace(/^[^\p{L}]+/u, ''));

  test('only the first four people are listed with “2 more people”, which lists the rest; a person chosen is found by their address', async () => {
    const world = await open({ over: withSix });
    const panel = await moreFilters(world);
    // Nobody first, then the first four.
    expect(peopleOf(panel)).toHaveLength(5);
    await person().click(within(panel).getByRole('button', { name: '2 more people' }));
    expect(peopleOf(panel)).toHaveLength(7);
    await person().click(within(panel).getByRole('checkbox', { name: 'Fatma' }));
    await settle();
    expect(world.here()).toContain(`assignee=${SIX[5]?.user.id ?? ''}`);
    expect(
      within(panel).getByRole('checkbox', { name: 'Fatma' }).getAttribute('aria-checked'),
    ).toBe('true');
    await leave(world);
  });

  test('a person beyond the first four who is already chosen is listed from the start', async () => {
    const world = await open({ over: withSix, path: `?assignee=${SIX[5]?.user.id ?? ''}` });
    const panel = await moreFilters(world);
    expect(peopleOf(panel)).toHaveLength(6);
    expect(
      within(panel).getByRole('checkbox', { name: 'Fatma' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(within(panel).getByRole('button', { name: '1 more person' })).toBeDefined();
    await leave(world);
  });

  describe('Labels (D-439)', () => {
    const EIGHT = Array.from({ length: 8 }, (_, at) => ({
      id: id(950 + at),
      name: `Etiket ${String(at + 1)}`,
      tone: 'neutral' as const,
    }));
    // Raf montajı wears the eighth label only: the one past the six listed first.
    const worn = ITEMS.map((each) => (each.id === id(6) ? { ...each, labelRefs: [7] } : each));
    const withEight = {
      projectSnapshot: (): Promise<ProjectSnapshot> =>
        Promise.resolve({ projectId: PROJECT.id, items: [...worn], labels: [...EIGHT] }),
    };
    const labelsOf = (panel: HTMLElement): string[] =>
      within(
        panel.querySelector<HTMLElement>('[data-filter-section][aria-label="Labels"]') ??
          document.body,
      )
        .getAllByRole('checkbox')
        .map((each) => each.textContent);

    test('six are listed with “2 more labels”, which lists the rest; one ticked keeps the items wearing it, and ticked again lets them all back', async () => {
      const world = await open({ over: withEight });
      const panel = await moreFilters(world);
      expect(labelsOf(panel)).toEqual(EIGHT.slice(0, 6).map((label) => label.name));
      await person().click(within(panel).getByRole('button', { name: '2 more labels' }));
      expect(labelsOf(panel)).toHaveLength(8);
      await person().click(within(panel).getByRole('checkbox', { name: 'Etiket 8' }));
      await settle();
      expect(world.here()).toContain(`label=${EIGHT[7]?.id ?? ''}`);
      expect(shownRows(world)).toEqual([
        expect.stringContaining('Raf montajı') as unknown as string,
      ]);
      await person().click(within(panel).getByRole('checkbox', { name: 'Etiket 8' }));
      await settle();
      expect(world.here()).not.toContain('label=');
      expect(shownRows(world).length).toBeGreaterThan(1);
      await leave(world);
    });

    test('a label beyond the first six that is already chosen is listed from the start', async () => {
      const world = await open({ over: withEight, path: `?label=${EIGHT[7]?.id ?? ''}` });
      const panel = await moreFilters(world);
      expect(labelsOf(panel)).toEqual([
        ...EIGHT.slice(0, 6).map((label) => label.name),
        'Etiket 8',
      ]);
      expect(
        within(panel).getByRole('checkbox', { name: 'Etiket 8' }).getAttribute('aria-checked'),
      ).toBe('true');
      expect(within(panel).getByRole('button', { name: '1 more label' })).toBeDefined();
      await leave(world);
    });

    test('a project with no labels has no Labels section', async () => {
      const world = await open();
      const panel = await moreFilters(world);
      expect(panel.querySelector('[data-filter-section][aria-label="Labels"]')).toBeNull();
      await leave(world);
    });
  });

  test('a priority is its bars and its word, not a capsule, as the List draws it (D-458)', async () => {
    const world = await open();
    const panel = await moreFilters(world);
    const section = must(
      panel.querySelector<HTMLElement>('[data-filter-section][aria-label="Priority"]'),
    );
    const marks = [...section.querySelectorAll<HTMLElement>('[data-priority]')];
    expect(marks.map((mark) => mark.dataset['priority'])).toEqual([
      'urgent',
      'high',
      'medium',
      'low',
    ]);
    // A capsule is a pill with words in it; the bars' own ends are round and hold none.
    expect(
      [...section.querySelectorAll('.rounded-pill')].filter((each) => each.textContent !== ''),
    ).toHaveLength(0);
    await leave(world);
  });

  test('a priority is a choice of its own, kept in the address and taken back by choosing it again', async () => {
    const world = await open();
    const panel = await moreFilters(world);
    await person().click(within(panel).getByRole('checkbox', { name: 'High' }));
    await settle();
    expect(world.here()).toContain('priority=high');
    await person().click(within(panel).getByRole('checkbox', { name: 'High' }));
    await settle();
    expect(world.here()).not.toContain('priority=');
    await leave(world);
  });

  test('↓ and ↑ walk the choices, wrapping at both ends', async () => {
    const world = await open();
    const panel = await moreFilters(world);
    const choices = [...panel.querySelectorAll<HTMLElement>('[data-filter-choice]')];
    const first = choices[0];
    const last = choices.at(-1);
    if (first === undefined || last === undefined) throw new Error('no choices');
    first.focus();
    await person().keyboard('{ArrowDown}');
    expectFocusOn(choices[1] ?? null);
    await person().keyboard('{ArrowUp}');
    expectFocusOn(first);
    await person().keyboard('{ArrowUp}');
    expectFocusOn(last);
    await person().keyboard('{ArrowDown}');
    expectFocusOn(first);
    await leave(world);
  });

  const betweenDays = async (): Promise<{ readonly world: World; readonly panel: HTMLElement }> => {
    const world = await open();
    const panel = await moreFilters(world);
    within(panel).getByRole('button', { name: 'Between…' }).focus();
    await person().keyboard('{Enter}');
    await within(panel).findByRole('button', { name: 'Due from: From' });
    expect(within(panel).getByRole('button', { name: 'Due until: Until' })).toBeDefined();
    return { world, panel };
  };

  test('Between… refuses a last day before the first in its picker, saying why, and narrows nothing', async () => {
    const { world, panel } = await betweenDays();
    await typeDay(within(panel), 'Due from', '30.11.2026');
    await settle();
    const picker = await typeDay(within(panel), 'Due until', '10.11.2026');
    expect(within(picker).getByRole('alert').textContent).toBe(
      'Read as Tuesday, November 10, 2026. The first day can’t be after the last.',
    );
    await person().keyboard('{Escape}');
    await settle();
    expect(world.here()).not.toContain('due=');
    await leave(world);
  });

  test('Clear day on one of Between…’s days, kept in the address, lets the range go and keeps both fields, the focus on the one cleared', async () => {
    const world = await open({ path: '?due=between%3A2026-11-30..2026-12-05' });
    const panel = await moreFilters(world);
    const first = within(panel).getByRole('button', { name: 'Due from: Nov 30, 2026' });
    first.focus();
    await person().keyboard('{Enter}');
    const picker = await world.view.findByRole('dialog', { name: 'Due from' });
    within(picker).getByRole('button', { name: 'Clear day' }).focus();
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).not.toContain('due=');
    expectFocusOn(within(panel).getByRole('button', { name: 'Due from: From' }));
    expect(within(panel).getByRole('button', { name: 'Due until: Dec 5, 2026' })).toBeDefined();
    expect(within(panel).getByText('Pick both days to filter by them.')).toBeDefined();
    await leave(world);
  });

  test('Between… takes both days, typed in their pickers, and says the range in its row', async () => {
    const { world, panel } = await betweenDays();
    await typeDay(within(panel), 'Due until', '5.12.2026');
    await settle();
    expect(world.here()).not.toContain('due=');
    // One day of the two filters nothing, and the panel says so.
    expect(within(panel).getByText('Pick both days to filter by them.').getAttribute('role')).toBe(
      'status',
    );
    await typeDay(within(panel), 'Due from', '30.11.2026');
    await settle();
    expect(world.here()).toContain('due=between%3A2026-11-30..2026-12-05');
    expect(within(panel).queryByText('Pick both days to filter by them.')).toBeNull();
    const row = within(panel).getByRole('button', { name: /–/, expanded: true });
    expect(row.textContent).toContain('30');
    expect(row.textContent).toContain('5');
    await leave(world);
  });
});

describe('the finished hidden, said in the summary (addendum A3)', () => {
  test('says how many finished items are hidden, and Show brings them back', async () => {
    const world = await open({ path: '?done=hide' });
    const summary = within(world.main()).getByRole('group', { name: 'Project in numbers' });
    expect(summary.textContent).toContain('1 finished hidden');
    await person().click(within(summary).getByRole('button', { name: 'Show' }));
    await settle();
    expect(world.here()).not.toContain('done=');
    expect(rowOf(world, 'Kira sözleşmesi')).toBeDefined();
    expect(
      within(world.main()).getByRole('group', { name: 'Project in numbers' }).textContent,
    ).not.toContain('finished hidden');
    await leave(world);
  });

  test('nothing is said while nothing finished is hidden', async () => {
    const world = await open({
      path: '?done=hide',
      items: ITEMS.map((each) =>
        each.state === 'done' ? { ...each, state: 'open' as const, assigneeId: IDS.me } : each,
      ),
    });
    expect(
      within(world.main()).getByRole('group', { name: 'Project in numbers' }).textContent,
    ).not.toContain('finished hidden');
    await leave(world);
  });
});
