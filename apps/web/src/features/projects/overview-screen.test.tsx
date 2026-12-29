/**
 * The Overview's table as the manager meets it before the weekly meeting (design §6.5): one row a project, worst first, each
 * saying how it is going and why in words, its date, stage, lead and open items; the health counts as filters kept in the
 * address; the rows walked by the keyboard; a project the find opened marked and focused; and the same rows at a phone's width.
 */
import { groupNameOf } from '../../testing/group-name';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type {
  MeResponse,
  OverviewBlocker,
  ProjectDashboard,
  ProjectOverview,
  WorkItem,
} from '@purlay/types';
import { ApiError } from '../../data/errors';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { healthIn } from './overview-filter';
import { shortDay } from './health-words';
import { ITEM_VIEWS } from './views/item-views';
import { preloadView } from './views/view-chunks';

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
    containerItems: 0,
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
    containerItems: 0,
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
    containerItems: 0,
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
    containerItems: 0,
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
    containerItems: 0,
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
    containerItems: 0,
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
    containerItems: 0,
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

/** The view the person chose last on this device: these tests read the table, the dashboard's own tests the default. */
const VIEW_KEY = 'purlay.projects.overview.view';

const visit = async (
  path = '/w/acme/projects',
  api: Api = serving(),
  locale?: 'tr',
  view: 'table' | 'dashboard' = 'table',
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  // What the Overview opens are chunks of their own: read before the render, so a cold run (CI's, every file a fresh
  // transpile) does not find the opened item or project still loading when the test looks (as #1810, #1707).
  await Promise.all([
    import('./opened-item'),
    import('./opened-project'),
    preloadView(ITEM_VIEWS[0]),
  ]);
  const rendered = await renderApp(<Outlet />, {
    path,
    api,
    ...(locale === undefined ? {} : { locale }),
  });
  await settle();
  // The Table is drawn in the dashboard's frame: the first visit waits for both chunks.
  for (let turn = 0; turn < 20 && rendered.container.querySelector('.work-dash') === null; turn++)
    await settle();
  await settle();
  return rendered;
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

afterEach(() => {
  // A person's columns and density are theirs on this device: each test starts from the defaults.
  for (const key of Object.keys(localStorage))
    if (key.startsWith('purlay.projects.overview.columns.') || key === 'purlay.projects.density')
      localStorage.removeItem(key);
});

describe('the table', () => {
  test('one row a project, worst first, each saying how it is going and why, with its date, stage, lead and open items', async () => {
    const view = await visit();
    const table = tableOf(view);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent.trim()),
    ).toEqual(['Project', 'Progress', 'Health and why', 'Lead', 'Due']);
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
    // The project's name, and its current stage under it.
    expect(late?.[0]).toBe('Yeni şube açılışıStage: Kira ve tadilat');
    expect(lateByDate?.[0]).toBe('Ofis taşımaNo stages yet');
    // How far its work has come: done of all, and the share.
    expect(late?.[1]).toBe('2 of 729%');
    expect(empty?.[1]).toBe('no items');
    // The health in words, then its days or items where the group's word does not say them, then the reason: never the
    // colour alone, and never the group's own word again on a row.
    expect([late, lateByDate, soon, overdueItems, onTrack, empty].map((row) => row?.[2])).toEqual([
      'Late: Stage 9 days lateStage “Kira ve tadilat” was due on Nov 21 with 5 items open',
      'Late: Project 1 day lateThe project was due on Nov 29 and 2 items are still open',
      'At risk: Stage due in 4 daysStage “Sayım” is due on Dec 4 with 9 items open',
      'At risk: 3 items overdue“Depo B sayım listesi” was due on Nov 26',
      'On track: Next stage, “Hazırlık”, is due on Dec 21',
      'No work yet: No items yetAdd the first item to see how this project is going',
    ]);
    // The project's own due date, with how far it is from today under it; none, a dash.
    expect(late?.[4]).toMatch(/^Dec 25(in \d+ days?|today|\d+ days? ago)$/);
    expect(overdueItems?.[4]).toBe('—');
    // The lead is the face's name to a screen reader: once, at every width.
    expect(
      rowsOf(view).map((row) => within(row).queryByRole('img')?.getAttribute('aria-label') ?? null),
    ).toEqual(['Alice', null, 'Bob', null, 'Alice', null]);
    expect([lateByDate, overdueItems].map((row) => row?.[3])).toEqual(['Former member', 'No lead']);
    await expectNoAxeViolations(view.getByRole('main'));
  });

  test('Open items is a column a person can show, kept for them; Compact rows drop the second lines', async () => {
    const view = await visit();
    await person().click(view.getByRole('button', { name: 'Columns' }));
    expect(groupNameOf(view.getByRole('menuitemcheckbox', { name: 'Open items' }))).toBe(
      'Columns to show',
    );
    await person().click(view.getByRole('menuitemcheckbox', { name: 'Open items' }));
    await person().keyboard('{Escape}');
    const [late, lateByDate, , , , empty] = rowsOf(view).map(cellsOf);
    // The open items, and how many of them are overdue (or that there are none).
    expect([late, lateByDate, empty].map((row) => row?.[5])).toEqual([
      '51 overdue',
      '2',
      '0no items',
    ]);
    const kept = Object.keys(localStorage).find((key) =>
      key.startsWith('purlay.projects.overview.columns.'),
    );
    expect(JSON.parse(localStorage.getItem(kept ?? '') ?? '[]')).toContain('open');
    await person().click(view.getByRole('button', { name: 'Compact rows' }));
    expect(cellsOf(nth(rowsOf(view), 0))[0]).toBe('Yeni şube açılışı');
    await person().click(view.getByRole('button', { name: 'Comfortable rows' }));
  });

  test('groups are headed by their health and count; Done opens when asked and folds again', async () => {
    const view = await visit();
    const table = tableOf(view);
    const headers = within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.textContent.trim());
    // Each heading says its health and count, then what the group asks of the reader and how far its work has come.
    expect(headers).toEqual([
      'Late2A stage or the project is past its date: decide what moves first.40% done on average',
      'At risk2Due within a week, or items are overdue: check before it slips.22% done on average',
      'On track1Nothing here needs a decision this week.33% done on average',
      'No work yet1No items yet: add the first to see how it is going.',
      'Done1Every item done.100% done on average',
    ]);
    // A finished project says when, and how its finish met its due date.
    const done = within(table).getByRole('button', { name: /Done/ });
    expect(done.getAttribute('aria-expanded')).toBe('false');
    await person().click(done);
    expect(done.getAttribute('aria-expanded')).toBe('true');
    expect(namesOf(view).at(-1)).toBe('Bahar kataloğu');
    expect(cellsOf(nth(rowsOf(view), -1)).at(2)).toMatch(
      /^Done: Finished Nov 24All 46 items done$/,
    );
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
          button.getAttribute('aria-expanded') === 'true' && button.textContent.includes('Late'),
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
    ).toEqual(['Proje', 'İlerleme', 'Gidişat ve neden', 'Proje sorumlusu', 'Son tarih']);
    const [late, lateByDate, soon, overdueItems, onTrack, empty] = rowsOf(view).map(cellsOf);
    expect(late?.[0]).toBe('Yeni şube açılışıAşama: Kira ve tadilat');
    expect(late?.[1]).toBe('7 işten 2%29');
    expect(late?.[2]).toBe(
      'Gecikmiş: Aşama 9 gün gecikti“Kira ve tadilat” aşaması 21 Kas tarihinde bitmeliydi, 5 iş hâlâ açık',
    );
    expect(lateByDate?.[2]).toBe(
      'Gecikmiş: Proje 1 gün gectiProje 29 Kas tarihinde bitmeliydi, 2 iş hâlâ açık'.replace(
        'gecti',
        'gecikti',
      ),
    );
    expect(lateByDate?.[3]).toBe('Eski üye');
    expect(soon?.[2]).toBe(
      'Riskte: Aşamaya 4 gün kaldı“Sayım” aşaması 4 Ara tarihinde bitiyor, 9 iş açık',
    );
    expect(overdueItems?.[2]).toBe(
      'Riskte: 3 iş gecikmiş“Depo B sayım listesi” 26 Kas tarihinde bitmeliydi',
    );
    expect(overdueItems?.[3]).toBe('Sorumlu yok');
    expect(onTrack?.[2]).toBe('Yolunda: Sıradaki aşama “Hazırlık”, 21 Ara tarihinde bitiyor');
    expect(empty?.[1]).toBe('iş yok');
    expect(empty?.[2]).toBe(
      'Henüz iş yok: Henüz iş yokProjenin nasıl gittiğini görmek için ilk işi ekleyin',
    );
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

  test('a project with no work yet is not counted or filtered as On track: it is a group of its own after it', async () => {
    const view = await visit();
    expect(filter(view, /^All/).textContent).toContain('7');
    expect(filter(view, /^On track/).textContent).toContain('1');
    await person().click(filter(view, /^On track/));
    await settle();
    expect(namesOf(view)).toEqual(['Anket']);
    // Its own tab, so the tabs add up to All and every project is a tab away (G0a).
    const tabs = ['Late', 'At risk', 'On track', 'No work yet', 'Done'].map((name) =>
      Number(/\d+$/.exec(filter(view, new RegExp(`^${name}`)).textContent)?.[0]),
    );
    expect(tabs.reduce((sum, count) => sum + count, 0)).toBe(7);
    await person().click(filter(view, /^No work yet/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?health=empty');
    expect(namesOf(view)).toHaveLength(tabs[3] ?? 0);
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
    expect(healthIn('?health=empty')).toBe('empty');
    expect(healthIn('?health=red')).toBeNull();
    expect(healthIn('')).toBeNull();
  });
});

describe('the reason', () => {
  test('is two lines at most, as the approved design draws it; the whole of it is its tooltip and is heard whole', async () => {
    const view = await visit('/w/acme/projects', serving(), 'tr');
    for (const row of rowsOf(view)) {
      const why = row.ownerDocument.getElementById(row.getAttribute('aria-describedby') ?? '');
      expect(why?.className ?? '').toContain('line-clamp-2');
      expect(why?.getAttribute('title')).toBe(why?.textContent ?? null);
    }
  });

  test('is reached whole without a pointer: the row’s description, and unclamped while the row has the keyboard’s focus', async () => {
    const view = await visit();
    for (const row of rowsOf(view)) {
      // In the Health and why column, under the health's words.
      const why = within(row).getAllByRole('cell').at(2)?.querySelector('[title]');
      const described = row.getAttribute('aria-describedby');
      expect(described).not.toBeNull();
      const description = view.container.ownerDocument.getElementById(described ?? '');
      expect(description?.isSameNode(why ?? null)).toBe(true);
      expect(row.className).toContain('group');
      expect(why?.className ?? '').toContain('group-focus-visible:line-clamp-none');
    }
  });
});

describe('the lead', () => {
  test('is named from what the overview tells when the members list leaves them out, as a guest’s does', async () => {
    const lead = { id: id(90), username: 'ayse', displayName: 'Ayşe Yılmaz', avatarUrl: null };
    const [first] = ROWS;
    if (first === undefined) throw new Error('no row');
    const view = await visit(
      '/w/acme/projects',
      serving({
        projectOverview: () =>
          Promise.resolve({
            ...OVERVIEW,
            rows: [{ ...first, leadId: lead.id }],
            people: [lead],
          }),
      }),
    );
    const [row] = rowsOf(view);
    expect(
      within(row ?? document.body)
        .getByRole('img')
        .getAttribute('aria-label'),
    ).toBe('Ayşe Yılmaz');
    expect(cellsOf(row ?? document.body)[3]).not.toBe('Former member');
  });
});

/** The dashboard's counts, which alone know a project's Type: Yeni şube açılışı and Yıl sonu sayımı are Staged delivery. */
const DASHBOARD: ProjectDashboard = {
  today: '2026-11-30',
  zone: 'UTC',
  window: { from: '2026-09-07', since: '2026-11-24', dueTo: '2026-11-30' },
  people: [],
  projects: ROWS.map((row) => ({
    projectId: row.projectId,
    templateName: null,
    templateId: row.projectId === id(1) || row.projectId === id(3) ? 'staged-delivery' : null,
    finished: [],
    created: [],
    due: [],
    noDue: 0,
    status: { todo: 0, doing: 0, review: 0 },
    overdue: [],
    stages: [],
    next: null,
    lateForStage: { count: 0, first: null },
  })),
};

/** The head's line, one in both views (spec v1.7 §6): what is counted and the filters named, before the week. */
const headLineOf = (view: View): string =>
  (view.container.querySelector('.work-dash-head [data-d~="sub"]')?.textContent ?? '').split(
    '.',
  )[0] ?? '';

/** The Table's line under its tabs (spec v1.7 §3): how many are shown, the filters as chips, and the order (the phone's menu aside). */
const tableLineOf = (view: View): string => {
  const line = view.container.querySelector('[data-d~="tline"]')?.cloneNode(true);
  if (!(line instanceof HTMLElement)) return '';
  line.querySelector('[data-d~="sortsel"]')?.remove();
  return line.textContent;
};

describe('the dashboard’s Lead and Type filters, kept in the address', () => {
  test('a lead lists only their projects, and the line and the All count say so', async () => {
    const view = await visit(`/w/acme/projects?view=table&lead=${IDS.alice}`);
    expect(namesOf(view)).toEqual(['Yeni şube açılışı', 'Anket']);
    expect(filter(view, /^All/).textContent).toContain('2');
    expect(headLineOf(view)).toBe('2 of 6 active projects, led by Alice');
    expect(tableLineOf(view)).toBe(
      'Showing 2 of 7 projectsLead AliceClear filtersSorted by Health, worst first, grouped',
    );
  });

  test('a health chosen on top of a lead keeps the lead in the address and narrows within it', async () => {
    const view = await visit(`/w/acme/projects?view=table&lead=${IDS.alice}`);
    await person().click(filter(view, /^Late/));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects?view=table&lead=${IDS.alice}&health=late`,
    );
    expect(namesOf(view)).toEqual(['Yeni şube açılışı']);
    expect(headLineOf(view)).toBe('1 of 6 active projects, led by Alice, late only');
    expect(tableLineOf(view)).toContain('Showing 1 of 7 projects');
  });

  test('a type lists only its projects, read from the dashboard’s counts', async () => {
    const view = await visit(
      '/w/acme/projects?view=table&type=staged-delivery',
      serving({ projectDashboard: () => Promise.resolve(DASHBOARD) }),
    );
    expect(namesOf(view)).toEqual(['Yeni şube açılışı', 'Yıl sonu sayımı']);
    expect(headLineOf(view)).toBe('2 of 6 active projects, type Staged delivery');
    expect(tableLineOf(view)).toContain('Showing 2 of 7 projectsType Staged delivery');
  });

  test('in Turkish the line names the filters in Turkish', async () => {
    const view = await visit(
      `/w/acme/projects?view=table&lead=${IDS.alice}&type=staged-delivery`,
      serving({ projectDashboard: () => Promise.resolve(DASHBOARD) }),
      'tr',
    );
    expect(namesOf(view)).toEqual(['Yeni şube açılışı']);
    expect(headLineOf(view)).toBe('6 etkin projeden 1, sorumlusu Alice, türü Aşamalı teslim');
    expect(tableLineOf(view)).toBe(
      '7 projeden 1 gösteriliyorProje sorumlusu AliceTür Aşamalı teslimFiltreleri temizleSıralama: Gidişat, en kötüsü önce, gruplu',
    );
  });

  test('with the counts failed the type cannot narrow: every project is listed and the line does not claim it', async () => {
    const view = await visit(
      '/w/acme/projects?view=table&type=staged-delivery',
      serving({ projectDashboard: () => Promise.reject(new Error('down')) }),
    );
    expect(namesOf(view)).toHaveLength(6);
    expect(headLineOf(view)).not.toContain('Staged delivery');
  });

  test('a lead with no project: the no-match card takes the tabs’ and the table’s place, and says the table is empty on purpose', async () => {
    const view = await visit(`/w/acme/projects?view=table&lead=${LEFT_THE_WORKSPACE}x`);
    const main = within(view.getByRole('main'));
    expect(main.queryByRole('table')).toBeNull();
    expect(main.queryByRole('tab', { name: /^All/ })).toBeNull();
    expect(view.container.querySelector('[data-d~="tline"]')).toBeNull();
    expect(main.getByRole('heading', { name: 'No project matches these filters' })).toBeDefined();
    expect(view.container.querySelector('[data-d~="nomatch"] p')?.textContent).toBe(
      'Nothing is hidden by mistake: no active project meets every filter at once. The table is empty rather than showing the wrong projects.',
    );
  });

  test('while a Type waits on the counts the Table shows its skeleton, never a card that gains a chip a moment later', async () => {
    const view = await visit(
      `/w/acme/projects?view=table&lead=${LEFT_THE_WORKSPACE}x&type=software-team`,
      serving({ projectDashboard: () => new Promise<never>(() => undefined) }),
    );
    expect(view.container.querySelector('[data-d~="nomatch"]')).toBeNull();
    expect(within(view.getByRole('main')).queryByRole('table')).toBeNull();
  });

  test('in Turkish the Table’s card names the lead, her projects and the Type none of them has', async () => {
    const view = await visit(
      `/w/acme/projects?view=table&lead=${IDS.alice}&type=software-team`,
      serving({ projectDashboard: () => Promise.resolve(DASHBOARD) }),
      'tr',
    );
    const card = view.container.querySelector('[data-d~="nomatch"]');
    expect(card?.querySelector('h2')?.textContent).toBe('Bu filtrelere uyan proje yok');
    expect(card?.querySelector('p')?.textContent).toMatch(
      /^Alice, \d+ etkin projenin sorumlusu; hiçbirinin türü Yazılım ekibi değil\. Tablo yanlış projeleri göstermek yerine boş kalıyor\.$/,
    );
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
    // A project with no work yet is not on track: it is a group of its own, under All only.
    expect(namesOf(kept)).toEqual(['Anket']);
  });

  test('an address naming a health and a project outside it is filtered: the mark never overrides the filter', async () => {
    const view = await visit(`/w/acme/projects?health=late&project=${id(3)}`);
    expect(namesOf(view)).toEqual(['Yeni şube açılışı', 'Ofis taşıma']);
    expect(filter(view, /^Late/).getAttribute('aria-pressed')).toBe('true');
    expect(rowsOf(view).some((row) => row.getAttribute('aria-current') === 'true')).toBe(false);
  });
});

describe('on a phone', () => {
  test('each project is a card: its name and health, its reason, then its due date, lead and open items', async () => {
    const view = await visit();
    const cards = view.container.querySelectorAll('[data-project-card]');
    expect(cards.length).toBe(6);
    const first = cards[0];
    expect(first?.getAttribute('href')).toBe(`/w/acme/projects/p/${id(1)}`);
    expect(first?.textContent).toBe(
      'Yeni şube açılışıLate: Stage 9 days lateStage “Kira ve tadilat” was due on Nov 21 with 5 items openDue Dec 25AL5 open · 1 overdue'.replace(
        'AL',
        'ALAlice',
      ),
    );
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

describe('an item a link opened on the Overview', () => {
  const ITEM = '0199155c-7101-7b7f-8c11-2a4d3f9e1b70';
  const anItem = (projectId: string | null): WorkItem => ({
    id: ITEM,
    rank: projectId === null ? null : 'V',
    title: 'Depo B sayım listesi',
    body: '',
    bodyFormat: 'plain',
    state: 'open',
    assigneeId: null,
    createdBy: IDS.alice,
    createdAt: '2026-11-09T11:00:00.000Z',
    updatedAt: '2026-11-09T11:00:00.000Z',
    updatedBy: IDS.alice,
    projectId,
    typeId: null,
    statusId: null,
    parentId: null,
    number: projectId === null ? null : 4,
    priority: 'none',
    commentCount: 0,
    depth: 1,
    startsOn: null,
    dueOn: null,
    estimateMinutes: null,
    remainingMinutes: null,
    completedAt: null,
  });
  const openedItem = (view: View): HTMLElement =>
    within(view.getByRole('main')).getByRole('region', { name: /Opened item/ });

  test('is shown above the table with the project it is in, whose row is marked; Close goes back to the Overview', async () => {
    const view = await visit(
      `/w/acme/projects?item=${ITEM}`,
      serving({ workItem: () => Promise.resolve(anItem(id(3))) }),
    );
    await settle();
    const section = openedItem(view);
    expect(section.textContent).toContain('Depo B sayım listesi');
    expect(section.textContent).toContain('Yıl sonu sayımı');
    // Its project's row is marked as the one the find opened would be.
    expect(openedRow(view).querySelector('[data-project-name]')?.textContent).toBe(
      'Yıl sonu sayımı',
    );
    await person().click(within(section).getByRole('button', { name: 'Close' }));
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    expect(
      within(view.getByRole('main')).queryByRole('region', { name: /Opened item/ }),
    ).toBeNull();
  });

  /** The item opened and read once, then read again and answered `failure`. */
  const readAgain = async (failure: ApiError): Promise<HTMLElement> => {
    let failing = false;
    const view = await visit(
      `/w/acme/projects?item=${ITEM}`,
      serving({
        workItem: () => (failing ? Promise.reject(failure) : Promise.resolve(anItem(id(3)))),
      }),
    );
    await settle();
    expect(openedItem(view).textContent).toContain('Depo B sayım listesi');
    failing = true;
    await act(() => view.world.client.refetchQueries({ queryKey: ['work-items'] }));
    await settle();
    return openedItem(view);
  };

  test.each([
    [0, 'NETWORK'],
    [429, 'RATE_LIMITED'],
    [503, 'DATABASE_UNAVAILABLE'],
    [504, 'REQUEST_TIMEOUT'],
  ] as const)('a later read answered %i %s leaves it where it is', async (status, code) => {
    const section = await readAgain(new ApiError(status, code, 'x'));
    expect(section.textContent).toContain('Depo B sayım listesi');
    expect(within(section).queryByRole('alert')).toBeNull();
  });

  test.each([
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'WORK_ITEM_NOT_FOUND'],
    [410, 'MALFORMED'],
  ] as const)('a later read refused with %i %s takes it away', async (status, code) => {
    const section = await readAgain(new ApiError(status, code, 'x'));
    expect(section.textContent).not.toContain('Depo B sayım listesi');
  });

  test('with no project in use, a project the find opened is still said, above the empty state', async () => {
    const view = await visit(
      `/w/acme/projects?project=${id(77)}`,
      serving({
        projectOverview: () => Promise.resolve({ ...OVERVIEW, rows: [], people: [] }),
      }),
    );
    const card = within(view.getByRole('main')).getByRole('region', { name: 'Opened project' });
    expect(card.textContent).toContain('This project is not in use');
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

describe('the Table’s order and its line (spec v1.7 §3)', () => {
  const headerOf = (view: View, name: string): HTMLElement => {
    const header = within(tableOf(view))
      .getAllByRole('columnheader')
      .find((cell) => cell.textContent.trim() === name);
    if (header === undefined) throw new Error(`no header ${name}`);
    return header;
  };
  const pause = async (): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    await settle();
  };

  test('by default it is grouped by health, worst first; Progress does not sort', async () => {
    const view = await visit();
    expect(headerOf(view, 'Health and why').getAttribute('aria-sort')).toBe('other');
    expect(headerOf(view, 'Project').getAttribute('aria-sort')).toBe('none');
    expect(headerOf(view, 'Progress').hasAttribute('aria-sort')).toBe(false);
    expect(tableLineOf(view)).toBe('7 projectsSorted by Health, worst first, grouped');
  });

  test('a header sorts flat, each row saying its health; pressed again it reverses; Group by health goes back', async () => {
    const view = await visit();
    await person().click(
      within(headerOf(view, 'Due')).getByRole('button', {
        name: 'Due. Sort: Due date, soonest first',
      }),
    );
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?sort=due&dir=asc');
    expect(headerOf(view, 'Due').getAttribute('aria-sort')).toBe('ascending');
    expect(headerOf(view, 'Health and why').getAttribute('aria-sort')).toBe('none');
    // Flat: no group headings, done listed too, no date last.
    expect(namesOf(view)).toEqual([
      'Ofis taşıma',
      'Yeni şube açılışı',
      'Yıl sonu sayımı',
      'Anket',
      'Bülten',
      'Boş proje',
      'Bahar kataloğu',
    ]);
    expect(within(tableOf(view)).queryAllByRole('rowheader')).toHaveLength(0);
    const anket = rowsOf(view).find((row) => row.textContent.includes('Anket'));
    expect(anket === undefined ? '' : cellsOf(anket)[2]).toMatch(/^On track: On track/);
    expect(tableLineOf(view)).toBe('7 projectsSorted by Due date, soonest firstGroup by health');

    await person().click(
      within(headerOf(view, 'Due')).getByRole('button', {
        name: 'Due. Sort: Due date, latest first',
      }),
    );
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?sort=due&dir=desc');
    expect(headerOf(view, 'Due').getAttribute('aria-sort')).toBe('descending');
    // Reversed exactly, as the design: the projects with no date come first, worst health first among them.
    expect(namesOf(view)[0]).toBe('Bülten');

    await person().click(view.getByRole('button', { name: 'Group by health' }));
    await pause();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    expect(headerOf(view, 'Health and why').getAttribute('aria-sort')).toBe('other');
    // The link goes with the press, so the keyboard's place is the Health header.
    expectFocusOn(within(headerOf(view, 'Health and why')).getByRole('button'));
  });

  test('the phone’s menu offers the same ten orders and keeps the choice in the address', async () => {
    const view = await visit();
    const menu = within(view.getByRole('main')).getByRole('combobox', {
      name: 'Sort the projects',
    });
    expect(within(menu).getAllByRole('option')).toHaveLength(10);
    await person().selectOptions(menu, 'lead:desc');
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?sort=lead&dir=desc');
  });

  test('No lead lists the projects nobody leads, says so, and its chip takes it away', async () => {
    const view = await visit('/w/acme/projects?view=table&lead=none');
    expect(namesOf(view)).toEqual(['Bülten', 'Boş proje']);
    expect(headLineOf(view)).toBe('2 of 6 active projects, with no lead');
    expect(tableLineOf(view)).toBe(
      'Showing 2 of 7 projectsLead No leadClear filtersSorted by Health, worst first, grouped',
    );
    await person().click(view.getByRole('button', { name: 'Remove the Lead filter' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table');
    expect(namesOf(view)).toHaveLength(6);
  });

  test('Export is in the head in the Table too, where the Dashboard has it', async () => {
    const view = await visit();
    // The dashboard's own Export, drawn into the head's slot (its stand-in beside it goes once the slot holds it).
    const exporter = view.container.querySelector<HTMLElement>(
      '.work-dash-head [data-d~="slot"] button',
    );
    expect(exporter?.getAttribute('aria-label')).toBe('Export');
  });
});

describe('the Overview’s two views, its review switch and New item', () => {
  const tab = (view: View, name: 'dashboard' | 'table'): HTMLElement => {
    const found = view.container.querySelector<HTMLElement>(
      `[role="tab"][data-view-tab="${name}"]`,
    );
    if (found === null) throw new Error(`no ${name} tab`);
    return found;
  };

  /** A `startViewTransition` that runs the update at once and finishes when told. */
  const withTransitions = async (
    finished: Promise<unknown> | undefined,
    body: (ran: () => number, root: DOMStringMap) => Promise<void>,
  ): Promise<void> => {
    const doc = document as unknown as { startViewTransition?: unknown };
    let ran = 0;
    doc.startViewTransition = (update: () => void): unknown => {
      ran += 1;
      update();
      return finished === undefined ? undefined : { finished };
    };
    try {
      await body(() => ran, document.documentElement.dataset);
    } finally {
      delete doc.startViewTransition;
    }
  };

  test('the other tab is chosen by click, kept for the person, and gets the keyboard’s focus', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    await person().click(tab(view, 'table'));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table');
    expect(JSON.parse(localStorage.getItem(VIEW_KEY) ?? '""')).toBe('table');
    expect(tab(view, 'table').getAttribute('aria-selected')).toBe('true');
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expectFocusOn(tab(view, 'table'));
  });

  test('the arrows move between the two tabs, whichever has the keyboard', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    act(() => {
      tab(view, 'dashboard').focus();
    });
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table');
    act(() => {
      tab(view, 'table').focus();
    });
    await person().keyboard('{ArrowLeft}');
    await settle();
    expect(view.world.history.stack.at(-1)).toContain('view=dashboard');
    expect(tab(view, 'dashboard').getAttribute('aria-selected')).toBe('true');
  });

  test('the change of view is one view transition, the rail held still for its length', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await withTransitions(finished, async (ran, root) => {
      await person().click(tab(view, 'table'));
      await settle();
      expect(ran()).toBe(1);
      expect(root['morph']).toBe('');
      await act(async () => {
        finish();
        await finished;
      });
      expect(root['morph']).toBeUndefined();
    });
    expect(tab(view, 'table').getAttribute('aria-selected')).toBe('true');
  });

  test('a transition that gives nothing to wait on releases the rail at once', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    await withTransitions(undefined, async (ran, root) => {
      await person().click(tab(view, 'table'));
      await settle();
      expect(ran()).toBe(1);
      expect(root['morph']).toBeUndefined();
    });
  });

  test('with reduced motion the view changes at once, with no transition', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string): MediaQueryList =>
      query.includes('prefers-reduced-motion')
        ? ({ matches: true, media: query } as MediaQueryList)
        : real(query);
    try {
      await withTransitions(undefined, async (ran) => {
        await person().click(tab(view, 'table'));
        await settle();
        expect(ran()).toBe(0);
        expect(tab(view, 'table').getAttribute('aria-selected')).toBe('true');
      });
    } finally {
      window.matchMedia = real;
    }
  });

  test('the Weekly review switch turns it on in the address and off again; a tab press closes it and keeps its view', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    const review = within(view.getByRole('main')).getByRole('switch');
    expect(review.getAttribute('aria-checked')).toBe('false');
    await person().click(review);
    await settle();
    expect(view.world.history.stack.at(-1)).toContain('review=1');
    expect(review.getAttribute('aria-checked')).toBe('true');
    await person().click(review);
    await settle();
    expect(view.world.history.stack.at(-1)).not.toContain('review=1');
    expect(review.getAttribute('aria-checked')).toBe('false');

    await person().click(review);
    await settle();
    await person().click(tab(view, 'dashboard'));
    await settle();
    expect(view.world.history.stack.at(-1)).not.toContain('review=1');
    expect(tab(view, 'dashboard').getAttribute('aria-selected')).toBe('true');
  });

  test('the narrow window’s bar and the page’s heading say one name, the Weekly review’s while it is on (#2353)', async () => {
    const view = await visit('/w/acme/projects', serving(), undefined, 'dashboard');
    const main = within(view.getByRole('main'));
    // The bar's words are hidden from a screen reader, which has the heading.
    const names = (name: string): (string | number | null)[] => [
      main.getByRole('heading', { level: 1 }).textContent,
      main.queryAllByText(name, { selector: 'span[aria-hidden="true"]' }).length,
    ];
    expect(names('Overview')).toEqual(['Overview', 1]);
    await person().click(main.getByRole('switch'));
    await settle();
    expect(names('Weekly review')).toEqual(['Weekly review', 1]);
    expect(names('Overview')).toEqual(['Weekly review', 0]);
  });

  test('an address asking for New item opens its dialog, and closing it leaves the address without it', async () => {
    const view = await visit('/w/acme/projects?new=item');
    const dialog = await view.findByRole('dialog');
    expect(dialog).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.world.history.stack.at(-1)).not.toContain('new=item');
  });
});

describe('the Table’s overdue filter, clear and remembered columns', () => {
  test('With overdue items keeps only the projects that have some, in the address, and pressed again lets them all back', async () => {
    const view = await visit();
    const toggle = within(view.getByRole('main')).getByRole('button', {
      name: /^With overdue items/,
    });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await person().click(toggle);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?overdue=1');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(namesOf(view)).toHaveLength(ROWS.filter((row) => row.overdueItems > 0).length);
    await person().click(toggle);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects');
    expect(namesOf(view)).toHaveLength(6);
  });

  test('the Type chip takes only the Type away; Clear filters drops the rest together', async () => {
    const view = await visit(
      `/w/acme/projects?view=table&lead=${IDS.alice}&type=staged-delivery&health=late`,
      serving({ projectDashboard: () => Promise.resolve(DASHBOARD) }),
    );
    await person().click(view.getByRole('button', { name: 'Remove the Type filter' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe(
      `/w/acme/projects?view=table&lead=${IDS.alice}&health=late`,
    );
    const line = view.container.querySelector<HTMLElement>('[data-d~="tline"]');
    if (line === null) throw new Error('no filter line');
    await person().click(within(line).getByRole('button', { name: 'Clear filters' }));
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects?view=table');
    expect(namesOf(view)).toHaveLength(6);
  });

  test('the columns a person chose are the ones drawn on the next visit; what is not a column is let go', async () => {
    localStorage.setItem(
      `purlay.projects.overview.columns.${IDS.me}`,
      JSON.stringify(['why', 'open', 'nonsense']),
    );
    const view = await visit();
    const headers = within(tableOf(view))
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent.trim());
    expect(headers).toContain('Open items');
    expect(headers).not.toContain('Progress');
    expect(headers).not.toContain('Lead');
  });

  test('a focused row becomes the table’s one Tab stop once the rows are flat', async () => {
    const view = await visit('/w/acme/projects?sort=due&dir=asc');
    const rows = rowsOf(view);
    act(() => {
      nth(rows, 2).focus();
    });
    expect(rows.filter((row) => row.tabIndex === 0)).toEqual([nth(rows, 2)]);
  });

  test('a phone’s group heading folds its cards and opens them again', async () => {
    const view = await visit();
    const phone = view.container.querySelector<HTMLElement>('div.max-phone\\:block');
    if (phone === null) throw new Error('no phone list');
    const heading = within(phone)
      .getAllByRole('button')
      .find((button) => button.textContent.includes('Late'));
    if (heading === undefined) throw new Error('no Late heading');
    const before = phone.querySelectorAll('[data-project-card]').length;
    await person().click(heading);
    expect(heading.getAttribute('aria-expanded')).toBe('false');
    expect(phone.querySelectorAll('[data-project-card]').length).toBeLessThan(before);
    await person().click(heading);
    expect(phone.querySelectorAll('[data-project-card]').length).toBe(before);
  });

  /** The health tabs' scroller of a screen drawn. */
  const tabsOf = (view: Awaited<ReturnType<typeof visit>>): HTMLElement => {
    const scroller = view.container.querySelector<HTMLElement>('div.overflow-x-auto[role="group"]');
    if (scroller === null) throw new Error('no scroller');
    return scroller;
  };

  /** Runs with `observer` as the browser's, then puts the real one back. */
  const withObserver = async (observer: unknown, run: () => Promise<void>): Promise<void> => {
    const real = globalThis.IntersectionObserver;
    const set = (value: unknown): void => {
      Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value });
    };
    set(observer);
    try {
      await run();
    } finally {
      set(real);
    }
  };

  test('the health tabs fade while the last of them is not all in the scroller, watched only while drawn', async () => {
    const watching = new Map<Element, (ratio: number) => void>();
    class Watcher {
      readonly #callback: (entries: readonly { readonly intersectionRatio: number }[]) => void;
      #target: Element | null = null;
      constructor(callback: (entries: readonly { readonly intersectionRatio: number }[]) => void) {
        this.#callback = callback;
      }
      observe(target: Element): void {
        this.#target = target;
        watching.set(target, (ratio) => {
          this.#callback([{ intersectionRatio: ratio }]);
        });
      }
      disconnect(): void {
        if (this.#target !== null) watching.delete(this.#target);
      }
    }
    await withObserver(Watcher, async () => {
      const view = await visit();
      const tabs = tabsOf(view);
      const last = tabs.lastElementChild;
      const tell = last === null ? undefined : watching.get(last);
      if (last === null || tell === undefined) throw new Error('the last tab is not watched');
      // Done is always drawn and stays last, whether or not “No work yet” has a tab before it.
      expect(last.textContent).toStartWith('Done');
      act(() => {
        tell(0.4);
      });
      expect(tabs.hasAttribute('data-more')).toBe(true);
      act(() => {
        tell(0.999);
      });
      expect(tabs.hasAttribute('data-more')).toBe(false);
      view.unmount();
      expect(watching.has(last)).toBe(false);
    });
  });

  test('in a browser with no observer of what is in view, the health tabs have no fade', async () => {
    await withObserver(undefined, async () => {
      const view = await visit();
      expect(tabsOf(view).hasAttribute('data-more')).toBe(false);
      view.unmount();
    });
  });
});

describe('what holds a project (plan G5, design §6.15, §6.31)', () => {
  const blocker = (
    title: string,
    projectName: string | null,
    dueOn: string | null,
  ): OverviewBlocker => ({
    id: id(40),
    title,
    projectId: projectName === null ? null : id(41),
    projectName,
    projectArchived: false,
    dueOn,
  });
  const base = {
    leadId: IDS.bob,
    stage: null,
    stageDueOn: null,
    dueOn: '2027-01-15',
    date: '2027-01-15',
    daysOver: -46,
    openItems: 18,
    overdueItems: 0,
    totalItems: 33,
    doneItems: 15,
    containerItems: 0,
    finishedAt: null,
  } as const;
  const HELD: readonly Row[] = [
    {
      ...base,
      projectId: id(31),
      name: 'Customer onboarding — Northwind',
      health: 'at_risk',
      reason: {
        code: 'blocked_by_late',
        item: 'Data import',
        blocker: 'API credentials',
        project: 'Security review',
        archived: false,
        days: 5,
      },
      cause: {
        item: { id: id(42), title: 'Data import' },
        blocker: blocker('API credentials', 'Security review', '2026-11-25'),
        via: 0,
        daysLate: 5,
      },
    },
    {
      ...base,
      projectId: id(32),
      name: 'Mobile app 3.2',
      health: 'at_risk',
      reason: {
        code: 'short_of_time',
        scope: 'stage',
        stage: 'Beta',
        needMinutes: 62 * 60,
        haveMinutes: 40 * 60,
        unestimated: 4,
      },
      stage: 'Beta',
      stageDueOn: '2026-12-04',
      cause: null,
    },
    {
      ...base,
      projectId: id(33),
      name: 'Kitchen fit-out',
      health: 'at_risk',
      reason: { code: 'items_overdue', count: 1, date: '2026-11-24', title: 'Survey' },
      overdueItems: 1,
      cause: {
        item: { id: id(43), title: 'Install' },
        blocker: blocker('Supplier sign-off', 'Customer B', '2026-11-25'),
        via: 2,
        daysLate: 5,
      },
    },
    {
      ...base,
      projectId: id(34),
      name: 'Website redesign',
      health: 'on_track',
      reason: null,
      cause: {
        item: { id: id(44), title: 'Content' },
        blocker: blocker('Brand photography', 'Ürün fotoğraf çekimi', '2026-12-09'),
        via: 0,
        daysLate: -9,
      },
    },
  ];
  /** The overview at either depth: the cause only when asked for, as the server answers. */
  const holding = (asked: ('health' | 'cause')[]): Api =>
    serving({
      projectOverview: (_workspace, _today, _signal, detail) => {
        asked.push(detail ?? 'health');
        return Promise.resolve({
          ...OVERVIEW,
          rows: [...HELD],
        });
      },
    });
  const rowNamed = (view: View, name: string): HTMLElement => {
    const found = rowsOf(view).find((row) => row.textContent.includes(name));
    if (found === undefined) throw new Error(`no row ${name}`);
    return found;
  };

  test('the Overview reads the cause, the sidebar the health alone; every row says what holds it, in words', async () => {
    const asked: ('health' | 'cause')[] = [];
    const view = await visit('/w/acme/projects', holding(asked));
    expect(new Set(asked)).toEqual(new Set(['health', 'cause']));
    expect(heard(rowNamed(view, 'Northwind'))).toContain(
      'Waiting on a late itemData import waits on API credentials (Security review), 5 days late',
    );
    expect(heard(rowNamed(view, 'Mobile app'))).toContain(
      'Short of timeStage “Beta” needs 62h of work and has 40h of working time left; 4 items without an estimate',
    );
    // The late item a row is at risk by is said once: no second line repeats it.
    expect(rowNamed(view, 'Northwind').querySelector('[data-cause]')).toBeNull();
  });

  test('what an item waits on is read in the quiet ink, never a warning’s, and heard with the reason', async () => {
    const view = await visit('/w/acme/projects', holding([]));
    const kitchen = rowNamed(view, 'Kitchen');
    const cause = kitchen.querySelector('[data-cause]');
    expect(cause?.textContent).toBe(
      'Waiting on Supplier sign-off (Customer B), 5 days late, via 2 more',
    );
    expect(cause?.className ?? '').toContain('text-ink-tertiary');
    expect(cause?.className ?? '').not.toMatch(/red|danger|warn|amber/);
    expect(kitchen.getAttribute('aria-describedby')?.split(' ')).toContain(cause?.id ?? '');
    const website = rowNamed(view, 'Website');
    const why = view.container.ownerDocument.getElementById(
      website.getAttribute('aria-describedby') ?? '',
    );
    expect(why?.textContent).toBe('Waiting on Brand photography (Ürün fotoğraf çekimi), due Dec 9');
    expect(why?.className ?? '').toContain('text-ink-tertiary');
    await expectNoAxeViolations(view.container);
  });

  test('in Turkish', async () => {
    const view = await visit('/w/acme/projects', holding([]), 'tr');
    expect(heard(rowNamed(view, 'Northwind'))).toContain(
      'Geciken bir işi bekliyorData import, API credentials işini bekliyor (Security review), 5 gün gecikti',
    );
    expect(heard(rowNamed(view, 'Mobile app'))).toContain('Zaman yetmiyor');
    expect(rowNamed(view, 'Kitchen').querySelector('[data-cause]')?.textContent).toBe(
      'Supplier sign-off işini bekliyor (Customer B), 5 gün gecikti, 2 iş üzerinden',
    );
  });
});
