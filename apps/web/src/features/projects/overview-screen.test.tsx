/**
 * The Overview's table as the manager meets it before the weekly meeting (design §6.5): one row a project, worst first, each
 * saying how it is going and why in words, its date, stage, lead and open items; the health counts as filters kept in the
 * address; the rows walked by the keyboard; a project the find opened marked and focused; and the same rows at a phone's width.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { MeResponse, ProjectOverview } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { healthIn } from './overview-table';
import { shortDay } from './health-words';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const id = (n: number): string =>
  `0199155c-${(0x7200 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

type Row = ProjectOverview['rows'][number];

const LEFT_THE_WORKSPACE = '00000000-0000-4000-8000-0000000000f9';

/** The server's order: late by most days over, then at risk and on track by the soonest date, then done. */
const ROWS: readonly Row[] = [
  {
    projectId: id(1),
    name: 'Yeni şube açılışı',
    leadId: IDS.alice,
    health: 'late',
    reason: { code: 'stage_overdue', stage: 'Kira ve tadilat', date: '2026-11-21', open: 5 },
    stage: 'Kira ve tadilat',
    stageDueOn: '2026-11-21',
    dueOn: '2026-12-25',
    date: '2026-11-21',
    daysOver: 9,
    openItems: 5,
    overdueItems: 1,
    totalItems: 7,
    doneItems: 2,
    finishedAt: null,
  },
  {
    projectId: id(2),
    name: 'Ofis taşıma',
    leadId: LEFT_THE_WORKSPACE,
    health: 'late',
    reason: { code: 'project_overdue', date: '2026-11-29' },
    stage: null,
    stageDueOn: null,
    dueOn: '2026-11-29',
    date: '2026-11-29',
    daysOver: 1,
    openItems: 2,
    overdueItems: 0,
    totalItems: 4,
    doneItems: 2,
    finishedAt: null,
  },
  {
    projectId: id(3),
    name: 'Yıl sonu sayımı',
    leadId: IDS.bob,
    health: 'at_risk',
    reason: { code: 'stage_due_soon', stage: 'Sayım', days: 4, open: 9 },
    stage: 'Sayım',
    stageDueOn: '2026-12-04',
    dueOn: '2026-12-30',
    date: '2026-12-04',
    daysOver: -4,
    openItems: 9,
    overdueItems: 0,
    totalItems: 11,
    doneItems: 2,
    finishedAt: null,
  },
  {
    projectId: id(4),
    name: 'Bülten',
    leadId: null,
    health: 'at_risk',
    reason: { code: 'items_overdue', count: 3, date: '2026-11-26', title: 'Depo B sayım listesi' },
    stage: null,
    stageDueOn: null,
    dueOn: null,
    date: null,
    daysOver: null,
    openItems: 6,
    overdueItems: 3,
    totalItems: 8,
    doneItems: 2,
    finishedAt: null,
  },
  {
    projectId: id(5),
    name: 'Anket',
    leadId: IDS.alice,
    health: 'on_track',
    reason: null,
    stage: 'Hazırlık',
    stageDueOn: '2026-12-21',
    dueOn: '2027-01-29',
    date: '2026-12-21',
    daysOver: -21,
    openItems: 4,
    overdueItems: 0,
    totalItems: 6,
    doneItems: 2,
    finishedAt: null,
  },
  {
    projectId: id(6),
    name: 'Boş proje',
    leadId: null,
    health: 'on_track',
    reason: null,
    stage: null,
    stageDueOn: null,
    dueOn: null,
    date: null,
    daysOver: null,
    openItems: 0,
    overdueItems: 0,
    totalItems: 0,
    doneItems: 0,
    finishedAt: null,
  },
  {
    projectId: id(7),
    name: 'Bahar kataloğu',
    leadId: IDS.bob,
    health: 'done',
    reason: { code: 'all_done' },
    stage: null,
    stageDueOn: null,
    dueOn: null,
    date: null,
    daysOver: null,
    openItems: 0,
    overdueItems: 0,
    totalItems: 46,
    doneItems: 46,
    finishedAt: '2026-11-24T14:00:00.000Z',
  },
];

const OVERVIEW: ProjectOverview = { rows: [...ROWS], noProjectCount: 3, myOpenCount: 2 };

const serving = (api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve(OVERVIEW),
    ...api,
  });

const visit = async (
  path = '/w/acme/projects',
  api: Api = serving(),
  locale?: 'tr',
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(<Outlet />, {
    path,
    api,
    ...(locale === undefined ? {} : { locale }),
  });
  await settle();
  return view;
};

type View = Awaited<ReturnType<typeof renderApp>>;

const tableOf = (view: View): HTMLElement => within(view.getByRole('main')).getByRole('table');

/** The project rows as read: each cell's words, the project's name first. */
const rowsOf = (view: View): HTMLElement[] =>
  within(tableOf(view))
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-project-row'));

/** The `n`th row, counted from the end when negative, or the test fails saying there is none. */
const nth = (rows: readonly HTMLElement[], n: number): HTMLElement => {
  const row = rows.at(n);
  if (row === undefined) throw new Error(`no row ${String(n)} of ${String(rows.length)}`);
  return row;
};

/** The row marked as the one the find opened, or the test fails. */
const openedRow = (view: View): HTMLElement =>
  nth(
    rowsOf(view).filter((each) => each.getAttribute('aria-current') === 'true'),
    0,
  );

const namesOf = (view: View): string[] =>
  rowsOf(view).map((row) => row.querySelector('[data-project-name]')?.textContent ?? '');

/** What a cell says, as heard: a face's initials and the phone's repeated line are hidden from it, and so from this. */
const heard = (cell: HTMLElement): string => {
  const copy = cell.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent.trim();
};

const cellsOf = (row: HTMLElement): string[] => within(row).getAllByRole('cell').map(heard);

const filter = (view: View, name: RegExp): HTMLElement =>
  within(
    within(view.getByRole('main')).getByRole('group', { name: /Show projects|Projeleri göster/ }),
  ).getByRole('button', { name });

describe('the table', () => {
  test('one row a project, worst first, each saying how it is going and why, with its date, stage, lead and open items', async () => {
    const view = await visit();
    const table = tableOf(view);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent.trim()),
    ).toEqual(['Project', 'Health', 'Due', 'Stage', 'Lead', 'Open', 'Why']);
    // Done is folded until asked for: the meeting reads what needs it first.
    expect(namesOf(view)).toEqual([
      'Yeni şube açılışı',
      'Ofis taşıma',
      'Yıl sonu sayımı',
      'Bülten',
      'Anket',
      'Boş proje',
    ]);
    const [late, lateByDate, soon, overdueItems, onTrack, empty] = rowsOf(view).map(cellsOf);
    expect(late?.slice(1)).toEqual([
      // The days say whose date they count from: the stage's here, beside the project's own Due.
      'Stage 9 days late',
      // The project's own due date, never the stage's that set the health: that one is beside its stage.
      'Dec 25',
      'Kira ve tadilat · due Nov 21',
      'Alice',
      '51 overdue',
      'Stage “Kira ve tadilat” was due on Nov 21',
    ]);
    expect(lateByDate?.slice(1)).toEqual([
      'Project 1 day late',
      'Nov 29',
      '—',
      'Former member',
      '2',
      'The project was due on Nov 29',
    ]);
    expect(soon?.slice(1)).toEqual([
      'Stage due in 4 days',
      'Dec 30',
      'Sayım · due Dec 4',
      'Bob',
      '9',
      'Stage “Sayım” is due in 4 days, with 9 still open',
    ]);
    expect(overdueItems?.slice(1)).toEqual([
      'No date',
      '—',
      '—',
      'No lead',
      '63 overdue',
      '3 items are past their due date',
    ]);
    expect(onTrack?.slice(1, 4)).toEqual([
      'Stage due in 21 days',
      'Jan 29',
      'Hazırlık · due Dec 21',
    ]);
    expect(onTrack?.at(-1)).toBe('—');
    expect(empty?.at(-1)).toBe('No items yet');
    // The health is a word to a screen reader, never the colour of the days alone.
    expect(
      rowsOf(view).map((row) => within(row).getByRole('img').getAttribute('aria-label')),
    ).toEqual(['Late', 'Late', 'At risk', 'At risk', 'On track', 'On track']);
    await expectNoAxeViolations(view.getByRole('main'));
  });

  test('groups are headed by their health and count; Done opens when asked and folds again', async () => {
    const view = await visit();
    const table = tableOf(view);
    const headers = within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent.trim());
    expect(headers).toEqual(['Late2', 'At risk2', 'On track2', 'Done1']);
    const done = within(table).getByRole('button', { name: /Done/ });
    expect(done.getAttribute('aria-expanded')).toBe('false');
    await person().click(done);
    expect(done.getAttribute('aria-expanded')).toBe('true');
    expect(namesOf(view).at(-1)).toBe('Bahar kataloğu');
    expect(cellsOf(nth(rowsOf(view), -1)).at(-1)).toBe('All items are done');
    await person().click(done);
    expect(namesOf(view)).not.toContain('Bahar kataloğu');
  });

  test('a project row opens its project: its name is the link, out of the Tab order, and Enter on the row follows it', async () => {
    const view = await visit();
    const [first] = rowsOf(view);
    const link = within(nth(rowsOf(view), 0)).getByRole('link');
    expect(link.getAttribute('href')).toBe(`/w/acme/projects/p/${id(1)}`);
    expect(link.tabIndex).toBe(-1);
    act(() => {
      first?.focus();
    });
    await person().keyboard('{Enter}');
    expect(view.world.history.stack.at(-1)).toBe(`/w/acme/projects/p/${id(1)}`);
  });

  test('a group closes and opens from its pill heading, saying which it is', async () => {
    const view = await visit();
    const before = rowsOf(view).length;
    const heading = view
      .getAllByRole('button')
      .find(
        (button) =>
          button.getAttribute('aria-expanded') === 'true' && /Late/.test(button.textContent),
      );
    if (heading === undefined) throw new Error('no Late heading');
    await person().click(heading);
    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(rowsOf(view).length).toBeLessThan(before);
    await person().click(heading);
    expect(rowsOf(view).length).toBe(before);
  });

  test('in Turkish: the columns, the healths, the days and the reasons are Turkish, the noun beside a count named', async () => {
    const view = await visit('/w/acme/projects', serving(), 'tr');
    const table = tableOf(view);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent.trim()),
    ).toEqual(['Proje', 'Gidişat', 'Son tarih', 'Aşama', 'Sorumlu', 'Açık', 'Neden']);
    const [late, lateByDate, soon, overdueItems, , empty] = rowsOf(view).map(cellsOf);
    expect(late?.slice(1)).toEqual([
      'Aşama 9 gün gecikti',
      '25 Ara',
      'Kira ve tadilat · son tarih 21 Kas',
      'Alice',
      '51 iş gecikti',
      '“Kira ve tadilat” aşaması 21 Kas tarihinde bitmeliydi',
    ]);
    expect(lateByDate?.at(-1)).toBe('Proje 29 Kas tarihinde bitmeliydi');
    expect(lateByDate?.[1]).toBe('Proje 1 gün gecikti');
    expect(soon?.[1]).toBe('Aşamaya 4 gün kaldı');
    expect(lateByDate?.[4]).toBe('Eski üye');
    expect(soon?.at(-1)).toBe('“Sayım” aşamasının bitmesine 4 gün var, 9 iş açık');
    expect(overdueItems?.at(-1)).toBe('3 işin son tarihi geçti');
    expect(overdueItems?.[4]).toBe('Sorumlu yok');
    expect(empty?.at(-1)).toBe('Henüz iş yok');
  });
});

describe('the health counts are the table’s filters', () => {
  test('each says its count; one chosen shows only its rows, is kept in the address, and All shows every group again', async () => {
    const view = await visit();
    const all = filter(view, /^All/);
    expect(all.getAttribute('aria-pressed')).toBe('true');
    expect(all.textContent).toContain('7');
    const late = filter(view, /^Late/);
    expect(late.textContent).toContain('2');
    await person().click(late);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?health=late');
    expect(late.getAttribute('aria-pressed')).toBe('true');
    expect(namesOf(view)).toEqual(['Yeni şube açılışı', 'Ofis taşıma']);
    // Done chosen is shown whole, never folded.
    await person().click(filter(view, /^Done/));
    await settle();
    expect(namesOf(view)).toEqual(['Bahar kataloğu']);
    await person().click(filter(view, /^All/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    expect(namesOf(view)).toHaveLength(6);
  });

  test('a health with no project says so in place of an empty table', async () => {
    const view = await visit(
      '/w/acme/projects?health=late',
      serving({
        projectOverview: () =>
          Promise.resolve({ ...OVERVIEW, rows: ROWS.filter((row) => row.health !== 'late') }),
      }),
    );
    const main = view.getByRole('main');
    expect(within(main).queryByRole('table')).toBeNull();
    expect(within(main).getByText('No project is late.')).toBeDefined();
  });

  test('the address names the health; anything else is All', () => {
    expect(healthIn('?health=late')).toBe('late');
    expect(healthIn('?health=at_risk')).toBe('at_risk');
    expect(healthIn('?health=on_track')).toBe('on_track');
    expect(healthIn('?health=done')).toBe('done');
    expect(healthIn('?health=red')).toBeNull();
    expect(healthIn('')).toBeNull();
  });
});

describe('the reason', () => {
  test('is never cut short: it wraps to as many lines as it needs, and a pointer’s tooltip is only extra', async () => {
    const view = await visit('/w/acme/projects', serving(), 'tr');
    for (const row of rowsOf(view)) {
      const why = within(row).getAllByRole('cell').at(-1);
      const clipped = why?.querySelector('.truncate, [class*="line-clamp"]') ?? null;
      expect(clipped).toBeNull();
      expect(why?.className ?? '').not.toMatch(/truncate|line-clamp|whitespace-nowrap/);
    }
  });
});

describe('a filter and a project the find opened', () => {
  test('a health chosen after the find filters the table: a project not in it is let go, one in it stays marked', async () => {
    const view = await visit(`/w/acme/projects?project=${id(3)}`);
    expect(namesOf(view)).toHaveLength(6);
    await person().click(filter(view, /^Late/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?health=late');
    expect(namesOf(view)).toEqual(['Yeni şube açılışı', 'Ofis taşıma']);
    expect(filter(view, /^Late/).getAttribute('aria-pressed')).toBe('true');
    view.unmount();

    const kept = await visit(`/w/acme/projects?project=${id(3)}`);
    await person().click(filter(kept, /^At risk/));
    await settle();
    expect(kept.world.history.stack.at(-1)).toBe(
      `/w/acme/projects?project=${id(3)}&health=at_risk`,
    );
    expect(namesOf(kept)).toEqual(['Yıl sonu sayımı', 'Bülten']);
    expect(openedRow(kept).querySelector('[data-project-name]')?.textContent).toBe(
      'Yıl sonu sayımı',
    );
    await person().click(filter(kept, /^On track/));
    await settle();
    expect(kept.world.history.stack.at(-1)).toBe('/w/acme/projects?health=on_track');
    expect(namesOf(kept)).toEqual(['Anket', 'Boş proje']);
  });

  test('an address naming a health and a project outside it is filtered: the mark never overrides the filter', async () => {
    const view = await visit(`/w/acme/projects?health=late&project=${id(3)}`);
    expect(namesOf(view)).toEqual(['Yeni şube açılışı', 'Ofis taşıma']);
    expect(filter(view, /^Late/).getAttribute('aria-pressed')).toBe('true');
    expect(rowsOf(view).some((row) => row.getAttribute('aria-current') === 'true')).toBe(false);
  });
});

describe('on a phone', () => {
  test('the reason, lead and date the hidden columns hold are the row’s second line, read by a screen reader too', async () => {
    const view = await visit();
    const line = rowsOf(view)[0]?.querySelector('[data-phone-line]');
    expect(line?.textContent).toBe(
      'Stage “Kira ve tadilat” was due on Nov 21 · Alice · due Dec 25',
    );
    // A reason that already names the project's date is not followed by it again.
    expect(rowsOf(view)[1]?.querySelector('[data-phone-line]')?.textContent).toBe(
      'The project was due on Nov 29 · Former member',
    );
    expect(line?.closest('[aria-hidden="true"]') ?? null).toBeNull();
  });
});

describe('from the keyboard', () => {
  test('one row is in the Tab order; the arrows, Home and End walk the rows, and a click opens its project', async () => {
    const view = await visit();
    const rows = rowsOf(view);
    expect(rows.filter((row) => row.tabIndex === 0)).toEqual([nth(rows, 0)]);
    act(() => {
      rows[0]?.focus();
    });
    await person().keyboard('{ArrowDown}');
    expectFocusOn(nth(rows, 1));
    await person().keyboard('{End}');
    expectFocusOn(nth(rows, -1));
    await person().keyboard('{ArrowDown}');
    expectFocusOn(nth(rows, -1));
    await person().keyboard('{Home}');
    expectFocusOn(nth(rows, 0));
    await person().keyboard('{ArrowUp}');
    expectFocusOn(nth(rows, 0));
    await person().click(nth(rows, 2));
    expect(view.world.history.stack.at(-1)).toMatch(/^\/w\/acme\/projects\/p\//);
  });
});

describe('a project the find opened', () => {
  test('is its row, marked and focused, with its reason in view; no second card repeats it', async () => {
    const view = await visit(`/w/acme/projects?project=${id(3)}`);
    const row = openedRow(view);
    expect(row.querySelector('[data-project-name]')?.textContent).toBe('Yıl sonu sayımı');
    expectFocusOn(row);
    expect(
      within(view.getByRole('main')).queryByRole('region', { name: 'Opened project' }),
    ).toBeNull();
  });

  test('a done one is shown though Done is folded', async () => {
    const view = await visit(`/w/acme/projects?project=${id(7)}`);
    const row = openedRow(view);
    expect(row.querySelector('[data-project-name]')?.textContent).toBe('Bahar kataloğu');
    expectFocusOn(row);
  });

  test('one the overview does not hold is said to be out of use, above the table', async () => {
    const view = await visit(`/w/acme/projects?project=${id(77)}`);
    const card = within(view.getByRole('main')).getByRole('region', { name: 'Opened project' });
    expect(card.textContent).toContain('This project is not in use');
    expect(rowsOf(view)).toHaveLength(6);
  });
});

describe('a due date', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  test('is the calendar day it names, west of UTC as east of it', () => {
    process.env.TZ = 'Pacific/Honolulu';
    expect(shortDay('en', '2026-11-21')).toBe('Nov 21');
    expect(shortDay('tr', '2026-12-01')).toBe('1 Ara');
    process.env.TZ = 'Pacific/Auckland';
    expect(shortDay('en', '2026-11-21')).toBe('Nov 21');
  });
});
