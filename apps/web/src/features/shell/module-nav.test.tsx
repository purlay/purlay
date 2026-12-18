/**
 * The shell's module sidebar (left menu v1, D-376, D-379) drawn from Projects' declaration, through the real frame: it stays at
 * the workspace's level on a project's address, where that project's row is the current place, with a view or an item open as
 * without; the level is one Tab stop walked by the arrows, a row reached for is read ahead, a fold is remembered, and nothing
 * that is not built is offered.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { ProjectOverview } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { leave, open, PROJECT, PROJECT_ID, settle, id } from '../projects/testing/project-world';

installDom();

beforeEach(() => {
  localStorage.clear();
});

const OTHER_ID = id(701);
type Row = ProjectOverview['rows'][number];
const aRow = (projectId: string, name: string, health: Row['health']): Row => ({
  projectId,
  name,
  leadId: null,
  health,
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: health === 'late' ? 3 : null,
  openItems: 2,
  overdueItems: 0,
  totalItems: 2,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
});

const twoProjects = {
  projectOverview: (): Promise<ProjectOverview> =>
    Promise.resolve({
      rows: [aRow(PROJECT_ID, PROJECT.name, 'late'), aRow(OTHER_ID, 'Işık bakımı', 'on_track')],
      noProjectCount: 0,
      myOpenCount: 1,
    }),
};

const sidebar = (): HTMLElement => {
  const element = document.querySelector<HTMLElement>('nav[aria-label="Projects"]');
  if (element === null) throw new Error('no Projects sidebar');
  return element;
};

const projectRow = (name: string | RegExp): HTMLElement =>
  within(sidebar()).getByRole('link', {
    name: typeof name === 'string' ? new RegExp(`^${name}`) : name,
  });

const stops = (element: HTMLElement): readonly HTMLElement[] =>
  [...element.querySelectorAll<HTMLElement>('[data-rove]')].filter((each) => each.tabIndex === 0);

describe('a project’s address', () => {
  for (const [what, path] of [
    ['bare', ''],
    ['with a view', '?view=board'],
    ['with an item open', `?item=${id(1)}`],
  ] as const) {
    test(`${what}: the sidebar stays at the workspace’s level, and the project’s row is the one current place`, async () => {
      const world = await open({ path, over: twoProjects });
      const nav = sidebar();
      // The workspace's pages are the rail's places under the door, not rows here (D-437).
      expect(within(nav).queryByRole('link', { name: 'Overview' })).toBeNull();
      expect(within(nav).getByRole('button', { name: 'Projects' })).toBeDefined();
      // No level of its own: no back row, no header that switches, no pages of the project.
      expect(within(nav).queryByRole('button', { name: /Back|Switch project/ })).toBeNull();
      expect(within(nav).queryByRole('link', { name: 'List' })).toBeNull();
      expect(within(nav).queryByRole('link', { name: 'Board' })).toBeNull();
      const row = projectRow(PROJECT.name);
      expect(row.getAttribute('aria-current')).toBe('page');
      expect(row.getAttribute('href')).toBe(`/w/acme/projects/p/${PROJECT_ID}`);
      expect(row.className.split(' ')).toContain('bg-nav-selected');
      expect(row.className).toContain('font-semibold');
      expect(nav.querySelectorAll('[aria-current]')).toHaveLength(1);
      expect(projectRow(/^Işık bakımı/).getAttribute('aria-current')).toBeNull();
      expect(nav.textContent).not.toMatch(/Soon|Timeline|Calendar/);
      await leave(world);
    });
  }

  test('another project’s row opens that project, and the current place moves with the address', async () => {
    const world = await open({ over: twoProjects });
    await person().click(projectRow(/^Işık bakımı/));
    await settle();
    expect(world.here()).toBe(`/w/acme/projects/p/${OTHER_ID}`);
    expect(projectRow(/^Işık bakımı/).getAttribute('aria-current')).toBe('page');
    expect(projectRow(PROJECT.name).getAttribute('aria-current')).toBeNull();
    await leave(world);
  });

  test('the level is one Tab stop, entered on the current row; ↑ ↓ walk it, → and ← open no level', async () => {
    const world = await open({ over: twoProjects });
    const nav = sidebar();
    expect(stops(nav)).toHaveLength(1);
    expect(stops(nav)[0]).toBe(projectRow(PROJECT.name));
    act(() => {
      projectRow(PROJECT.name).focus();
    });
    await person().keyboard('{ArrowRight}');
    await settle();
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}`);
    await person().keyboard('{ArrowDown}');
    expectFocusOn(projectRow(/^Işık bakımı/));
    expect(stops(nav)).toHaveLength(1);
    await person().keyboard('{ArrowLeft}');
    await settle();
    expectFocusOn(projectRow(/^Işık bakımı/));
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}`);
    await leave(world);
  });

  /** Longer than a pointer's rest on a row (`INTENT_MS`), then the answers. */
  const rest = async (): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    await settle();
  };

  test('a project’s row under the pointer is read ahead of its opening, and only once while fresh', async () => {
    const asked: string[] = [];
    const world = await open({
      path: '?view=board',
      over: {
        ...twoProjects,
        projectSnapshot: (_workspaceId, projectId) => {
          asked.push(projectId);
          return Promise.resolve({ items: [], etag: null } as never);
        },
      },
    });
    asked.length = 0;
    const other = projectRow(/^Işık bakımı/);
    const elsewhere = within(sidebar()).getByRole('button', { name: 'Projects' });
    // Passing over a row on the way to another asks for nothing; resting on it does, and once while the answer is fresh.
    await person().hover(other);
    await person().hover(elsewhere);
    await rest();
    expect(asked).toEqual([]);
    await person().hover(other);
    await rest();
    await person().hover(elsewhere);
    await person().hover(other);
    await rest();
    expect(asked).toEqual([OTHER_ID]);
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}?view=board`);
    await leave(world);
  });

  test('a fold is the person’s, remembered on the device', async () => {
    const first = await open({ over: twoProjects });
    const fold = within(sidebar()).getByRole('button', { name: 'Projects' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    await person().click(fold);
    await settle();
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    await leave(first);
    const again = await open({ over: twoProjects });
    expect(
      within(sidebar()).getByRole('button', { name: 'Projects' }).getAttribute('aria-expanded'),
    ).toBe('false');
    await leave(again);
  });
});
