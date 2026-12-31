/**
 * The filter card (D-542, #2285, #2387) on a project's screen: conditions that all hold, groups with "or" between them, every change
 * applied at once and kept in the address, the focus after each, and the finished hidden said in the summary (addendum A3).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { ProjectSnapshot, WorkspaceMember } from '@purlay/types';
import { typeDay } from '../../../testing/date';
import { installDom } from '../../../testing/dom';
import { IDS, NO_PROFILE, aUser } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { addCondition, openFilterCard, valueButton, valuesOf } from '../testing/filter-card';
import { filterAddress } from './more-filters';
import {
  DOING,
  ITEMS,
  PROJECT,
  clearToasts,
  id,
  item,
  leave,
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

/** In progress, or a high priority, as the address says it. */
const EITHER = new URLSearchParams(
  Object.entries(filterAddress({ any: [{ statuses: [DOING] }, { priorities: ['high'] }] })).flatMap(
    ([name, value]) => (value === null ? [] : [[name, value]]),
  ),
).toString();

const TITLES = ['Kira sözleşmesi', 'Tadilat firması seçimi', 'Açılış daveti', 'Raf montajı'];
const shown = (world: World): string[] => {
  const rows = [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent);
  return TITLES.filter((title) => rows.some((row) => row.includes(title)));
};
const groupsOf = (card: HTMLElement): HTMLElement[] =>
  within(card)
    .getAllByRole('group')
    .filter((each) => each.hasAttribute('data-filter-group'));
const groupAt = (card: HTMLElement, at: number): HTMLElement => {
  const group = groupsOf(card)[at];
  if (group === undefined) throw new Error(`no group ${String(at)}`);
  return group;
};
const box = (values: HTMLElement, name: string | RegExp): HTMLElement =>
  within(values).getByRole('checkbox', { name });
const button = (where: HTMLElement, name: string | RegExp): HTMLElement =>
  within(where).getByRole('button', { name });

describe('the filter card', () => {
  test('opens from the Filter menu after Hide finished with one empty group, and offers what a condition can be on', async () => {
    const world = await open();
    await person().click(button(world.main(), 'Filter'));
    const entries = [
      ...(await world.view.findByRole('menu')).querySelectorAll('[role^="menuitem"]'),
    ].map((each) => each.textContent);
    expect(entries.at(-1)).toBe('More filters…');
    expect(entries.indexOf('More filters…')).toBe(entries.indexOf('Hide finished') + 1);
    await person().click(world.view.getByRole('menuitem', { name: 'More filters…' }));
    const card = await world.view.findByRole('dialog', { name: 'Filter' });
    expect(groupsOf(card).map((group) => group.getAttribute('aria-label'))).toEqual(['Conditions']);
    expect(within(card).queryByRole('button', { name: 'Add “or” group' })).toBeNull();
    expect(within(card).getByText('4 items shown')).toBeDefined();
    await person().click(button(card, 'Add condition'));
    // One type of work and no labels: neither keeps anything out, so neither is offered.
    expect((await world.view.findAllByRole('menuitem')).map((each) => each.textContent)).toEqual([
      'Status',
      'Assignee',
      'Due',
      'Start',
      'Priority',
      'Estimate',
      'Created by',
    ]);
    await leave(world);
  });

  test('a value applies at once and is kept in the address; a second condition narrows further; Clear lets both go', async () => {
    const world = await open();
    const card = await openFilterCard(world);
    const statuses = await addCondition(world, card, 'Status');
    await person().click(box(statuses, 'In progress'));
    await settle();
    expect(world.here()).toContain(`status=${DOING}`);
    expect(shown(world)).toEqual(['Tadilat firması seçimi']);
    expect(within(card).getByText('1 of 4 items shown').getAttribute('role')).toBe('status');
    await person().keyboard('{Escape}');
    const value = valueButton(card, 'Status');
    expectFocusOn(value);
    expect(value.getAttribute('aria-label')).toBe('Status: In progress');
    const people = await addCondition(world, card, 'Assignee');
    await person().click(box(people, /Nobody/));
    await settle();
    expect(world.here()).toContain('assignee=none');
    expect(shown(world)).toEqual([]);
    expect(button(world.main(), /^Filter/).textContent).toBe('Filter2');
    await person().keyboard('{Escape}');
    await person().click(button(card, 'Clear'));
    await settle();
    expect(world.here()).not.toMatch(/status=|assignee=/);
    expect(within(card).getByText('4 items shown')).toBeDefined();
    expectFocusOn(button(card, 'Add condition'));
    await leave(world);
  });

  test('an “or” group lets in what the first keeps out; its last condition removed takes it away and leaves the first as it was', async () => {
    const world = await open();
    const card = await openFilterCard(world);
    await person().click(box(await addCondition(world, card, 'Status'), 'In progress'));
    await person().keyboard('{Escape}');
    await settle();
    expect(within(card).getByText('Items that match every condition')).toBeDefined();
    const priorities = await addCondition(world, card, 'Priority', 'Add “or” group');
    // Nothing is asked in the second group yet: it lets nothing more in, and nothing less.
    expect(shown(world)).toEqual(['Tadilat firması seçimi']);
    await person().click(box(priorities, 'High'));
    await settle();
    expect(shown(world)).toEqual(['Kira sözleşmesi', 'Tadilat firması seçimi']);
    expect(world.here()).toContain('or=');
    await person().keyboard('{Escape}');
    expect(within(card).getByText('Items that match any group')).toBeDefined();
    expect(groupsOf(card).map((group) => group.getAttribute('aria-label'))).toEqual([
      'Group 1 of 2',
      'Group 2 of 2',
    ]);
    await person().click(button(groupAt(card, 1), 'Remove condition: Priority'));
    await settle();
    expect(groupsOf(card)).toHaveLength(1);
    expect(shown(world)).toEqual(['Tadilat firması seçimi']);
    expect(world.here()).toContain(`status=${DOING}`);
    expect(world.here()).not.toContain('or=');
    expectFocusOn(button(card, 'Add condition'));
    await leave(world);
  });

  test('by the keyboard alone: a condition added, its value ticked, removed, the focus always on something', async () => {
    const world = await open();
    const card = await openFilterCard(world);
    button(card, 'Add condition').focus();
    await person().keyboard('{Enter}');
    await world.view.findByRole('menuitem', { name: 'Status' });
    await person().keyboard('{Enter}');
    await settle();
    const statuses = await valuesOf(world, 'Status');
    const boxes = within(statuses).getAllByRole('checkbox');
    expectFocusOn(boxes[0] ?? null);
    await person().keyboard('{ArrowUp}');
    expectFocusOn(boxes.at(-1) ?? null);
    await person().keyboard('{ArrowDown}');
    expectFocusOn(boxes[0] ?? null);
    await person().keyboard(' ');
    await settle();
    expect(world.here()).toContain('status=');
    await person().keyboard('{Escape}');
    expect(card.isConnected).toBe(true);
    expectFocusOn(valueButton(card, 'Status'));
    await person().keyboard('{Tab}');
    expectFocusOn(button(card, 'Remove condition: Status'));
    await person().keyboard('{Enter}');
    await settle();
    expectFocusOn(button(card, 'Add condition'));
    expect(world.here()).not.toContain('status=');
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(button(world.main(), 'Filter'));
    await leave(world);
  });

  test('one of two conditions removed puts the focus on the other’s Remove', async () => {
    const world = await open({ path: `?status=${DOING}&priority=high` });
    const card = await openFilterCard(world);
    await person().click(button(card, 'Remove condition: Status'));
    await settle();
    expectFocusOn(button(card, 'Remove condition: Priority'));
    await leave(world);
  });

  test('a condition turned to another field asks nothing until a value of it is chosen', async () => {
    const world = await open({ path: `?status=${DOING}` });
    const card = await openFilterCard(world);
    await person().click(button(card, 'Status: change what it is on'));
    // What the group holds a condition on already is not offered twice.
    expect(world.view.queryByRole('menuitem', { name: 'Status' })).toBeNull();
    await person().click(await world.view.findByRole('menuitem', { name: 'Priority' }));
    await settle();
    expect(world.here()).not.toContain('status=');
    expect(within(card).getByText('4 items shown')).toBeDefined();
    await person().click(box(await valuesOf(world, 'Priority'), 'High'));
    await settle();
    expect(world.here()).toContain('priority=high');
    await leave(world);
  });

  test('conditions beside “or” groups are a group of their own, said to hold in every one', async () => {
    const world = await open({ path: `?${EITHER}&assignee=${IDS.me}` });
    const card = await openFilterCard(world);
    expect(groupsOf(card).map((group) => group.getAttribute('aria-label'))).toEqual([
      'In every group',
      'Group 1 of 2',
      'Group 2 of 2',
    ]);
    expect(valueButton(groupAt(card, 0), 'Assignee')).toBeDefined();
    await person().click(button(groupAt(card, 0), 'Remove condition: Assignee'));
    await settle();
    expect(groupsOf(card)).toHaveLength(2);
    expect(world.here()).toContain('or=');
    expect(world.here()).not.toContain('assignee=');
    expectFocusOn(button(groupAt(card, 0), 'Add condition'));
    await leave(world);
  });

  test('five groups at most, and the card says so', async () => {
    const world = await open({ path: `?status=${DOING}` });
    const card = await openFilterCard(world);
    for (const priority of ['Urgent', 'High', 'Medium', 'Low']) {
      const values = await addCondition(world, card, 'Priority', 'Add “or” group');
      await person().click(box(values, priority));
      await settle();
      await person().keyboard('{Escape}');
    }
    expect(groupsOf(card)).toHaveLength(5);
    expect(within(card).queryByRole('button', { name: 'Add “or” group' })).toBeNull();
    expect(within(card).getByText('5 groups at most')).toBeDefined();
    await leave(world);
  });

  test('Blocked only is said in the card where it holds, and can be let go there', async () => {
    const world = await open({ path: '?blocked=1' });
    const card = await openFilterCard(world);
    const blocked = box(card, 'Blocked only');
    expect(blocked.getAttribute('aria-checked')).toBe('true');
    await person().click(blocked);
    await settle();
    expect(world.here()).not.toContain('blocked=');
    expect(box(card, 'Blocked only').getAttribute('aria-checked')).toBe('false');
    await leave(world);
  });
});

describe('a condition’s values', () => {
  test('Due says each range’s days, closes on one, and Before… and No date are choices of its own', async () => {
    const world = await open();
    const card = await openFilterCard(world);
    const due = await addCondition(world, card, 'Due');
    expect(
      within(due)
        .getAllByRole('radio')
        .map((each) => each.textContent.replace(/\d.*|[A-Z][a-z]{2} \d.*/, '')),
    ).toEqual([
      'Past',
      'Today',
      'This week',
      'Next week',
      'This month',
      'Before…',
      'Date range…',
      'No date',
    ]);
    await person().click(within(due).getByRole('radio', { name: /^This month/ }));
    await settle();
    expect(world.here()).toContain('due=range%3Athis_month');
    expect(world.view.queryByRole('dialog', { name: 'Due' })).toBeNull();
    await person().click(valueButton(card, 'Due'));
    await person().click(
      within(await valuesOf(world, 'Due')).getByRole('radio', { name: 'No date' }),
    );
    await settle();
    expect(world.here()).toContain('due=none');
    expect(world.view.queryByRole('dialog', { name: 'Due' })).toBeNull();
    expect(valueButton(card, 'Due').textContent).toBe('No date');
    await person().click(valueButton(card, 'Due'));
    await person().click(
      within(await valuesOf(world, 'Due')).getByRole('radio', { name: 'Before…' }),
    );
    const days = await valuesOf(world, 'Due');
    await typeDay(within(days), 'Due before', '22.11.2026');
    await settle();
    expect(world.here()).toContain('due=before%3A2026-11-22');
    expect(shown(world)).toEqual(['Raf montajı']);
    // The picker closed on its own, the values and the card under it still open.
    expect(days.isConnected).toBe(true);
    expect(card.isConnected).toBe(true);
    await leave(world);
  });

  test('a date range takes both days, says so while it has one, and lets go once a day is cleared', async () => {
    const world = await open();
    const card = await openFilterCard(world);
    const due = await addCondition(world, card, 'Due');
    await person().click(within(due).getByRole('radio', { name: 'Date range…' }));
    await typeDay(within(due), 'Due until', '5.12.2026');
    await settle();
    expect(world.here()).not.toContain('due=');
    expect(within(due).getByText('Pick both days to filter by them.').getAttribute('role')).toBe(
      'status',
    );
    const refused = await typeDay(within(due), 'Due from', '30.12.2026');
    expect(within(refused).getByRole('alert').textContent).toContain(
      'The first day can’t be after the last.',
    );
    await person().keyboard('{Escape}');
    await typeDay(within(due), 'Due from', '30.11.2026');
    await settle();
    expect(world.here()).toContain('due=between%3A2026-11-30..2026-12-05');
    expect(within(due).queryByText('Pick both days to filter by them.')).toBeNull();
    await person().click(button(due, /^Due from: /));
    const picker = await world.view.findByRole('dialog', { name: 'Due from' });
    await person().click(button(picker, 'Clear day'));
    await settle();
    expect(world.here()).not.toContain('due=');
    expect(button(due, 'Due until: Dec 5, 2026')).toBeDefined();
    await leave(world);
  });

  test('an estimate is typed as the item panel takes it; one that cannot be read says why and filters nothing', async () => {
    const world = await open({
      items: ITEMS.map((each) => (each.id === id(6) ? { ...each, estimateMinutes: 90 } : each)),
    });
    const card = await openFilterCard(world);
    const estimate = await addCondition(world, card, 'Estimate');
    const least = within(estimate).getByRole('textbox', { name: 'Estimate: at least' });
    fireEvent.change(least, { target: { value: '1h' } });
    await settle();
    expect(shown(world)).toEqual(['Raf montajı']);
    fireEvent.change(least, { target: { value: 'bir saat' } });
    await settle();
    expect(within(estimate).getByRole('alert')).toBeDefined();
    expect(least.getAttribute('aria-invalid')).toBe('true');
    expect(within(card).getByText('4 items shown')).toBeDefined();
    // Enter keeps what cannot be read open to be put right, and closes on what can.
    fireEvent.keyDown(least, { key: 'Enter' });
    expect(estimate.isConnected).toBe(true);
    fireEvent.change(least, { target: { value: '1h' } });
    fireEvent.keyDown(least, { key: 'Enter' });
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Estimate' })).toBeNull();
    expect(shown(world)).toEqual(['Raf montajı']);
    await person().click(valueButton(card, 'Estimate'));
    await person().click(box(await valuesOf(world, 'Estimate'), 'No estimate'));
    await settle();
    expect(shown(world)).not.toContain('Raf montajı');
    await leave(world);
  });

  test('two names are said and the rest counted; the accessible name says what is shown, its description all of them', async () => {
    const world = await open({ path: '?priority=urgent,high,low' });
    const card = await openFilterCard(world);
    const value = valueButton(card, 'Priority');
    expect(value.querySelector('[hidden]')?.textContent).toBe('Urgent, High, and Low');
    expect(value.textContent).toStartWith('Urgent, High +1');
    expect(value.getAttribute('aria-describedby')).toBe(value.querySelector('[hidden]')?.id ?? '');
    expect(value.getAttribute('aria-label')).toBe('Priority: Urgent, High +1');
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
    const card = await openFilterCard(world);
    const types = await addCondition(world, card, 'Type');
    expect(
      within(types)
        .getAllByRole('checkbox')
        .map((each) => each.textContent),
    ).toEqual(['Task', 'Bug']);
    await leave(world);
  });

  test('a long list gets a field that finds by name, capitals and marks aside, and says when nothing has it', async () => {
    const people: WorkspaceMember[] = Array.from({ length: 9 }, (_, at) => ({
      user: aUser(
        ['Ayşe', 'Barış', 'Çağla', 'Deniz', 'Ekin', 'Fatma', 'Gül', 'Işıl', 'İpek'][at] ?? 'x',
        `00000000-0000-4000-8000-00000000f10${String(at)}`,
      ),
      role: 'member',
      joinedAt: '2026-09-09T08:00:00.000Z',
      profile: NO_PROFILE,
    }));
    const world = await open({ over: { members: () => Promise.resolve(people) } });
    const card = await openFilterCard(world);
    const values = await addCondition(world, card, 'Assignee');
    const find = within(values).getByRole('textbox', { name: 'Find' });
    expectFocusOn(find);
    fireEvent.change(find, { target: { value: 'cagla' } });
    expect(within(values).getAllByRole('checkbox')).toHaveLength(1);
    await person().keyboard('{ArrowDown}');
    expectFocusOn(within(values).getByRole('checkbox'));
    fireEvent.change(find, { target: { value: 'zzz' } });
    expect(within(values).getByRole('status').textContent).toBe('Nothing by that name');
    await leave(world);
  });

  describe('labels (D-439) and makers', () => {
    const LABELS = [
      { id: id(950), name: 'Acil', tone: 'red' as const },
      { id: id(951), name: 'Depo', tone: 'neutral' as const },
    ];
    const worn = ITEMS.map((each) =>
      each.id === id(6)
        ? { ...each, labelRefs: [1] }
        : each.id === id(5)
          ? { ...each, createdBy: null }
          : each,
    );
    const over = {
      projectSnapshot: (): Promise<ProjectSnapshot> =>
        Promise.resolve({ projectId: PROJECT.id, items: [...worn], labels: LABELS }),
    };

    test('a label keeps the items wearing it, No label the ones wearing none', async () => {
      const world = await open({ over, items: worn });
      const card = await openFilterCard(world);
      const labels = await addCondition(world, card, 'Labels');
      await person().click(box(labels, 'Depo'));
      await settle();
      expect(shown(world)).toEqual(['Raf montajı']);
      await person().click(box(labels, 'Depo'));
      await person().click(box(labels, 'No label'));
      await settle();
      expect(shown(world)).not.toContain('Raf montajı');
      expect(shown(world).length).toBeGreaterThan(0);
      await leave(world);
    });

    test('Deleted account is a maker to choose only where one made an item here', async () => {
      const world = await open({ over, items: worn });
      const card = await openFilterCard(world);
      const makers = await addCondition(world, card, 'Created by');
      await person().click(box(makers, 'Deleted account'));
      await settle();
      // Tadilat firması seçimi is above it, and kept as every parent is.
      expect(shown(world)).toEqual(['Tadilat firması seçimi', 'Açılış daveti']);
      await leave(world);
      const other = await open();
      const plain = await addCondition(other, await openFilterCard(other), 'Created by');
      expect(within(plain).queryByRole('checkbox', { name: 'Deleted account' })).toBeNull();
      await leave(other);
    });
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
