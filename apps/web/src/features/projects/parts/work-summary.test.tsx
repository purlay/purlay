/**
 * The summary above a project's List and Board (G1.density, dashboard spec v1.7 §8): its open items by status, what falls due this
 * week, and the current stage's place, counted whole and then from the rows a patch told, and always the same as counted whole.
 */
import { describe, expect, test } from 'bun:test';
import { cleanup, render, renderHook } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { ProjectDetail, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { patchSnapshot, projectSnapshotKey } from '../project-store';
import { SummaryStrip } from './summary-strip';
import { summaryOf, useWorkSummary, weekEndOf } from './work-summary';

installDom();

const WORKSPACE = 'workspace-1';
const PROJECT_ID = 'project-1';
const STAGE = 'type-stage';
const TASK = 'type-task';
// Wednesday: its week runs to Sunday the 6th.
const TODAY = '2026-12-02';
const status = (
  id: string,
  name: string,
  position: number,
  category: 'open' | 'done',
  tone: string,
): object => ({
  id,
  name,
  position,
  category,
  tone,
  glyph: 'dashed',
});
const project = {
  types: [
    { id: STAGE, contains: true, glyph: 'stage' },
    { id: TASK, contains: false, glyph: 'task' },
  ],
  statuses: [
    status('todo', 'To do', 0, 'open', 'neutral'),
    status('doing', 'In progress', 1, 'open', 'blue'),
    status('review', 'In review', 2, 'open', 'violet'),
    status('done', 'Done', 3, 'done', 'green'),
  ],
} as unknown as ProjectDetail;

const stage = (n: number, over: Partial<SnapshotItem> = {}): SnapshotItem =>
  row(n, { typeId: STAGE, parentId: null, depth: 1, ...over });

function row(n: number, over: Partial<SnapshotItem> = {}): SnapshotItem {
  return {
    id: `item-${String(n).padStart(2, '0')}`,
    rank: 'V',
    number: n,
    priority: 'none',
    commentCount: 0,
    parentId: 'item-01',
    depth: 2,
    typeId: TASK,
    title: `İş ${String(n)}`,
    state: 'open',
    statusId: 'todo',
    assigneeId: null,
    startsOn: null,
    dueOn: null,
    estimateMinutes: null,
    remainingMinutes: null,
    completedAt: null,
    updatedAt: '2026-12-01T09:00:00.000Z',
    updatedBy: null,
    createdBy: null,
    ...over,
  };
}

const ITEMS: readonly SnapshotItem[] = [
  stage(1, { state: 'done', statusId: 'done' }),
  stage(2),
  stage(3),
  row(4, { state: 'done', statusId: 'done', dueOn: '2026-12-03' }),
  row(5, { statusId: 'doing', parentId: 'item-02', dueOn: '2026-12-02' }),
  row(6, { statusId: 'review', parentId: 'item-02', dueOn: '2026-12-06' }),
  row(7, { parentId: 'item-02', dueOn: '2026-12-07' }),
  row(8, { parentId: 'item-02', dueOn: '2026-12-01' }),
  // A sub-task counts as work, as the head's progress counts it.
  row(9, { parentId: 'item-05', depth: 3, statusId: 'doing', dueOn: '2026-11-30' }),
];

describe('the week a day is in', () => {
  test('ends on its Sunday, the ISO week the dashboard reads', () => {
    expect(weekEndOf('2026-11-30')).toBe('2026-12-06');
    expect(weekEndOf('2026-12-02')).toBe('2026-12-06');
    expect(weekEndOf('2026-12-06')).toBe('2026-12-06');
    expect(weekEndOf('2026-12-31')).toBe('2027-01-03');
  });
});

describe('the summary counted whole', () => {
  test('work by status, stages not counted, due from today to Sunday, and the current stage among the stages by number', () => {
    expect(summaryOf(project, ITEMS, TODAY, 'item-02')).toEqual({
      byStatus: [2, 2, 1, 1],
      dueThisWeek: 2,
      stage: { at: 2, of: 3 },
    });
  });

  test('a done item is never due, an overdue one is overdue and not due this week, and no date is neither', () => {
    const summary = summaryOf(project, ITEMS, TODAY, 'item-02');
    // Items 5 (today) and 6 (Sunday); 7 is next week, 8 and 9 are late, 4 is done.
    expect(summary.dueThisWeek).toBe(2);
  });

  test('every stage closed reads as all of them; no stage, or a project without a stage type, has no place', () => {
    const closed = ITEMS.map((item) =>
      item.typeId === STAGE ? { ...item, state: 'done' as const, statusId: 'done' } : item,
    );
    expect(summaryOf(project, closed, TODAY, undefined).stage).toEqual({ at: 3, of: 3 });
    const flat = ITEMS.filter((item) => item.typeId === TASK).map((item) => ({
      ...item,
      parentId: null,
    }));
    expect(summaryOf(project, flat, TODAY, undefined).stage).toBeNull();
    const epics = {
      ...project,
      types: [
        { id: STAGE, contains: true, glyph: 'epic' },
        { id: TASK, contains: false, glyph: 'task' },
      ],
    } as unknown as ProjectDetail;
    expect(summaryOf(epics, ITEMS, TODAY, 'item-02').stage).toBeNull();
  });

  test('an empty project has nothing open and no stage', () => {
    expect(summaryOf(project, [], TODAY, undefined)).toEqual({
      byStatus: [0, 0, 0, 0],
      dueThisWeek: 0,
      stage: null,
    });
  });
});

describe('the summary after a patch', () => {
  const seeded = (): { client: QueryClient; items: () => readonly SnapshotItem[] } => {
    const client = new QueryClient();
    const snapshot: ProjectSnapshot = { projectId: PROJECT_ID, items: [...ITEMS] };
    client.setQueryData(projectSnapshotKey(WORKSPACE, PROJECT_ID), snapshot);
    return {
      client,
      items: () =>
        client.getQueryData<ProjectSnapshot>(projectSnapshotKey(WORKSPACE, PROJECT_ID))?.items ??
        [],
    };
  };

  test('is the summary counted whole after each change, the same object while nothing it shows moved', () => {
    const { client, items } = seeded();
    const hook = renderHook(({ list, current }) => useWorkSummary(project, list, TODAY, current), {
      initialProps: { list: items(), current: 'item-02' },
    });
    const steps: readonly SnapshotItem[] = [
      row(7, { parentId: 'item-02', statusId: 'review', dueOn: '2026-12-04' }),
      row(5, { parentId: 'item-02', statusId: 'done', state: 'done', dueOn: '2026-12-02' }),
      row(8, { parentId: 'item-02', dueOn: null }),
      stage(2, { state: 'done', statusId: 'done' }),
    ];
    for (const next of steps) {
      patchSnapshot(client, WORKSPACE, PROJECT_ID, next);
      const current = next.typeId === STAGE ? 'item-03' : 'item-02';
      hook.rerender({ list: items(), current });
      expect(hook.result.current).toEqual(summaryOf(project, items(), TODAY, current));
    }
    const kept = hook.result.current;
    // A title moves nothing the summary shows: the same object, so the strip is not drawn again.
    patchSnapshot(
      client,
      WORKSPACE,
      PROJECT_ID,
      row(6, { parentId: 'item-02', statusId: 'review', dueOn: '2026-12-06', title: 'Yeni ad' }),
    );
    hook.rerender({ list: items(), current: 'item-03' });
    expect(hook.result.current).toBe(kept);
  });

  test('a new day counts the week again', () => {
    const { items } = seeded();
    const hook = renderHook(({ today }) => useWorkSummary(project, items(), today, 'item-02'), {
      initialProps: { today: TODAY },
    });
    expect(hook.result.current.dueThisWeek).toBe(2);
    hook.rerender({ today: '2026-12-07' });
    expect(hook.result.current.dueThisWeek).toBe(1);
  });
});

describe('the strip', () => {
  const strip = async (
    items: readonly SnapshotItem[],
    numbers: { done: number; total: number; overdue: number },
  ): Promise<HTMLElement> => {
    const view = render(
      <I18nProvider
        ports={{
          storage: memoryStorage(),
          languages: ['en'],
          load: () => Promise.resolve(en),
          target: { setAttribute: () => undefined },
        }}
      >
        <SummaryStrip
          project={project}
          items={items}
          today={TODAY}
          currentStageId="item-02"
          board={false}
          hiddenFinished={0}
          onShowFinished={() => undefined}
          {...numbers}
        />
      </I18nProvider>,
    );
    return await view.findByRole('group', { name: 'Project in numbers' });
  };

  test('reads the head’s numbers and its own, the bar in the order furthest along first', async () => {
    const shown = await strip(ITEMS, { done: 1, total: 6, overdue: 2 });
    expect(shown.textContent).toBe('5 open2 overdue2 due this week2 of 3 stages1 of 6 items done');
    const bar = shown.querySelector('[role="img"]');
    expect(bar?.getAttribute('aria-label')).toBe('Done 1, In review 1, In progress 2, To do 2');
    expect([...(bar?.children ?? [])].map((part) => part.className)).toEqual([
      'block h-full bg-pill-green-dot',
      'block h-full bg-pill-violet-dot',
      'block h-full bg-pill-blue-dot',
      'block h-full bg-dash-viz-track',
    ]);
    expect(shown.querySelector('b.text-pill-red-ink')?.textContent).toBe('2');
  });

  test('with nothing overdue the count is not red; with no work the bar is the empty track, and one item is singular', async () => {
    const shown = await strip([stage(2)], { done: 0, total: 0, overdue: 0 });
    expect(shown.querySelector('.text-pill-red-ink')).toBeNull();
    expect(shown.querySelector('[role="img"]')?.children.length).toBe(0);
    expect(shown.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('No items yet');
    cleanup();
    const one = await strip([stage(2), row(4)], { done: 0, total: 1, overdue: 0 });
    expect(one.textContent).toContain('0 of 1 item done');
  });

  test('each part takes its status’s tone; a done status is green whatever its tone, as the work it counts is done', async () => {
    const delivery = {
      ...project,
      statuses: [
        status('todo', 'Not started', 0, 'open', 'neutral'),
        status('doing', 'In progress', 1, 'open', 'blue'),
        status('review', 'Waiting', 2, 'open', 'amber'),
        status('done', 'Not needed', 3, 'done', 'neutral'),
      ],
    } as unknown as ProjectDetail;
    const view = render(
      <I18nProvider
        ports={{
          storage: memoryStorage(),
          languages: ['en'],
          load: () => Promise.resolve(en),
          target: { setAttribute: () => undefined },
        }}
      >
        <SummaryStrip
          project={delivery}
          items={ITEMS}
          today={TODAY}
          currentStageId="item-02"
          board={false}
          hiddenFinished={0}
          onShowFinished={() => undefined}
          done={1}
          total={6}
          overdue={2}
        />
      </I18nProvider>,
    );
    const bar = await view.findByRole('img');
    expect([...bar.children].map((part) => part.className.replace('block h-full ', ''))).toEqual([
      'bg-pill-green-dot',
      'bg-pill-amber-dot',
      'bg-pill-blue-dot',
      'bg-dash-viz-track',
    ]);
  });
});
