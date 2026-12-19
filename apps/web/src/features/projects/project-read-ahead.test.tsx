/**
 * A project's screen does not draw a guess that its reads then move (D-447): its route asks for them before the screen's code
 * has come, and the head that waits for the project draws the places the overview's row already says it has.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { MeResponse, ProjectOverview } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';

installDom();

// The screen's chunk lands only when a test lets it: until then the route draws its Suspense fallback. The first test runs
// before it has landed; every later one finds it landed (`afterEach`). The gate is shut only while this file's tests run, so
// a run that loads this file and runs none of them (another file's, a name filter, no `--isolate`) never waits on it.
let landScreen: () => void = () => undefined;
let screenGate: Promise<void> = Promise.resolve();
const real = { ...(await import('./project-screen')) };
Reflect.deleteProperty(require.cache, require.resolve('./project-screen'));
await mock.module('./project-screen', async () => {
  await screenGate;
  return real;
});

beforeAll(() => {
  screenGate = new Promise<void>((resolve) => {
    landScreen = resolve;
  });
});
afterAll(() => {
  landScreen();
});

beforeEach(() => {
  localStorage.clear();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const PROJECT_ID = '0199155c-7101-7b7f-8c11-2a4d3f9e1b70';
type Row = ProjectOverview['rows'][number];
const aRow = (over: Partial<Row>): Row => ({
  projectId: PROJECT_ID,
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
  ...over,
});
const overviewOf = (row: Row): ProjectOverview => ({
  rows: [row],
  noProjectCount: 0,
  myOpenCount: 0,
});

/** Reads that never answer: what is asked is recorded, and the screen waits as long as the test runs. */
const pending = (asked: string[], name: string) => (): Promise<never> => {
  asked.push(name);
  return new Promise<never>(() => undefined);
};

const serving = (api: Partial<Api>): Api =>
  aSignedInApi({
    me: () =>
      Promise.resolve({ ...aSession(), modules: ['chat', 'projects'] as MeResponse['modules'] }),
    workItems: () => Promise.resolve({ data: [], nextCursor: null }),
    ...api,
  });

const visit = async (
  api: Api,
  path = `/w/acme/projects/p/${PROJECT_ID}`,
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  await Promise.all([import('./no-project-screen'), import('./projects-sidebar')]);
  const view = await renderApp(<Outlet />, { path, api });
  await settle();
  return view;
};

afterEach(() => {
  landScreen();
});

describe('a project opened by its address', () => {
  test('its detail, snapshot and views are asked for while the screen’s code is still on its way', async () => {
    const asked: string[] = [];
    const view = await visit(
      serving({
        projectOverview: () => Promise.resolve(overviewOf(aRow({}))),
        project: pending(asked, 'project'),
        projectSnapshot: pending(asked, 'snapshot'),
        projectViews: pending(asked, 'views'),
      }),
    );
    // The screen has not landed: the module's fallback stands where it will be.
    expect(view.container.querySelector('[data-screen="project"]')).toBeNull();
    expect([...asked].sort()).toEqual(['project', 'snapshot', 'views']);
    view.unmount();
  });
});

describe('the head while the project is read', () => {
  const headOf = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement => {
    const head = view.container.querySelector<HTMLElement>('[data-head-place]');
    if (head === null) throw new Error('no waiting head');
    return head;
  };

  /** The project's reads never answer, so its head waits; opened from the sidebar, the overview is read before it. */
  const waitingOn = async (
    overview: () => Promise<ProjectOverview>,
    from: 'sidebar' | 'address',
  ): Promise<Awaited<ReturnType<typeof renderApp>>> => {
    const asked: string[] = [];
    const api = serving({
      projectOverview: overview,
      project: pending(asked, 'project'),
      projectSnapshot: pending(asked, 'snapshot'),
      projectViews: pending(asked, 'views'),
    });
    landScreen();
    if (from === 'address') return await visit(api);
    const view = await visit(api, '/w/acme/projects');
    const sidebar = view.getByRole('navigation', { name: 'Projects' });
    act(() => {
      within(sidebar)
        .getByRole('link', { name: /^Boş proje/ })
        .click();
    });
    await settle();
    return view;
  };

  test('a project the overview says has no due day and no work draws neither place', async () => {
    const view = await waitingOn(() => Promise.resolve(overviewOf(aRow({}))), 'sidebar');
    const head = within(headOf(view));
    expect(head.getByText('Lead')).toBeDefined();
    expect(head.queryByText('Due')).toBeNull();
    expect(head.queryByText('Progress')).toBeNull();
    view.unmount();
  });

  test('a project the overview says has a due day and work draws both', async () => {
    const view = await waitingOn(
      () => Promise.resolve(overviewOf(aRow({ dueOn: '2027-01-15', totalItems: 4, openItems: 4 }))),
      'sidebar',
    );
    const head = within(headOf(view));
    expect(head.getByText('Due')).toBeDefined();
    expect(head.getByText('Progress')).toBeDefined();
    view.unmount();
  });

  test('an overview that lands while the head waits does not change it: every place stays until the project lands', async () => {
    let answer: (overview: ProjectOverview) => void = () => undefined;
    const view = await waitingOn(
      () =>
        new Promise<ProjectOverview>((resolve) => {
          answer = resolve;
        }),
      'address',
    );
    expect(within(headOf(view)).getByText('Due')).toBeDefined();
    answer(overviewOf(aRow({})));
    await settle();
    const head = within(headOf(view));
    expect(head.getByText('Due')).toBeDefined();
    expect(head.getByText('Progress')).toBeDefined();
    view.unmount();
  });
});
