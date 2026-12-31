/**
 * What a workspace's own saved view may hold (D-547, #2386): the clauses of a project's view that mean the same in every project,
 * and the projects themselves. What only one project can answer is refused, never dropped.
 */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SavedViewDefinition,
  savedViewDefinitionBytes,
  savedViewDefinitionFault,
} from './projects-views';
import {
  CreateWorkspaceViewRequest,
  UpdateWorkspaceViewRequest,
  WORKSPACE_VIEW_PROJECTS_MAX,
  WorkspaceViewDefinition,
} from './projects-workspace-views';

const id = (n: number): string => `01890a5d-ac96-774b-bcce-${String(n).padStart(12, '0')}`;
const ids = (count: number): string[] => Array.from({ length: count }, (_, at) => id(at));

const takes = (definition: unknown): boolean => Value.Check(WorkspaceViewDefinition, definition);
const verdicts = (definitions: readonly unknown[]): readonly (readonly [string, boolean])[] =>
  definitions.map((definition) => [JSON.stringify(definition), takes(definition)]);
const each = (
  definitions: readonly unknown[],
  valid: boolean,
): readonly (readonly [string, boolean])[] =>
  definitions.map((definition) => [JSON.stringify(definition), valid]);

/** Every fact all projects share, in the filter's own clauses. */
const COMMON = {
  projects: [id(1), null],
  assignees: [id(2), null],
  makers: [id(3), null],
  priorities: ['urgent', 'none'],
  due: { kind: 'range', range: 'this_week' },
  start: { kind: 'before', day: '2027-01-01' },
  estimate: { atLeast: 60, atMost: 480 },
};

describe('a workspace view’s definition (D-547)', () => {
  test('takes what every project shares: the projects, people, priority, days, estimate, finished hidden, and “or” sets of them', () => {
    const definitions = [
      { v: 1 },
      { v: 1, only: 'mine' },
      { v: 1, only: 'overdue', sort: 'due' },
      { v: 1, filter: COMMON, sort: 'created' },
      { v: 1, filter: { ...COMMON, hideFinished: true, any: [COMMON, { projects: [id(9)] }] } },
      {
        v: 1,
        fields: { hidden: ['estimate'] },
        columns: { order: ['project', 'due'], widths: { project: 240 } },
        density: 'compact',
      },
    ];
    expect(verdicts(definitions)).toEqual(each(definitions, true));
  });

  test('refuses what one project alone can answer, in the filter and in an “or” set, and what a paged list does not draw', () => {
    const oneProjects = [
      { statuses: [id(1)] },
      { types: [id(1)] },
      { labels: [id(1)] },
      { labels: [null] },
      { fields: [{ field: id(1), ticked: true }] },
    ];
    const definitions = [
      ...oneProjects.map((filter) => ({ v: 1, filter })),
      ...oneProjects.map((set) => ({ v: 1, filter: { any: [set, { assignees: [null] }] } })),
      { v: 1, filter: { blocked: true } },
      { v: 1, group: 'assignee' },
      { v: 1, lanes: { empty: 'hidden' } },
      { v: 1, calcs: { estimate: 'sum' } },
      { v: 1, sort: 'status' },
      { v: 1, sort: `f:${id(1)}` },
      { v: 1, sorts: [{ key: 'due', dir: 'asc' }] },
      { v: 1, fields: { hidden: [`f:${id(1)}`] } },
      { v: 1, columns: { order: [`f:${id(1)}`] } },
      { v: 1, columns: { widths: { [`f:${id(1)}`]: 200 } } },
      { v: 2 },
      {},
    ];
    expect(verdicts(definitions)).toEqual(each(definitions, false));
  });

  test('a project’s view does not take the projects clause: it is of one project', () => {
    expect(Value.Check(SavedViewDefinition, { v: 1, filter: { projects: [id(1)] } })).toBe(false);
  });

  test('names a project once, at least one and at most a hundred; two to five “or” sets, none of them empty', () => {
    const projects = (list: readonly unknown[]): unknown => ({ v: 1, filter: { projects: list } });
    const sets = (count: number): unknown => ({
      v: 1,
      filter: { any: Array.from({ length: count }, (_, at) => ({ projects: [id(at)] })) },
    });
    const right = [projects(ids(WORKSPACE_VIEW_PROJECTS_MAX)), sets(2), sets(5)];
    const wrong = [
      projects([]),
      projects([id(1), id(1)]),
      projects(['hepsi']),
      projects(ids(WORKSPACE_VIEW_PROJECTS_MAX + 1)),
      sets(1),
      sets(6),
      { v: 1, filter: { any: [{}, { projects: [id(1)] }] } },
    ];
    expect(verdicts(right)).toEqual(each(right, true));
    expect(verdicts(wrong)).toEqual(each(wrong, false));
  });

  test('is held to the rules of a project’s view that its shape cannot say, by the same words', () => {
    const faults = [
      { v: 1, filter: { due: { kind: 'between', from: '2027-01-02', to: '2027-01-01' } } },
      { v: 1, filter: { any: [{ estimate: { atLeast: 2, atMost: 1 } }, { projects: [null] }] } },
      { v: 1, filter: { any: [{ assignees: [] }, { projects: [null] }] } },
      { v: 1, columns: { widths: { project: 121 } } },
    ].map((definition) => {
      if (!Value.Check(WorkspaceViewDefinition, definition)) throw new Error('not its shape');
      return savedViewDefinitionFault(definition);
    });
    expect(faults).toEqual([
      'day-range-reversed',
      'estimate-range-reversed',
      'set-clause-empty',
      'width-off-step',
    ]);
  });

  test('the most projects one clause names fit the bytes a view is held to', () => {
    const definition = { v: 1, filter: { projects: ids(WORKSPACE_VIEW_PROJECTS_MAX) } };
    if (!Value.Check(WorkspaceViewDefinition, definition)) throw new Error('not its shape');
    expect(savedViewDefinitionBytes(definition)).toBeLessThanOrEqual(
      SAVED_VIEW_DEFINITION_MAX_BYTES,
    );
  });
});

describe('a make and a save of a workspace’s view', () => {
  const made = {
    id: id(1),
    name: 'Bu hafta',
    kind: 'list',
    visibility: 'shared',
    definition: { v: 1 },
  };

  test('a make is of a list, personal or shared, and names no project of its own', () => {
    expect(Value.Check(CreateWorkspaceViewRequest, made)).toBe(true);
    for (const wrong of [
      { ...made, kind: 'board' },
      { ...made, visibility: 'public' },
      { ...made, name: '' },
      { ...made, projectId: id(2) },
      { ...made, definition: { v: 1, group: 'status' } },
    ])
      expect(Value.Check(CreateWorkspaceViewRequest, wrong)).toBe(false);
  });

  test('a save says something, and nothing it does not know', () => {
    expect(Value.Check(UpdateWorkspaceViewRequest, { name: 'Gecikenler' })).toBe(true);
    expect(Value.Check(UpdateWorkspaceViewRequest, {})).toBe(false);
    expect(Value.Check(UpdateWorkspaceViewRequest, { visibility: 'shared' })).toBe(false);
  });
});
