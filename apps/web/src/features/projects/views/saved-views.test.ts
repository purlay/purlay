import { describe, expect, test } from 'bun:test';
import type { ProjectViewsReceived, SavedViewReceived } from '@purlay/types';
import {
  freeName,
  mayChange,
  mayDefaultForProject,
  mayReorder,
  mayShare,
  openingId,
  readViews,
  type ViewRights,
} from './saved-views';

const ME = '0199155c-8100-7b7f-8c11-2a4d3f9e1b10';
const AYSE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b11';
const PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b12';
const viewId = (n: number): string =>
  `0199155c-8100-7b7f-8c11-2a4d3f9e1c${String(n).padStart(2, '0')}`;

const received = (n: number, over: Partial<SavedViewReceived> = {}): SavedViewReceived => ({
  id: viewId(n),
  projectId: PROJECT,
  name: `View ${String(n)}`,
  kind: 'list',
  visibility: 'personal',
  definition: { v: 1 },
  createdBy: ME,
  position: n,
  createdAt: '2026-12-04T10:00:00.000Z',
  updatedAt: '2026-12-04T10:00:00.000Z',
  ...over,
});

const answer = (
  views: readonly SavedViewReceived[],
  defaults: ProjectViewsReceived['defaults'] = { project: null, mine: null },
): ProjectViewsReceived => ({ views: [...views], defaults });

describe('the saved views as the bar reads them', () => {
  test('a view of a kind this build has not built is left out; one of a newer definition opens with none', () => {
    const read = readViews(
      answer([
        received(1),
        received(2, { kind: 'workload' }),
        received(3, { definition: { v: 2, zoom: 'week' } }),
      ]),
    );
    expect(read.views.map((view) => view.id)).toEqual([viewId(1), viewId(3)]);
    expect(read.views[0]?.definition).toEqual({ v: 1 });
    expect(read.views[1]?.definition).toBeNull();
  });

  test('a view that keeps more than this build draws is read, and marked so it is never saved over (D-431, D-432)', () => {
    const read = readViews(
      answer([
        received(1, { definition: { v: 1, sort: 'due', group: 'status' } }),
        received(2, { definition: { v: 1, sorts: [{ key: 'due', dir: 'asc' }] } }),
        received(3, { definition: { v: 1, columns: { order: ['stickers'] } } }),
        received(4, { definition: { v: 1, group: 'label' } }),
        received(5, { definition: { v: 1, sort: 'estimate' } }),
        received(7, { definition: { v: 1, columns: { order: ['due'], widths: { title: 440 } } } }),
        received(6, {
          definition: {
            v: 1,
            sorts: [
              { key: 'due', dir: 'asc' },
              { key: 'manual', dir: 'asc' },
            ],
          },
        }),
      ]),
    );
    // A chain and every stored sort key are drawn whole since D-432, columns since D-433, the grouping by labels since D-439; a
    // column this build lacks and a chain holding manual order are not.
    expect(read.views.map((view) => [view.definition === null, view.newer])).toEqual([
      [false, false],
      [false, false],
      [false, true],
      [false, false],
      [false, false],
      [false, false],
      [false, true],
    ]);
  });

  test('a project opens on the person’s default, else the project’s, else List, skipping what cannot open', () => {
    const views = [received(1), received(2, { visibility: 'shared', createdBy: AYSE })];
    expect(openingId(undefined)).toBe('list');
    expect(openingId(readViews(answer(views)))).toBe('list');
    expect(
      openingId(
        readViews(answer(views, { project: { viewId: viewId(2) }, mine: { kind: 'board' } })),
      ),
    ).toBe('board');
    expect(
      openingId(readViews(answer(views, { project: { viewId: viewId(2) }, mine: null }))),
    ).toBe(viewId(2));
    // A default of a kind not built here, or a view gone: the next step.
    expect(
      openingId(
        readViews(answer(views, { project: { kind: 'board' }, mine: { kind: 'workload' } })),
      ),
    ).toBe('board');
    expect(
      openingId(readViews(answer(views, { project: null, mine: { viewId: viewId(9) } }))),
    ).toBe('list');
  });
});

describe('who may do what with a view (D-377; the server holds the same rule)', () => {
  const member: ViewRights = { write: true, leads: false, me: ME };
  const lead: ViewRights = { write: true, leads: true, me: ME };
  const guest: ViewRights = { write: false, leads: false, me: ME };
  const read = readViews(
    answer([
      received(1),
      received(2, { visibility: 'shared', createdBy: AYSE }),
      received(3, { visibility: 'shared' }),
    ]),
  );
  const [mine, ayses, sharedByMe] = read.views;
  if (mine === undefined || ayses === undefined || sharedByMe === undefined)
    throw new Error('no views');

  test('the maker changes their own; a lead or an admin changes a shared one too; a guest changes nothing', () => {
    expect([
      mayChange(mine, member),
      mayChange(ayses, member),
      mayChange(sharedByMe, member),
    ]).toEqual([true, false, true]);
    expect(mayChange(ayses, lead)).toBe(true);
    expect([mayChange(mine, guest), mayChange(sharedByMe, guest)]).toEqual([false, false]);
  });

  test('only the maker shares a view or makes it personal again, a lead included', () => {
    expect([mayShare(mine, member), mayShare(sharedByMe, member), mayShare(ayses, lead)]).toEqual([
      true,
      true,
      false,
    ]);
  });

  test('a person orders their own views; only a lead or an admin orders the shared ones', () => {
    expect([mayReorder('personal', member), mayReorder('shared', member)]).toEqual([true, false]);
    expect(mayReorder('shared', lead)).toBe(true);
    expect(mayReorder('personal', guest)).toBe(false);
  });

  test('the project default is a lead’s or an admin’s, and only a standard or a shared view', () => {
    expect(mayDefaultForProject('board', lead)).toBe(true);
    expect(mayDefaultForProject(ayses, lead)).toBe(true);
    expect(mayDefaultForProject(mine, lead)).toBe(false);
    expect(mayDefaultForProject('board', member)).toBe(false);
  });
});

describe('a copy’s name', () => {
  const copy = (n: number): string => (n === 1 ? 'Due soon copy' : `Due soon copy ${String(n)}`);

  test('the first that is free, compared as the server compares names', () => {
    expect(freeName(copy, [])).toBe('Due soon copy');
    expect(freeName(copy, ['DUE SOON COPY'])).toBe('Due soon copy 2');
    expect(freeName(copy, ['Due soon copy', 'due  soon copy 2'])).toBe('Due soon copy 3');
  });

  test('cut to the longest name a view takes', () => {
    const long = (n: number): string => `${'a'.repeat(58)} copy${n === 1 ? '' : ` ${String(n)}`}`;
    expect(freeName(long, []).length).toBe(60);
  });
});
