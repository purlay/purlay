/**
 * The shell's sidebar levels (left menu v1, D-376) drawn from Projects' declaration, through the real frame: a project's address
 * opens its level, Back is a peek that keeps the page, each level is one Tab stop walked by the arrows, the switcher keeps the
 * page, a fold is remembered, and nothing that is not built is offered.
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

const level = (which: 'root' | 'context'): HTMLElement => {
  const element = document.querySelector<HTMLElement>(`[data-nav-level="${which}"]`);
  if (element === null) throw new Error(`no ${which} level`);
  return element;
};

const stops = (element: HTMLElement): readonly HTMLElement[] =>
  [...element.querySelectorAll<HTMLElement>('[data-rove]')].filter((each) => each.tabIndex === 0);

describe('a project’s level', () => {
  test('its address opens it: the back row, the header that switches, its built pages, List current', async () => {
    const world = await open({ over: twoProjects });
    const context = level('context');
    expect(context.hidden).toBe(false);
    expect(level('root').hidden).toBe(true);
    expect(within(context).getByRole('button', { name: 'Back to all projects' })).toBeDefined();
    expect(within(context).getByRole('button', { name: /Switch project$/ }).textContent).toContain(
      PROJECT.name,
    );
    expect(within(context).getByRole('link', { name: 'List' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(within(context).getByRole('link', { name: 'Board' }).getAttribute('href')).toBe(
      `/w/acme/projects/p/${PROJECT_ID}?view=board`,
    );
    expect(context.textContent).not.toMatch(/Soon|Timeline|Calendar/);
    await leave(world);
  });

  test('Back is a peek: the projects again, this one marked as holding the page, the address kept; its row comes back', async () => {
    const world = await open({ path: '?view=board', over: twoProjects });
    const before = world.here();
    await person().click(
      within(level('context')).getByRole('button', { name: 'Back to all projects' }),
    );
    await settle();
    expect(level('root').hidden).toBe(false);
    expect(world.here()).toBe(before);
    const row = within(level('root')).getByRole('link', { name: new RegExp(`^${PROJECT.name}`) });
    expect(row.getAttribute('aria-current')).toBe('true');
    // The page row is the one current place only inside the level; on the peek the project's row is.
    expect(level('root').querySelectorAll('[aria-current="page"]')).toHaveLength(0);
    await person().click(row);
    await settle();
    expect(level('context').hidden).toBe(false);
    expect(world.here()).toBe(before);
    await leave(world);
  });

  test('each level is one Tab stop; ↓ walks it, ← from inside goes back and lands on the project’s row', async () => {
    const world = await open({ over: twoProjects });
    const context = level('context');
    expect(stops(context)).toHaveLength(1);
    expect(stops(context)[0]?.textContent).toBe('List');
    act(() => {
      within(context).getByRole('button', { name: 'Back to all projects' }).focus();
    });
    await person().keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('data-nav-header')).not.toBeNull();
    expect(stops(context)).toHaveLength(1);
    await person().keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toBe('List');
    await person().keyboard('{ArrowLeft}');
    await settle();
    expect(level('root').hidden).toBe(false);
    expect(document.activeElement?.getAttribute('data-rove')).toBe(`row:${PROJECT_ID}`);
    expect(stops(level('root'))).toHaveLength(1);
    await leave(world);
  });

  test('the switcher finds a project the Turkish way and opens it on the same page', async () => {
    const world = await open({ path: '?view=board', over: twoProjects });
    await person().click(within(level('context')).getByRole('button', { name: /Switch project$/ }));
    await settle();
    const find = document.querySelector<HTMLInputElement>('input[role="combobox"]');
    expect(find).not.toBeNull();
    expectFocusOn(find);
    await person().keyboard('isik');
    await settle();
    const options = [...document.querySelectorAll('[role="option"]')].map(
      (option) => option.textContent,
    );
    expect(options).toHaveLength(1);
    expect(options[0]).toContain('Işık bakımı');
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).toBe(`/w/acme/projects/p/${OTHER_ID}?view=board`);
    await leave(world);
  });

  /** Longer than a pointer's rest on a row (`INTENT_MS`), then the answers. */
  const rest = async (): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    await settle();
  };

  /** A world on the project's Board that records which projects' snapshots are asked for after it opened. */
  const recording = async (): Promise<{
    world: Awaited<ReturnType<typeof open>>;
    asked: string[];
  }> => {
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
    return { world, asked };
  };

  test('a project’s row under the pointer is read ahead of its opening, and only once while fresh', async () => {
    const { world, asked } = await recording();
    await person().click(
      within(level('context')).getByRole('button', { name: 'Back to all projects' }),
    );
    await settle();
    const other = within(level('root')).getByRole('link', { name: /^Işık bakımı/ });
    const overview = within(level('root')).getByRole('link', { name: 'Overview' });
    // Passing over a row on the way to another asks for nothing; resting on it does, and once while the answer is fresh.
    await person().hover(other);
    await person().hover(overview);
    await rest();
    expect(asked).toEqual([]);
    await person().hover(other);
    await rest();
    await person().hover(overview);
    await person().hover(other);
    await rest();
    expect(asked).toEqual([OTHER_ID]);
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}?view=board`);
    await leave(world);
  });

  test('a choice the switcher’s arrows make active is read ahead of its opening', async () => {
    const { world, asked } = await recording();
    await person().click(within(level('context')).getByRole('button', { name: /Switch project$/ }));
    await settle();
    await person().keyboard('isik');
    await settle();
    expect(asked).toContain(OTHER_ID);
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}?view=board`);
    await leave(world);
  });

  test('a project that cannot load says so in the header with Retry, opened from a row as from its address', async () => {
    let asked = 0;
    const world = await open({
      over: {
        ...twoProjects,
        project: () => {
          asked += 1;
          return Promise.reject(new Error('down'));
        },
      },
    });
    // Its own address says it first.
    expect(within(level('context')).getByRole('button', { name: 'Retry' })).toBeDefined();
    await person().click(
      within(level('context')).getByRole('button', { name: 'Back to all projects' }),
    );
    await settle();
    await person().click(within(level('root')).getByRole('link', { name: /^Işık bakımı/ }));
    await settle();
    // The chosen row's name does not stand in for a header that failed: the failure is said, with its Retry, and no pages.
    expect(within(level('context')).queryByRole('button', { name: /Switch project$/ })).toBeNull();
    expect(within(level('context')).getByRole('button', { name: 'Retry' })).toBeDefined();
    expect(within(level('context')).queryByRole('link', { name: 'List' })).toBeNull();
    expect(asked).toBeGreaterThan(1);
    await leave(world);
  });

  test('a fold is the person’s, remembered on the device', async () => {
    const first = await open({ over: twoProjects });
    await person().click(
      within(level('context')).getByRole('button', { name: 'Back to all projects' }),
    );
    await settle();
    const fold = within(level('root')).getByRole('button', { name: 'Projects' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    await person().click(fold);
    await settle();
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    await leave(first);
    const again = await open({ over: twoProjects });
    await person().click(
      within(level('context')).getByRole('button', { name: 'Back to all projects' }),
    );
    await settle();
    expect(
      within(level('root')).getByRole('button', { name: 'Projects' }).getAttribute('aria-expanded'),
    ).toBe('false');
    await leave(again);
  });
});
