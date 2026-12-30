import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  CreateProjectRequest,
  CreateWorkItemRequest,
  OverviewQuery,
  OverviewRow,
  PROJECTS_PER_WORKSPACE_MAX,
  PutProjectStatusesRequest,
  TemplateDefinition,
  templateDefinitionProblems,
  type TemplateFieldShape,
  type TemplateProblem,
  type TemplateShape,
  UpdateProjectRequest,
  WORK_ITEM_GLYPHS,
  STATUSES_PER_PROJECT_MAX,
  TEMPLATE_DEFINITION_MAX_BYTES,
  TEMPLATE_ITEMS_MAX,
  TEMPLATES_PER_WORKSPACE_MAX,
  TYPES_PER_PROJECT_MAX,
  UpdateWorkItemRequest,
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_TITLE_MAX,
  WORK_ITEMS_PER_PROJECT_MAX,
  WORK_ITEM_DEPTH_MAX,
  ESTIMATE_MAX_MINUTES,
  WORK_ITEMS_PER_WORKSPACE_MAX,
  WORK_ITEM_LINKS_PER_ITEM_MAX,
  PROJECT_SHAPE_NAME_MAX,
  PROJECTS_FACTS,
  PROJECTS_ITEM_STATUS_CHANGED,
  WorkItem,
  ChangedWorkItem,
  CreateProjectLabelRequest,
  LabelledWorkItem,
  LABEL_NAME_KEY_MAX,
  LABEL_NAME_MAX,
  LABELS_PER_ITEM_MAX,
  LABELS_PER_PROJECT_MAX,
  ProjectDetail,
  ProjectSnapshot,
  ReorderProjectLabelsRequest,
  SnapshotItem,
  UpdateProjectLabelRequest,
  WorkItemPage,
  WorkItemQuery,
  STATUS_GLYPHS,
  STATUS_TONES,
  STATUS_WIP_MODES,
  WIP_LIMIT_MAX,
  WIP_LIMIT_MIN,
  WORK_ITEM_PRIORITIES,
  statusLooks,
} from './projects';
import { NO_WORK_LEFT, projectHealth, type ProjectFacts } from './projects-health';
import { MyWorkQuery } from './projects-my-work';
import {
  FIELD_NAME_MAX,
  FIELD_NUMBER_DECIMALS_MAX,
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
} from './projects-fields';

const ID = '0199155c-6200-7b7f-8c11-2a4d3f9e1b70';

describe('the limits of projects', () => {
  test('each has the one value the design sets', () => {
    expect(PROJECTS_PER_WORKSPACE_MAX).toBe(500);
    expect(WORK_ITEMS_PER_WORKSPACE_MAX).toBe(50_000);
    expect(WORK_ITEMS_PER_PROJECT_MAX).toBe(5_000);
    expect(WORK_ITEM_DEPTH_MAX).toBe(3);
    expect(ESTIMATE_MAX_MINUTES).toBe(59_940);
    expect(TEMPLATES_PER_WORKSPACE_MAX).toBe(50);
    expect(TYPES_PER_PROJECT_MAX).toBe(12);
    expect(STATUSES_PER_PROJECT_MAX).toBe(12);
    expect(TEMPLATE_ITEMS_MAX).toBe(300);
    expect(TEMPLATE_DEFINITION_MAX_BYTES).toBe(65_536);
    expect(WORK_ITEM_TITLE_MAX).toBe(200);
    expect(WORK_ITEM_BODY_MAX).toBe(10_000);
  });
});

describe('a work item on the wire', () => {
  test('a new item takes a Turkish title with an emoji, and refuses what is not one line', () => {
    expect(Value.Check(CreateWorkItemRequest, { title: 'İş planı 🚀' })).toBe(true);
    expect(Value.Check(CreateWorkItemRequest, { title: 'x'.repeat(WORK_ITEM_TITLE_MAX) })).toBe(
      true,
    );
    expect(Value.Check(CreateWorkItemRequest, { title: '' })).toBe(false);
    expect(Value.Check(CreateWorkItemRequest, { title: 'x'.repeat(WORK_ITEM_TITLE_MAX + 1) })).toBe(
      false,
    );
    expect(Value.Check(CreateWorkItemRequest, { title: 'gpj\u202Eexe' })).toBe(false);
    expect(Value.Check(CreateWorkItemRequest, { title: 'two\nlines' })).toBe(false);
    expect(Value.Check(CreateWorkItemRequest, { title: 'x', status: 'open' })).toBe(false);
  });

  test('a body is plain text of at most ten thousand characters', () => {
    const at = (body: string): boolean => Value.Check(CreateWorkItemRequest, { title: 'x', body });
    expect(at('')).toBe(true);
    expect(at('a\nb'.padEnd(WORK_ITEM_BODY_MAX, 'ş'))).toBe(true);
    expect(at('x'.repeat(WORK_ITEM_BODY_MAX + 1))).toBe(false);
  });

  test('a change changes something', () => {
    expect(Value.Check(UpdateWorkItemRequest, {})).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { state: 'done' })).toBe(true);
    expect(Value.Check(UpdateWorkItemRequest, { state: 'closed' })).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { assigneeId: null })).toBe(true);
  });

  test('the list is asked for the items with no project', () => {
    expect(Value.Check(WorkItemQuery, { project: 'none' })).toBe(true);
    expect(Value.Check(WorkItemQuery, { project: 'none', state: 'open', limit: 50 })).toBe(true);
    expect(Value.Check(WorkItemQuery, { project: 'some' })).toBe(false);
    expect(Value.Check(WorkItemQuery, { status: 'open' })).toBe(false);
  });

  test('an item carries its state, not a status', () => {
    const item = {
      id: '0199155c-6200-7b7f-8c11-2a4d3f9e1b70',
      title: 'İş',
      body: '',
      bodyFormat: 'plain',
      state: 'open',
      assigneeId: null,
      createdBy: null,
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
      updatedBy: null,
      projectId: null,
      typeId: null,
      statusId: null,
      parentId: null,
      number: null,
      priority: 'none',
      depth: 1,
      rank: null,
      startsOn: null,
      dueOn: null,
      estimateMinutes: null,
      remainingMinutes: null,
      completedAt: null,
      commentCount: 0,
    };
    expect(Value.Check(WorkItem, item)).toBe(true);
    const withStatus: Record<string, unknown> = { ...item, status: 'open' };
    delete withStatus['state'];
    expect(Value.Check(WorkItem, withStatus)).toBe(false);
  });

  test('an item in a project carries its place and its due day, a day that exists', () => {
    const placed = {
      id: '0199155c-6200-7b7f-8c11-2a4d3f9e1b70',
      title: 'İş',
      body: '',
      bodyFormat: 'plain',
      state: 'open',
      assigneeId: null,
      createdBy: null,
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
      updatedBy: ID,
      projectId: ID,
      typeId: ID,
      statusId: ID,
      parentId: ID,
      number: 14,
      priority: 'urgent',
      depth: 3,
      rank: 'V0k',
      startsOn: '2028-02-01',
      dueOn: '2028-02-29',
      estimateMinutes: 90,
      remainingMinutes: 30,
      completedAt: null,
      commentCount: 4,
    };
    expect(Value.Check(WorkItem, placed)).toBe(true);
    expect(Value.Check(WorkItem, { ...placed, number: 0 })).toBe(false);
    // A rank is base-62 digits, one to forty-eight of them (design §6.28).
    expect(Value.Check(WorkItem, { ...placed, rank: 'a-b' })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, rank: '' })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, bodyFormat: 'markdown' })).toBe(true);
    expect(Value.Check(WorkItem, { ...placed, bodyFormat: 'html' })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, rank: 'V'.repeat(49) })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, commentCount: -1 })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, dueOn: '2026-02-30' })).toBe(false);
    // Three levels at most, and no fraction of a minute.
    expect(Value.Check(WorkItem, { ...placed, depth: 4 })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, depth: 0 })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, estimateMinutes: 1.5 })).toBe(false);
    expect(Value.Check(WorkItem, { ...placed, completedAt: '2028-02-29T10:00:00.000Z' })).toBe(
      true,
    );
  });

  test('a new item may be made in a project, with its type, status, parent and due day', () => {
    expect(
      Value.Check(CreateWorkItemRequest, {
        title: 'x',
        projectId: ID,
        typeId: ID,
        statusId: ID,
        parentId: ID,
        dueOn: '2026-12-01',
      }),
    ).toBe(true);
    expect(Value.Check(CreateWorkItemRequest, { title: 'x', dueOn: null })).toBe(true);
    expect(Value.Check(CreateWorkItemRequest, { title: 'x', projectId: 'none' })).toBe(false);
    expect(Value.Check(CreateWorkItemRequest, { title: 'x', dueOn: '2026-13-01' })).toBe(false);
  });

  test('a change may give a status (`status`, as the list filters by it), a parent, a project and a due day, each cleared with null but the status', () => {
    for (const change of [
      { status: ID },
      { parentId: null },
      { parentId: ID },
      { projectId: null },
      { projectId: ID },
      { dueOn: '2026-12-01' },
      { dueOn: null },
    ]) {
      expect({ change, valid: Value.Check(UpdateWorkItemRequest, change) }).toEqual({
        change,
        valid: true,
      });
    }
    expect(Value.Check(UpdateWorkItemRequest, { status: null })).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { statusId: ID })).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { dueOn: '2026-02-30' })).toBe(false);
  });

  test('the list is narrowed by project, status, assignee, parent and due days, and ordered by due day if asked', () => {
    for (const query of [
      { project: ID },
      { status: ID },
      { assignee: 'me' },
      { assignee: ID },
      { parent: ID },
      { due_from: '2026-12-01', due_to: '2026-12-31' },
      { order: 'due' },
      { order: 'due', after: `2026-12-01.${ID}` },
      { order: 'due', after: `none.${ID}` },
    ]) {
      expect({ query, valid: Value.Check(WorkItemQuery, query) }).toEqual({ query, valid: true });
    }
    for (const query of [
      { assignee: 'you' },
      { due_from: '2026-02-30' },
      { due_to: '2026-12' },
      { order: 'title' },
      { after: ID },
      { after: `someday.${ID}` },
    ]) {
      expect({ query, valid: Value.Check(WorkItemQuery, query) }).toEqual({ query, valid: false });
    }
  });

  test('the list and My work are narrowed by when an item was done, an instant written with its offset', () => {
    for (const completed_from of [
      '2026-12-01T00:00:00Z',
      '2026-12-01T00:00:00.123Z',
      '2026-12-01T03:00:00+03:00',
    ]) {
      for (const query of [{ completed_from }, { state: 'done', completed_from }]) {
        expect({ query, valid: Value.Check(WorkItemQuery, query) }).toEqual({ query, valid: true });
        expect({ query, valid: Value.Check(MyWorkQuery, query) }).toEqual({ query, valid: true });
      }
    }
    for (const completed_from of [
      '2026-12-01',
      '2026-12-01T00:00:00',
      'yesterday',
      `2026-12-01T00:00:00.${'1'.repeat(40)}Z`,
    ]) {
      const query = { completed_from };
      expect({ query, valid: Value.Check(WorkItemQuery, query) }).toEqual({ query, valid: false });
      expect({ query, valid: Value.Check(MyWorkQuery, query) }).toEqual({ query, valid: false });
    }
  });

  test('a page in due order ends at a cursor that carries the day and the id', () => {
    for (const nextCursor of [ID, `2026-12-01.${ID}`, `none.${ID}`, null]) {
      expect(Value.Check(WorkItemPage, { data: [], nextCursor })).toBe(true);
    }
    expect(Value.Check(WorkItemPage, { data: [], nextCursor: 'later' })).toBe(false);
  });
});

describe('what projects tells the build', () => {
  test('a status change is a fact of projects, dropped where its consumer is not run, with the names as a board shows them', () => {
    expect(PROJECTS_FACTS).toEqual([PROJECTS_ITEM_STATUS_CHANGED]);
    expect(PROJECTS_ITEM_STATUS_CHANGED).toMatchObject({
      type: 'projects.item-status-changed',
      owner: 'projects',
      absent: 'drop',
    });
    const change = {
      itemId: ID,
      projectId: ID,
      actorId: ID,
      fromStatus: 'Yapılacak',
      toStatus: 'Bitti',
      fromState: 'open',
      toState: 'done',
    };
    expect(Value.Check(PROJECTS_ITEM_STATUS_CHANGED.schema, change)).toBe(true);
    expect(
      Value.Check(PROJECTS_ITEM_STATUS_CHANGED.schema, {
        ...change,
        projectId: null,
        fromStatus: null,
        toStatus: null,
      }),
    ).toBe(true);
    // The name is held to its characters where it is written; the fact takes any name that fits there, 40 emoji too.
    expect(
      Value.Check(PROJECTS_ITEM_STATUS_CHANGED.schema, {
        ...change,
        toStatus: '\u{1F680}'.repeat(PROJECT_SHAPE_NAME_MAX),
      }),
    ).toBe(true);
    expect(
      Value.Check(PROJECTS_ITEM_STATUS_CHANGED.schema, {
        ...change,
        toStatus: 'x'.repeat(PROJECT_SHAPE_NAME_MAX * 2 + 1),
      }),
    ).toBe(false);
  });
});

describe('a project on the wire', () => {
  test('a new one names its template and takes a Turkish name with an emoji; its dates are days that exist', () => {
    const made = { templateId: 'simple-list', name: 'Proje İşleri 🚀' };
    expect(Value.Check(CreateProjectRequest, made)).toBe(true);
    expect(
      Value.Check(CreateProjectRequest, { ...made, startsOn: '2028-02-29', dueOn: null }),
    ).toBe(true);
    expect(Value.Check(CreateProjectRequest, { ...made, startsOn: '2026-02-30' })).toBe(false);
    expect(Value.Check(CreateProjectRequest, { ...made, name: 'gpj\u202Eexe' })).toBe(false);
    expect(Value.Check(CreateProjectRequest, { ...made, name: 'x'.repeat(121) })).toBe(false);
    expect(Value.Check(CreateProjectRequest, { name: 'No template' })).toBe(false);
  });

  test('a change changes something, and a list of statuses is not empty', () => {
    expect(Value.Check(UpdateProjectRequest, {})).toBe(false);
    expect(Value.Check(UpdateProjectRequest, { archived: true })).toBe(true);
    expect(Value.Check(PutProjectStatusesRequest, { statuses: [] })).toBe(false);
    expect(
      Value.Check(PutProjectStatusesRequest, {
        statuses: [{ name: 'Yapılacak', category: 'open' }],
      }),
    ).toBe(true);
  });

  test('a template definition names its types, statuses and items by keys, and an item’s date by an offset', () => {
    const definition = {
      version: 1,
      types: [{ key: 'stage', name: 'Aşama', glyph: 'stage', contains: true }],
      statuses: [{ key: 'done', name: 'Bitti', category: 'done' }],
      items: [{ key: 'plan', typeKey: 'stage', title: 'Plan', dueOffsetDays: 14 }],
    };
    expect(Value.Check(TemplateDefinition, definition)).toBe(true);
    expect(
      Value.Check(TemplateDefinition, {
        ...definition,
        items: [{ key: 'plan', typeKey: 'stage', title: 'Plan', dueOffsetDays: -1 }],
      }),
    ).toBe(false);
    expect(Value.Check(TemplateDefinition, { ...definition, version: 4 })).toBe(false);
  });

  test('version 2 may link two of its items, blocking or related, by their keys (design §6.2)', () => {
    const linked = {
      version: 2,
      types: [{ key: 'stage', name: 'Aşama', glyph: 'stage', contains: true }],
      statuses: [{ key: 'done', name: 'Bitti', category: 'done' }],
      items: [
        { key: 'plan', typeKey: 'stage', title: 'Plan' },
        { key: 'trial', typeKey: 'stage', title: 'Deneme' },
      ],
      links: [{ kind: 'blocks', fromKey: 'plan', toKey: 'trial' }],
    };
    expect(Value.Check(TemplateDefinition, linked)).toBe(true);
    expect(
      Value.Check(TemplateDefinition, {
        ...linked,
        links: [{ kind: 'relates', fromKey: 'plan', toKey: 'trial' }],
      }),
    ).toBe(true);
    expect(
      Value.Check(TemplateDefinition, {
        ...linked,
        links: [{ kind: 'blocked_by', fromKey: 'plan', toKey: 'trial' }],
      }),
    ).toBe(false);
  });

  test('version 2 adds a start offset and an estimate, and is read beside version 1 (D-366)', () => {
    const second = {
      version: 2,
      types: [{ key: 'task', name: 'İş', glyph: 'task', contains: false }],
      statuses: [{ key: 'done', name: 'Bitti', category: 'done' }],
      items: [
        {
          key: 'plan',
          typeKey: 'task',
          title: 'Plan',
          startOffsetDays: 0,
          dueOffsetDays: 14,
          estimateMinutes: 90,
        },
      ],
    };
    expect(Value.Check(TemplateDefinition, second)).toBe(true);
    const item = second.items[0];
    for (const wrong of [
      { ...item, startOffsetDays: 1.5 },
      { ...item, estimateMinutes: ESTIMATE_MAX_MINUTES + 1 },
      { ...item, estimateMinutes: -1 },
    ]) {
      expect(Value.Check(TemplateDefinition, { ...second, items: [wrong] })).toBe(false);
    }
  });
});

describe('what the approved screens add to an item and a project (design §6.26)', () => {
  test('a priority is one of five, none the lowest, and only those are taken, made, changed or asked for', () => {
    expect(WORK_ITEM_PRIORITIES).toEqual(['none', 'low', 'medium', 'high', 'urgent']);
    for (const priority of WORK_ITEM_PRIORITIES) {
      expect(Value.Check(CreateWorkItemRequest, { title: 'İş', priority })).toBe(true);
      expect(Value.Check(UpdateWorkItemRequest, { priority })).toBe(true);
      expect(Value.Check(WorkItemQuery, { priority })).toBe(true);
    }
    for (const wrong of ['critical', 'Urgent', '', 3]) {
      expect(Value.Check(UpdateWorkItemRequest, { priority: wrong })).toBe(false);
      expect(Value.Check(WorkItemQuery, { priority: wrong })).toBe(false);
    }
  });

  test('the priorities are the ones the database lets an item hold, in its order', () => {
    const migration = readFileSync(
      'packages/db/migrations/projects/0012_projects_priority.sql',
      'utf8',
    );
    const known = /ENUM \(([^)]*)\)/.exec(migration)?.[1] ?? '';
    expect([...known.matchAll(/'([a-z]+)'/g)].map((match) => match[1])).toEqual([
      ...WORK_ITEM_PRIORITIES,
    ]);
  });

  test('a key given on a make or a change is capitals and digits, a letter first, two to ten; an item is asked for by its key', () => {
    const made = { templateId: 'simple-list', name: 'İzmir şube' };
    for (const key of ['IZM', 'A1', 'ABCDEFGHIJ'])
      expect(Value.Check(CreateProjectRequest, { ...made, key })).toBe(true);
    for (const key of ['izm', 'İZM', 'A', 'ABCDEFGHIJK', '1AB', 'IZ M', 'IZM-1'])
      expect(Value.Check(UpdateProjectRequest, { key })).toBe(false);
    expect(Value.Check(WorkItemQuery, { key: 'IZM-14' })).toBe(true);
    for (const key of ['IZM-0', 'IZM-014', 'izm-14', 'IZM', 'IZM-1234567890'])
      expect(Value.Check(WorkItemQuery, { key })).toBe(false);
  });

  test('a status looks by its place among its category’s: the first open not started, the last of three nearly there, done finished', () => {
    const open = { category: 'open' } as const;
    const done = { category: 'done' } as const;
    expect(statusLooks([open, done])).toEqual([
      { tone: 'neutral', glyph: 'dashed' },
      { tone: 'green', glyph: 'check' },
    ]);
    expect(statusLooks([open, open, done])).toEqual([
      { tone: 'neutral', glyph: 'dashed' },
      { tone: 'blue', glyph: 'half' },
      { tone: 'green', glyph: 'check' },
    ]);
    expect(statusLooks([open, open, open, done, open, done])).toEqual([
      { tone: 'neutral', glyph: 'dashed' },
      { tone: 'blue', glyph: 'half' },
      { tone: 'blue', glyph: 'half' },
      { tone: 'green', glyph: 'check' },
      { tone: 'violet', glyph: 'three_quarters' },
      { tone: 'green', glyph: 'check' },
    ]);
    expect(statusLooks([])).toEqual([]);
  });

  test('the tones and glyphs a status may have are the ones the database lets it hold', () => {
    const looks = readFileSync(
      'packages/db/migrations/projects/0014_projects_status_looks.sql',
      'utf8',
    );
    // Teal and pink widened the tones, and the limit's modes came, with `projects/0028` (D-396).
    const limits = readFileSync(
      'packages/db/migrations/projects/0028_projects_status_wip.sql',
      'utf8',
    );
    const listed = (migration: string, column: string): (string | undefined)[] => {
      // The last check of the file: a rollback in its comment names the narrower list before it.
      const known =
        [...migration.matchAll(new RegExp(`CHECK \\(${column} IN \\(([^)]*)\\)\\)`, 'g'))].at(
          -1,
        )?.[1] ?? '';
      return [...known.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
    };
    expect(listed(limits, 'tone')).toEqual([...STATUS_TONES]);
    expect(listed(looks, 'glyph')).toEqual([...STATUS_GLYPHS]);
    expect(listed(limits, 'wip_mode')).toEqual([...STATUS_WIP_MODES]);
    expect(limits).toContain(
      `CHECK (wip_limit BETWEEN ${String(WIP_LIMIT_MIN)} AND ${String(WIP_LIMIT_MAX)})`,
    );
    expect(
      Value.Check(PutProjectStatusesRequest, {
        statuses: [{ name: 'Bekliyor', category: 'open', tone: 'amber', glyph: 'half' }],
      }),
    ).toBe(true);
    expect(
      Value.Check(PutProjectStatusesRequest, {
        statuses: [{ name: 'Bekliyor', category: 'open', tone: 'orange' }],
      }),
    ).toBe(false);
    // A limit is a whole number from 1 to 99 or none, its mode soft or hard (D-396).
    const limited = (limit: unknown): boolean =>
      Value.Check(PutProjectStatusesRequest, {
        statuses: [{ name: 'Sürüyor', category: 'open', wipLimit: limit, wipMode: 'hard' }],
      });
    expect([1, 99, null].map(limited)).toEqual([true, true, true]);
    expect([0, 100, 2.5, '3'].map(limited)).toEqual([false, false, false, false]);
  });
});

describe('what is wrong with a template, each problem by its name (D-366)', () => {
  const shape = (
    items: TemplateShape['items'],
    extra: Partial<TemplateShape> = {},
  ): TemplateShape => ({
    types: [
      { key: 'stage', contains: true },
      { key: 'task', contains: false },
    ],
    statuses: [
      { key: 'todo', category: 'open' },
      { key: 'done', category: 'done' },
    ],
    items,
    ...extra,
  });
  const fine: TemplateShape['items'] = [
    { key: 'plan', typeKey: 'stage', startOffsetDays: 0, dueOffsetDays: 14 },
    { key: 'brief', typeKey: 'task', parentKey: 'plan' },
    { key: 'page', typeKey: 'task', parentKey: 'brief', estimateMinutes: 60 },
  ];

  test('three levels with a container on top, dated in order, is nothing wrong', () => {
    expect(templateDefinitionProblems(shape(fine))).toEqual([]);
  });

  test('each problem is named once, whatever else is wrong', () => {
    const many = (count: number, prefix: string): { readonly key: string }[] =>
      Array.from({ length: count }, (_, at) => ({ key: `${prefix}${String(at)}` }));
    const cases: readonly [TemplateProblem, TemplateShape][] = [
      [
        'types',
        shape(fine, {
          types: [
            { key: 'stage', contains: true },
            { key: 'task', contains: false },
            ...many(11, 't').map((type) => ({ ...type, contains: false })),
          ],
        }),
      ],
      [
        'statuses',
        shape(fine, {
          statuses: [
            ...many(12, 's').map((s) => ({ ...s, category: 'open' as const })),
            { key: 'done', category: 'done' as const },
          ],
        }),
      ],
      ['items', shape(many(301, 'i').map((i) => ({ ...i, typeKey: 'task' })))],
      ['no-done-status', shape(fine, { statuses: [{ key: 'todo', category: 'open' }] })],
      ['no-open-status', shape(fine, { statuses: [{ key: 'done', category: 'done' }] })],
      [
        'container-below-top',
        shape([
          { key: 'plan', typeKey: 'stage' },
          { key: 'inner', typeKey: 'stage', parentKey: 'plan' },
        ]),
      ],
      ['too-deep', shape([...fine, { key: 'fourth', typeKey: 'task', parentKey: 'page' }])],
      ['repeated-key', shape([...fine, { key: 'plan', typeKey: 'task' }])],
      [
        'repeated-key',
        shape(fine, {
          types: [
            { key: 'stage', contains: true },
            { key: 'task', contains: false },
            { key: 'task', contains: false },
          ],
        }),
      ],
      ['unknown-key', shape([{ key: 'x', typeKey: 'epic' }])],
      ['unknown-key', shape([{ key: 'x', typeKey: 'task', parentKey: 'nowhere' }])],
      ['offset', shape([{ key: 'x', typeKey: 'task', dueOffsetDays: -1 }])],
      ['offset', shape([{ key: 'x', typeKey: 'task', startOffsetDays: 2.5 }])],
      [
        'estimate',
        shape([{ key: 'x', typeKey: 'task', estimateMinutes: ESTIMATE_MAX_MINUTES + 1 }]),
      ],
      [
        'start-after-due',
        shape([{ key: 'x', typeKey: 'task', startOffsetDays: 15, dueOffsetDays: 14 }]),
      ],
      ['unknown-key', shape(fine, { links: [{ kind: 'blocks', fromKey: 'plan', toKey: 'x' }] })],
      ['link', shape(fine, { links: [{ kind: 'relates', fromKey: 'brief', toKey: 'brief' }] })],
      [
        'link',
        shape([...fine, { key: 'trial', typeKey: 'stage' }], {
          links: [
            { kind: 'blocks', fromKey: 'plan', toKey: 'trial' },
            { kind: 'relates', fromKey: 'trial', toKey: 'plan' },
          ],
        }),
      ],
      // A blocking link between an item and an item under it waits on itself: a parent waits for its children.
      ['link', shape(fine, { links: [{ kind: 'blocks', fromKey: 'page', toKey: 'plan' }] })],
      ['link', shape(fine, { links: [{ kind: 'blocks', fromKey: 'plan', toKey: 'page' }] })],
      // Trial blocks Brief, which Plan waits for, and Plan blocks Test, which Trial waits for: a circle through two parents.
      [
        'link',
        shape(
          [
            ...fine,
            { key: 'trial', typeKey: 'stage' },
            { key: 'test', typeKey: 'task', parentKey: 'trial' },
          ],
          {
            links: [
              { kind: 'blocks', fromKey: 'trial', toKey: 'brief' },
              { kind: 'blocks', fromKey: 'plan', toKey: 'test' },
            ],
          },
        ),
      ],
      [
        'link',
        shape(
          [
            { key: 'hub', typeKey: 'task' },
            ...many(WORK_ITEM_LINKS_PER_ITEM_MAX + 1, 'n').map((n) => ({ ...n, typeKey: 'task' })),
          ],
          {
            links: many(WORK_ITEM_LINKS_PER_ITEM_MAX + 1, 'n').map((n) => ({
              kind: 'relates' as const,
              fromKey: 'hub',
              toKey: n.key,
            })),
          },
        ),
      ],
      // A loop of parents is never a tree: it is deeper than any level.
      [
        'too-deep',
        shape([
          { key: 'a', typeKey: 'task', parentKey: 'b' },
          { key: 'b', typeKey: 'task', parentKey: 'a' },
        ]),
      ],
    ];
    for (const [problem, definition] of cases) {
      expect({ problem, found: templateDefinitionProblems(definition) }).toEqual({
        problem,
        found: [problem],
      });
    }
  });

  test('a chain of blocking links and a related pair under one stage is nothing wrong', () => {
    expect(
      templateDefinitionProblems(
        shape(
          [
            ...fine,
            { key: 'trial', typeKey: 'stage' },
            { key: 'test', typeKey: 'task', parentKey: 'trial' },
          ],
          {
            links: [
              { kind: 'blocks', fromKey: 'plan', toKey: 'trial' },
              { kind: 'blocks', fromKey: 'page', toKey: 'test' },
              { kind: 'relates', fromKey: 'brief', toKey: 'page' },
            ],
          },
        ),
      ),
    ).toEqual([]);
  });

  test('fields (D-457 point 14): eight of every kind’s shape, Turkish words in either form, is nothing wrong', () => {
    const fields: TemplateFieldShape[] = [
      { key: 'customer', name: { en: 'Customer', tr: 'Müşteri' }, kind: 'text' },
      {
        key: 'amount',
        name: 'Tutar',
        kind: 'number',
        number: { style: 'currency', currency: 'TRY', decimals: FIELD_NUMBER_DECIMALS_MAX },
      },
      { key: 'share', name: 'Pay', kind: 'number', number: { style: 'percent', decimals: 0 } },
      {
        key: 'region',
        name: { en: 'Region', tr: 'İl' },
        kind: 'select',
        options: Array.from({ length: FIELD_OPTIONS_MAX }, (_, at) => ({
          name: `Seçenek ${String(at)}`,
        })),
      },
      { key: 'teams', name: 'Ekipler', kind: 'multi_select' },
      { key: 'review', name: 'Gözden geçirme', kind: 'date' },
      { key: 'legal', name: 'Hukuk onayı', kind: 'checkbox' },
      { key: 'link', name: 'Sözleşme bağlantısı', kind: 'url' },
    ];
    expect(fields).toHaveLength(FIELDS_PER_PROJECT_MAX);
    expect(templateDefinitionProblems(shape(fine, { fields }))).toEqual([]);
    expect(templateDefinitionProblems(shape(fine, { fields: [] }))).toEqual([]);
  });

  test('each problem of a field is named once: too many, too many options, a setting of another kind, a name that does not fit, a name or key twice', () => {
    const text = (key: string, name: TemplateFieldShape['name'] = key): TemplateFieldShape => ({
      key,
      name,
      kind: 'text',
    });
    const options = (...names: string[]): TemplateFieldShape => ({
      key: 'choice',
      name: 'Seçim',
      kind: 'select',
      options: names.map((name) => ({ name })),
    });
    const cases: readonly [TemplateProblem, readonly TemplateFieldShape[]][] = [
      [
        'fields',
        Array.from({ length: FIELDS_PER_PROJECT_MAX + 1 }, (_, at) => text(`f${String(at)}`)),
      ],
      [
        'options',
        [options(...Array.from({ length: FIELD_OPTIONS_MAX + 1 }, (_, at) => `o${String(at)}`))],
      ],
      ['repeated-key', [text('same', 'Bir'), text('same', 'İki')]],
      // Options only on a select or a multi-select; a look only on a number, which must have one the table holds.
      ['field-settings', [{ ...text('note'), options: [{ name: 'Bir' }] }]],
      ['field-settings', [{ ...text('note'), number: { style: 'plain', decimals: 0 } }]],
      ['field-settings', [{ key: 'amount', name: 'Tutar', kind: 'number' }]],
      [
        'field-settings',
        [{ key: 'amount', name: 'Tutar', kind: 'number', number: { style: 'plain', decimals: 5 } }],
      ],
      [
        'field-settings',
        [
          {
            key: 'amount',
            name: 'Tutar',
            kind: 'number',
            number: { style: 'currency', currency: 'try', decimals: 2 },
          },
        ],
      ],
      ['field-name', [text('blank', ' \u200B ')]],
      ['field-name', [text('long', 'ş'.repeat(FIELD_NAME_MAX + 1))]],
      ['field-name', [text('english', { en: 'Fine', tr: '' })]],
      ['field-name', [options('Bir', 'x'.repeat(FIELD_NAME_MAX + 1))]],
      // The API's `name` format: a line feed, a NUL and a bidi override are refused, in either language, on an option too.
      ['field-name', [text('lines', 'Belge\nbağlantısı')]],
      ['field-name', [text('nul', 'Ortam\u0000')]],
      ['field-name', [text('bidi', { en: 'Environment', tr: 'Ortam\u202E' })]],
      ['field-name', [options('Canlı', 'Te\u2066st')]],
      // The API's folding: İ, I and ı are one letter, and a name's edges are not part of it.
      ['repeated-name', [text('city', 'İZMİR'), text('town', 'izmir ')]],
      [
        'repeated-name',
        [text('a', { en: 'Owner', tr: 'Sahip' }), text('b', { en: 'Lead', tr: 'SAHİP' })],
      ],
      ['repeated-name', [options('Işık', 'ışık')]],
    ];
    for (const [problem, fields] of cases) {
      expect({ problem, found: templateDefinitionProblems(shape(fine, { fields })) }).toEqual({
        problem,
        found: [problem],
      });
    }
    // The same words in two fields' options, or in two languages of one name, are not one name twice.
    expect(
      templateDefinitionProblems(
        shape(fine, {
          fields: [
            { ...options('Evet', 'Hayır'), key: 'one', name: 'Bir' },
            { ...options('Evet', 'Hayır'), key: 'two', name: { en: 'Two', tr: 'two' } },
          ],
        }),
      ),
    ).toEqual([]);
  });

  test('version 3 carries fields with their options in order, and the contract holds their shapes (D-457 point 14)', () => {
    const third = {
      version: 3,
      types: [{ key: 'task', name: 'İş', glyph: 'task', contains: false }],
      statuses: [{ key: 'done', name: 'Bitti', category: 'done' }],
      items: [],
      fields: [
        {
          key: 'amount',
          name: 'Tutar',
          kind: 'number',
          number: { style: 'currency', currency: 'TRY', decimals: 2 },
        },
        {
          key: 'region',
          name: 'İl',
          kind: 'multi_select',
          options: [{ name: 'İzmir', tone: 'teal' }, { name: 'Iğdır' }],
        },
        { key: 'legal', name: 'Hukuk onayı', kind: 'checkbox' },
      ],
    };
    expect(Value.Check(TemplateDefinition, third)).toBe(true);
    // Version 2 and 1 stay readable, a fourth is not one.
    expect(Value.Check(TemplateDefinition, { ...third, version: 2, fields: undefined })).toBe(true);
    expect(Value.Check(TemplateDefinition, { ...third, version: 4 })).toBe(false);
    const field = (wrong: unknown): boolean =>
      Value.Check(TemplateDefinition, { ...third, fields: [wrong] });
    expect(field({ key: 'x', name: 'X', kind: 'formula' })).toBe(false);
    expect(field({ key: 'x', name: '', kind: 'text' })).toBe(false);
    expect(field({ key: 'x', name: 'X', kind: 'number' })).toBe(false);
    expect(
      field({ key: 'x', name: 'X', kind: 'select', options: [{ name: 'A', tone: 'orange' }] }),
    ).toBe(false);
    expect(
      field({
        key: 'x',
        name: 'X',
        kind: 'select',
        options: Array.from({ length: FIELD_OPTIONS_MAX + 1 }, (_, at) => ({ name: String(at) })),
      }),
    ).toBe(false);
    expect(
      Value.Check(TemplateDefinition, {
        ...third,
        fields: Array.from({ length: FIELDS_PER_PROJECT_MAX + 1 }, (_, at) => ({
          key: `f${String(at)}`,
          name: `F${String(at)}`,
          kind: 'text',
        })),
      }),
    ).toBe(false);
  });

  test('a definition past its octets is named, counted as UTF-8', () => {
    const title = 'ş'.repeat(200);
    const items = Array.from({ length: 200 }, (_, at) => ({
      key: `item-${String(at)}`,
      typeKey: 'task',
      title,
    }));
    expect(templateDefinitionProblems(shape(items))).toEqual(['size']);
  });

  test('the glyphs a type may have are the ones the database lets a type hold, the epic among them', () => {
    // The last migration that wrote the check: `0006` widened `0003`'s with the epic.
    const migration = readFileSync(
      'packages/db/migrations/projects/0006_projects_depth.sql',
      'utf8',
    );
    const known = /CHECK \(glyph IN \(([^)]*)\)\)/.exec(migration)?.[1] ?? '';
    expect([...known.matchAll(/'([a-z]+)'/g)].map((match) => match[1])).toEqual([
      ...WORK_ITEM_GLYPHS,
    ]);
  });
});

describe('the overview on the wire', () => {
  test('its query is the viewer’s day, a day that exists, and nothing else', () => {
    expect(Value.Check(OverviewQuery, { today: '2026-11-29' })).toBe(true);
    expect(Value.Check(OverviewQuery, { today: '2026-02-30' })).toBe(false);
    expect(Value.Check(OverviewQuery, {})).toBe(false);
    expect(Value.Check(OverviewQuery, { today: '2026-11-29', limit: 5 })).toBe(false);
  });

  test('a row carries every health and reason the rule gives', () => {
    const none: ProjectFacts = {
      dueOn: null,
      items: 0,
      openItems: 0,
      tasks: 0,
      openTasks: 0,
      openTaskDueDates: [],
      openStages: [],
      firstOpenTask: null,
      lastCompletedAt: null,
      work: NO_WORK_LEFT,
      firstCrossProjectBlocker: null,
      blockedBy: [],
    };
    const stage = {
      id: 's',
      number: 1,
      title: 'Trial',
      createdAt: '2026-11-01T00:00:00.000Z',
      openChildren: 2,
      work: NO_WORK_LEFT,
    };
    const facts: readonly ProjectFacts[] = [
      none,
      { ...none, items: 2, tasks: 2 },
      { ...none, dueOn: '2026-11-20' },
      { ...none, items: 1, openItems: 1, openStages: [{ ...stage, dueOn: '2026-11-21' }] },
      {
        ...none,
        items: 3,
        openItems: 3,
        tasks: 3,
        openTasks: 3,
        openTaskDueDates: [{ dueOn: '2026-11-25', count: 3 }],
      },
      { ...none, items: 1, openItems: 1, openStages: [{ ...stage, dueOn: '2026-12-02' }] },
      { ...none, items: 1, openItems: 1, tasks: 1, openTasks: 1, dueOn: '2026-12-03' },
    ];
    const healths = facts.map((fact) => projectHealth(fact, '2026-11-29'));
    expect(healths.map((health) => health.reason?.code ?? null)).toEqual([
      null,
      'all_done',
      'project_overdue',
      'stage_overdue',
      'items_overdue',
      'stage_due_soon',
      'project_due_soon',
    ]);
    for (const health of healths) {
      const row = {
        projectId: '0199155c-6200-7b7f-8c11-000000000001',
        name: 'Proje İşleri 🚀',
        leadId: null,
        health: health.health,
        reason: health.reason,
        stage: health.currentStage?.title ?? null,
        stageDueOn: health.currentStage?.dueOn ?? null,
        dueOn: '2026-12-01',
        date: health.date,
        daysOver: health.daysOver,
        openItems: health.openItems,
        overdueItems: health.overdueItems,
        totalItems: 3,
        doneItems: 0,
        containerItems: 0,
        finishedAt: health.finishedAt,
      };
      expect(Value.Check(OverviewRow, row)).toBe(true);
    }
  });
});

describe('a project’s labels (D-439)', () => {
  const name = (length: number): string => 'ş'.repeat(length);

  test('a project holds a hundred, an item wears ten, a name is one to forty characters', () => {
    expect(LABELS_PER_PROJECT_MAX).toBe(100);
    expect(LABELS_PER_ITEM_MAX).toBe(10);
    expect(LABEL_NAME_MAX).toBe(40);
  });

  test('the database holds a label to the same tones, name and key lengths, and an item to the same ten places', () => {
    const migration = readFileSync(
      'packages/db/migrations/projects/0029_projects_labels.sql',
      'utf8',
    );
    const tones = /CHECK \(tone IN \(([^)]*)\)\)/.exec(migration)?.[1] ?? '';
    expect([...tones.matchAll(/'([a-z_]+)'/g)].map((match) => match[1])).toEqual([...STATUS_TONES]);
    expect(migration).toContain(
      `CHECK (char_length(name) BETWEEN 1 AND ${String(LABEL_NAME_MAX)})`,
    );
    expect(migration).toContain(
      `CHECK (char_length(name_key) BETWEEN 1 AND ${String(LABEL_NAME_KEY_MAX)})`,
    );
    expect(migration).toContain(
      `CHECK (position BETWEEN 0 AND ${String(LABELS_PER_ITEM_MAX - 1)})`,
    );
  });

  test('a label is made with an id, a name of one line and maybe a tone, and changed by a name or a tone', () => {
    expect(Value.Check(CreateProjectLabelRequest, { id: ID, name: 'Acil' })).toBe(true);
    expect(Value.Check(CreateProjectLabelRequest, { id: ID, name: name(40), tone: 'pink' })).toBe(
      true,
    );
    for (const wrong of [
      { id: ID, name: '' },
      { id: ID, name: name(41) },
      { id: ID, name: 'İki\nsatır' },
      { id: ID, name: 'Turuncu', tone: 'orange' },
      { id: 'not-an-id', name: 'Acil' },
      { name: 'Acil' },
      { id: ID, name: 'Acil', position: 1 },
    ])
      expect({ wrong, valid: Value.Check(CreateProjectLabelRequest, wrong) }).toEqual({
        wrong,
        valid: false,
      });
    expect(Value.Check(UpdateProjectLabelRequest, { name: 'Bekliyor' })).toBe(true);
    expect(Value.Check(UpdateProjectLabelRequest, { tone: 'teal' })).toBe(true);
    expect(Value.Check(UpdateProjectLabelRequest, {})).toBe(false);
    expect(Value.Check(ReorderProjectLabelsRequest, { ids: [ID] })).toBe(true);
    expect(Value.Check(ReorderProjectLabelsRequest, { ids: [ID, ID] })).toBe(false);
  });

  test('an item’s labels are given whole, in order, each once, ten at most; none clears them', () => {
    const ids = (count: number): string[] =>
      Array.from(
        { length: count },
        (_, at) => `0199155c-6200-7b7f-8c11-2a4d3f9e1b${String(at).padStart(2, '0')}`,
      );
    expect(Value.Check(UpdateWorkItemRequest, { labelIds: [] })).toBe(true);
    expect(Value.Check(UpdateWorkItemRequest, { labelIds: ids(10) })).toBe(true);
    expect(Value.Check(UpdateWorkItemRequest, { labelIds: ids(11) })).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { labelIds: [ID, ID] })).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { labelIds: ['acil'] })).toBe(false);
    expect(Value.Check(UpdateWorkItemRequest, { labelIds: null })).toBe(false);
  });

  test('a snapshot names a project’s labels once, and an item its own by their places in that list', () => {
    const item = {
      id: ID,
      number: 1,
      parentId: null,
      depth: 1,
      rank: 'V',
      typeId: ID,
      title: 'İş',
      state: 'open',
      priority: 'none',
      statusId: ID,
      assigneeId: null,
      startsOn: null,
      dueOn: null,
      estimateMinutes: null,
      remainingMinutes: null,
      completedAt: null,
      updatedAt: '2026-12-18T09:00:00.000Z',
      updatedBy: null,
      createdBy: null,
      commentCount: 0,
    };
    expect(Value.Check(SnapshotItem, item)).toBe(true);
    expect(Value.Check(SnapshotItem, { ...item, labelRefs: [2, 0] })).toBe(true);
    expect(Value.Check(SnapshotItem, { ...item, labelRefs: [-1] })).toBe(false);
    expect(Value.Check(SnapshotItem, { ...item, labelRefs: [0.5] })).toBe(false);
    expect(
      Value.Check(ProjectSnapshot, {
        projectId: ID,
        items: [{ ...item, labelRefs: [0] }],
        labels: [{ id: ID, name: 'Acil', tone: 'red' }],
      }),
    ).toBe(true);
    expect(
      Value.Check(ChangedWorkItem, {
        ...item,
        body: '',
        bodyFormat: 'plain',
        createdAt: '2026-12-18T09:00:00.000Z',
        projectId: ID,
        labelIds: [ID],
        previousUpdatedBy: null,
      }),
    ).toBe(true);
    expect(
      Value.Check(LabelledWorkItem, {
        ...item,
        body: '',
        bodyFormat: 'plain',
        createdAt: '2026-12-18T09:00:00.000Z',
        projectId: ID,
        labelIds: [],
      }),
    ).toBe(true);
  });
});

describe('a project’s own fields on an item and in its snapshot (D-457)', () => {
  const OTHER = '01890a5d-ac96-774b-bcce-b302099a8058';

  test('an item’s change names values by field id, each a value a field may take or null; nothing else', () => {
    expect(
      Value.Check(UpdateWorkItemRequest, {
        fieldValues: { [ID]: 'Acme', [OTHER]: null },
      }),
    ).toBe(true);
    for (const value of [12.5, true, false, [ID], [], '2027-02-28'])
      expect({
        value,
        valid: Value.Check(UpdateWorkItemRequest, { fieldValues: { [ID]: value } }),
      }).toEqual({
        value,
        valid: true,
      });
    for (const fieldValues of [
      { acme: 'x' },
      { [ID.toUpperCase()]: 'x' },
      { [ID]: { nested: true } },
      { [ID]: [ID, ID] },
      // Past the longest value of any kind even in UTF-16 units; each kind's own bound is `fieldValueFits`'s.
      { [ID]: 'x'.repeat(1001) },
      null,
    ])
      expect({ fieldValues, valid: Value.Check(UpdateWorkItemRequest, { fieldValues }) }).toEqual({
        fieldValues,
        valid: false,
      });
  });

  test('a snapshot names the fields once and an item’s values by their places; the answers name them by id', () => {
    const item = {
      id: ID,
      number: 1,
      parentId: null,
      depth: 1,
      rank: 'V',
      typeId: ID,
      title: 'İş',
      state: 'open',
      priority: 'none',
      statusId: ID,
      assigneeId: null,
      startsOn: null,
      dueOn: null,
      estimateMinutes: null,
      remainingMinutes: null,
      completedAt: null,
      updatedAt: '2026-12-18T09:00:00.000Z',
      updatedBy: null,
      createdBy: null,
      commentCount: 0,
    };
    const values = { '0': 'Acme', '1': 1250.5, '2': [1, 0], '3': true, '19': '2027-01-04' };
    expect(Value.Check(SnapshotItem, { ...item, values })).toBe(true);
    for (const key of ['-1', '01', '20x', 'a', '100'])
      expect({
        key,
        valid: Value.Check(SnapshotItem, { ...item, values: { [key]: 'x' } }),
      }).toEqual({
        key,
        valid: false,
      });
    expect(Value.Check(SnapshotItem, { ...item, values: { '0': false } })).toBe(false);
    expect(
      Value.Check(ProjectSnapshot, {
        projectId: ID,
        items: [{ ...item, values: { '0': [0] } }],
        fields: [
          {
            id: ID,
            name: 'Aşama',
            kind: 'multi_select',
            options: [{ id: OTHER, name: 'İlk', tone: 'blue' }],
          },
        ],
      }),
    ).toBe(true);
    const answer = {
      ...item,
      body: '',
      bodyFormat: 'plain',
      createdAt: '2026-12-18T09:00:00.000Z',
      projectId: ID,
      labelIds: [],
      fieldValues: { [ID]: 'Acme', [OTHER]: [ID] },
    };
    expect(Value.Check(LabelledWorkItem, answer)).toBe(true);
    expect(Value.Check(ChangedWorkItem, { ...answer, previousUpdatedBy: null })).toBe(true);
    expect(Value.Check(LabelledWorkItem, { ...answer, fieldValues: { [ID]: null } })).toBe(false);
  });
});

describe('a project’s answer and an older server (#2179)', () => {
  const older = {
    id: ID,
    name: 'İzmir',
    key: 'IZM',
    description: '',
    leadId: null,
    startsOn: null,
    dueOn: null,
    archivedAt: null,
    templateName: null,
    createdBy: null,
    createdAt: '2026-12-23T09:00:00.000Z',
    updatedAt: '2026-12-23T09:00:00.000Z',
    types: [],
    statuses: [],
    itemCounts: { total: 0, open: 0, done: 0, finishedAt: null },
  };

  test('needs neither the former people nor the number of fields, and takes both', () => {
    expect(Value.Check(ProjectDetail, older)).toBe(true);
    const user = { id: ID, username: 'mel', displayName: 'Mel', avatarUrl: null };
    expect(Value.Check(ProjectDetail, { ...older, formerPeople: [user], fieldCount: 1 })).toBe(
      true,
    );
    expect(Value.Check(ProjectDetail, { ...older, fieldCount: FIELDS_PER_PROJECT_MAX + 1 })).toBe(
      false,
    );
  });
});
