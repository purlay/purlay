import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  CreateProjectRequest,
  CreateWorkItemRequest,
  PROJECTS_PER_WORKSPACE_MAX,
  PutProjectStatusesRequest,
  TemplateDefinition,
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
  WORK_ITEMS_PER_WORKSPACE_MAX,
  WorkItem,
  WorkItemQuery,
} from './projects';

describe('the limits of projects', () => {
  test('each has the one value the design sets', () => {
    expect(PROJECTS_PER_WORKSPACE_MAX).toBe(500);
    expect(WORK_ITEMS_PER_WORKSPACE_MAX).toBe(50_000);
    expect(WORK_ITEMS_PER_PROJECT_MAX).toBe(2_000);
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
      state: 'open',
      assigneeId: null,
      createdBy: null,
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    };
    expect(Value.Check(WorkItem, item)).toBe(true);
    const withStatus: Record<string, unknown> = { ...item, status: 'open' };
    delete withStatus['state'];
    expect(Value.Check(WorkItem, withStatus)).toBe(false);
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
    expect(Value.Check(TemplateDefinition, { ...definition, version: 2 })).toBe(false);
  });

  test('the glyphs a type may have are the ones the database lets a type hold', () => {
    const migration = readFileSync(
      'packages/db/migrations/projects/0003_projects_tables.sql',
      'utf8',
    );
    const known = /CHECK \(glyph IN \(([^)]*)\)\)/.exec(migration)?.[1] ?? '';
    expect([...known.matchAll(/'([a-z]+)'/g)].map((match) => match[1])).toEqual([
      ...WORK_ITEM_GLYPHS,
    ]);
  });
});
