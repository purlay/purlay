/**
 * The Overview dashboard's own choices through the screen: the filter bar's menus (Lead, Type, Dates, View), what a widget's menu
 * hides and links, the review's way in and out, a drill list closed by Back, a retry, the trend, and the load moment's end.
 */
import { groupNameOf } from '../../../testing/group-name';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type {
  DashboardItemPage,
  MeResponse,
  ProjectDashboard,
  ProjectEventPage,
  ProjectOverview,
} from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { holdDay } from '../../../testing/hold-day';
import { IDS, aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 12; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
    });
  }
};

const id = (n: number): string =>
  `0199155c-${(0x7900 + n).toString(16).padStart(4, '0')}-7b7f-8c11-2a4d3f9e1b70`;

const TODAY = new Date().toISOString().slice(0, 10);
holdDay(TODAY);
const daysAgo = (n: number): string => {
  const at = new Date(`${TODAY}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() - n);
  return at.toISOString().slice(0, 10);
};

type Row = ProjectOverview['rows'][number];

const aRow = (n: number, name: string, given: Partial<Row> = {}): Row => ({
  projectId: id(n),
  name,
  leadId: IDS.alice,
  health: 'on_track',
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 2,
  overdueItems: 0,
  totalItems: 3,
  doneItems: 1,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

const ROWS: readonly Row[] = [
  aRow(1, 'Yeni şube açılışı', {
    health: 'late',
    reason: { code: 'project_overdue', date: daysAgo(2) },
    dueOn: daysAgo(2),
    date: daysAgo(2),
    daysOver: 2,
    overdueItems: 2,
  }),
  aRow(2, 'Website redesign', { leadId: IDS.bob }),
  aRow(3, 'Sahipsiz proje', { leadId: null }),
];

const counts = (
  n: number,
  given: Partial<ProjectDashboard['projects'][number]> = {},
): ProjectDashboard['projects'][number] => ({
  projectId: id(n),
  templateName: null,
  templateId: null,
  finished: [],
  created: [],
  due: [],
  noDue: 0,
  status: { todo: 0, doing: 0, review: 0 },
  overdue: [],
  stages: [],
  next: null,
  lateForStage: { count: 0, first: null },
  ...given,
});

const DASHBOARD: ProjectDashboard = {
  today: TODAY,
  zone: 'UTC',
  window: { from: daysAgo(84), since: daysAgo(7), dueTo: TODAY },
  people: [],
  projects: [
    counts(1, {
      templateId: 'staged-delivery',
      templateName: 'Staged delivery',
      overdue: [{ assigneeId: IDS.alice, count: 2 }],
      status: { todo: 2, doing: 0, review: 0 },
    }),
    counts(2, { templateName: 'Özel şablon' }),
    counts(3),
  ],
};

const noWeek: ProjectEventPage = {
  recordedSince: '2026-01-01T00:00:00.000Z',
  events: [],
  projects: [],
  people: [],
  nextCursor: null,
};

const overdueItems: DashboardItemPage = {
  data: [
    {
      id: id(30),
      projectId: id(1),
      key: 'IZM-3',
      title: 'Tadilat firması',
      assigneeId: null,
      status: 'To do',
      kind: 'todo',
      dueOn: daysAgo(2),
      completedOn: null,
    },
  ],
  nextCursor: null,
  people: [],
};

const serving = (api: Partial<Api> = {}): Api =>
  aSignedInApi({
    me: (): Promise<MeResponse> =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] }),
    projectOverview: () => Promise.resolve({ rows: [...ROWS], noProjectCount: 0, myOpenCount: 0 }),
    projectDashboard: () => Promise.resolve(DASHBOARD),
    projectEvents: () => Promise.resolve(noWeek),
    projectDashboardItems: () => Promise.resolve(overdueItems),
    ...api,
  });

type Rendered = Awaited<ReturnType<typeof renderApp>>;

const visit = async (path = '/w/acme/projects', api: Partial<Api> = {}): Promise<Rendered> => {
  const view = await renderApp(<Outlet />, { path, api: serving(api) });
  await settle();
  return view;
};
type View = Awaited<ReturnType<typeof visit>>;

const part = (view: View, selector: string): HTMLElement => {
  const found = view.container.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
};

const here = (view: View): string => view.world.history.stack.at(-1) ?? '';

/** Opens a filter-bar menu by its trigger's words and chooses one of its choices. */
const choose = async (view: View, menu: RegExp, choice: RegExp): Promise<void> => {
  const bar = within(view.getByRole('group', { name: 'Filters' }));
  await person().click(bar.getByRole('button', { name: menu }));
  const item = await view.findByRole('menuitemradio', { name: choice });
  expect(groupNameOf(item)).not.toBeNull();
  await person().click(item);
  await settle();
};

const head = (view: View): string => part(view, '[data-d~="sub"]').textContent;

const HIDDEN_KEY = `purlay.projects.dashboard.hidden.${IDS.me}`;
afterEach(() => {
  localStorage.removeItem(HIDDEN_KEY);
});

describe('the load moment', () => {
  // First in the file: the moment plays once for a workspace, and this is its first draw.
  test('draws the numbers in for a moment and then lets them rest', async () => {
    const view = await visit();
    expect(part(view, '.work-dash').getAttribute('data-d')).toContain('anim');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(part(view, '.work-dash').getAttribute('data-d')).not.toContain('anim');
  });
});

describe('the filter bar’s menus', () => {
  test('Lead: a person, the projects nobody leads, and Anyone again, each kept in the address and named in the head', async () => {
    const view = await visit();
    await choose(view, /^Lead Anyone/, /^Alice/);
    expect(here(view)).toBe(`/w/acme/projects?lead=${IDS.alice}`);
    expect(head(view)).toMatch(/led by Alice/);
    await choose(view, /^Lead Alice/, /^No lead/);
    expect(here(view)).toBe('/w/acme/projects?lead=none');
    expect(head(view)).toMatch(/with no lead/);
    await choose(view, /^Lead No lead/, /^Anyone/);
    expect(here(view)).toBe('/w/acme/projects');
  });

  test('a lead nobody knows any more is named as a former member', async () => {
    const view = await visit(`/w/acme/projects?lead=${id(99)}`);
    expect(head(view)).toMatch(/led by Former member/i);
  });

  test('Type: a shipped template by its name and any other as it was written; All types takes it away', async () => {
    const view = await visit();
    await choose(view, /^Type All types/, /^Staged delivery/);
    expect(here(view)).toBe('/w/acme/projects?type=staged-delivery');
    await choose(view, /^Type Staged delivery/, /^Özel şablon/);
    expect(here(view)).toBe(
      `/w/acme/projects?${new URLSearchParams({ type: 'Özel şablon' }).toString()}`,
    );
    await choose(view, /^Type Özel şablon/, /^All types/);
    expect(here(view)).toBe('/w/acme/projects');
  });

  test('Dates: a longer range is kept in the address and retitles the due widget', async () => {
    const view = await visit();
    await choose(view, /^Dates Next 14 days/, /^Next 7 days/);
    expect(here(view)).toBe('/w/acme/projects?range=7');
    expect(
      within(part(view, '#w-due')).getByRole('heading', { name: 'Due in the next 7 days' }),
    ).toBeTruthy();
  });

  test('Clear filters takes every filter away at once', async () => {
    const view = await visit(`/w/acme/projects?lead=${IDS.alice}&health=late&type=staged-delivery`);
    await person().click(
      within(view.getByRole('group', { name: 'Filters' })).getByRole('button', {
        name: 'Clear filters',
      }),
    );
    await settle();
    expect(here(view)).toBe('/w/acme/projects');
  });

  test('View: Led by me narrows to the person signed in, and Weekly puts everything back', async () => {
    const view = await visit(`/w/acme/projects?health=late&range=7`);
    await choose(view, /^View Weekly/, /^Led by me/);
    expect(here(view)).toBe(`/w/acme/projects?range=7&lead=${IDS.me}`);
    const bar = within(view.getByRole('group', { name: 'Filters' }));
    expect(bar.getByRole('button', { name: /^View Led by me/ })).toBeTruthy();
    await choose(view, /^View Led by me/, /^Weekly/);
    expect(here(view)).toBe('/w/acme/projects');
  });
});

describe('a widget’s menu', () => {
  const menuOf = async (view: View, title: string): Promise<void> => {
    await person().click(view.getByRole('button', { name: `${title}: options` }));
  };

  test('Hide takes the widget off the dashboard for this person and Undo brings it back', async () => {
    const view = await visit();
    await menuOf(view, 'Needs attention');
    await person().click(await view.findByRole('menuitem', { name: 'Hide from my dashboard' }));
    await settle();
    expect(view.container.querySelector('#w-att')).toBeNull();
    expect(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? 'null')).toEqual(['att']);
    expect(view.getByText('Needs attention is hidden from your dashboard')).toBeTruthy();
    await person().click(view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(view.container.querySelector('#w-att')).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? 'null')).toEqual([]);
  });

  test('a hidden widget comes back from the View menu, which counts what is hidden', async () => {
    const view = await visit();
    await menuOf(view, 'Needs attention');
    await person().click(await view.findByRole('menuitem', { name: 'Hide from my dashboard' }));
    await settle();
    expect(view.container.querySelector('#w-att')).toBeNull();
    const bar = within(view.getByRole('group', { name: 'Filters' }));
    await person().click(bar.getByRole('button', { name: /^View/ }));
    const showHidden = await view.findByRole('menuitemradio', { name: /Show hidden widgets/ });
    expect(showHidden.textContent).toContain('1');
    await person().click(showHidden);
    await settle();
    expect(view.container.querySelector('#w-att')).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? 'null')).toEqual([]);
  });

  test('Copy link puts the widget’s address on the clipboard and says so', async () => {
    const user = person();
    const view = await visit();
    await user.click(view.getByRole('button', { name: 'Needs attention: options' }));
    await user.click(await view.findByRole('menuitem', { name: 'Copy link to this widget' }));
    await settle();
    expect(await navigator.clipboard.readText()).toMatch(/#w-att$/);
    expect(view.getByText('Link to this widget copied')).toBeTruthy();
  });
});

describe('the Weekly review’s way in and out', () => {
  test('Review in meeting order opens it, and Escape leaves it unless a note has the keyboard', async () => {
    const view = await visit();
    await person().click(view.getByRole('button', { name: 'Review in meeting order' }));
    await settle();
    expect(here(view)).toBe('/w/acme/projects?review=1');
    // In a note Escape is the field's own.
    const note = part(view, '[data-d~="wr-side"] textarea');
    note.focus();
    fireEvent.keyDown(note, { key: 'Escape' });
    await settle();
    expect(here(view)).toBe('/w/acme/projects?review=1');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await settle();
    expect(here(view)).toBe('/w/acme/projects');
    expect(view.container.querySelector('[data-d="wr-sum"]')).toBeNull();
  });
});

describe('the lists and the numbers', () => {
  test('Back closes a drill list, and the dashboard is where it was', async () => {
    const view = await visit();
    await person().click(
      within(view.getByRole('group', { name: /Work numbers/ })).getByRole('button', {
        name: /^Overdue items/,
      }),
    );
    await settle();
    const sheet = part(view, '[data-d~="drill"]');
    expect(sheet.getAttribute('aria-hidden')).toBe('false');
    act(() => {
      window.history.back();
    });
    await settle();
    expect(sheet.getAttribute('aria-hidden')).toBe('true');
    expect(here(view)).toBe('/w/acme/projects');
  });

  test('the burn-up’s range is chosen from its own control and kept in the address', async () => {
    const view = await visit();
    await person().click(within(part(view, '#w-burn')).getByRole('button', { name: /^8 wk/ }));
    await settle();
    expect(here(view)).toBe('/w/acme/projects?trend=8');
  });

  test('Retry on the banner asks for the counts again, and the banner goes when they come', async () => {
    let failing = false;
    const view = await visit('/w/acme/projects', {
      projectDashboard: () =>
        failing ? Promise.reject(new Error('down')) : Promise.resolve(DASHBOARD),
    });
    failing = true;
    window.dispatchEvent(new Event('focus'));
    await settle();
    const banner = view.getByRole('alert');
    expect(banner.textContent).toContain('could not be loaded');
    failing = false;
    await person().click(within(banner).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(view.queryByRole('alert')).toBeNull();
  });

  test('a card’s Retry, with the counts down from the start, asks for them again', async () => {
    let asked = 0;
    const view = await visit('/w/acme/projects', {
      projectDashboard: () => {
        asked += 1;
        return asked === 1 ? Promise.reject(new Error('down')) : Promise.resolve(DASHBOARD);
      },
    });
    await person().click(within(part(view, '#w-status')).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBeGreaterThanOrEqual(2);
    expect(within(part(view, '#w-status')).getByText(/open$/)).toBeTruthy();
  });

  test('Export opens its dialog and Escape closes it', async () => {
    const view = await visit();
    const [exportButton] = view.getAllByRole('button', { name: 'Export' });
    if (exportButton === undefined) throw new Error('no Export');
    await person().click(exportButton);
    await settle();
    expect(view.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(view.getByRole('dialog'), { key: 'Escape' });
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
  });

  test('on the Table, a lead who leads nothing gets the card, and its nearer result counts the rows the Table would list', async () => {
    const view = await visit(`/w/acme/projects?view=table&lead=${IDS.me}&type=staged-delivery`);
    const card = part(view, '[data-d~="nomatch"]');
    expect(card.textContent).toContain('The table is empty');
    expect(within(card).getByRole('button', { name: 'Without Lead: 1 project' })).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /^Without Type/ })).toBeNull();
  });
});
