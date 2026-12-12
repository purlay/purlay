import { describe, expect, test } from 'bun:test';
import { STATUSES_PER_PROJECT_MAX, TYPES_PER_PROJECT_MAX } from '@purlay/types';
import { STATUS_RULES, TYPE_RULES, shapeChange } from './shape';

const LOOK = { tone: 'neutral', glyph: 'dashed', wipLimit: null, wipMode: 'soft' } as const;
const TODO = { id: 'status-todo', name: 'To do', category: 'open', ...LOOK } as const;
const DOING = { id: 'status-doing', name: 'Doing', category: 'open', ...LOOK } as const;
const DONE = { id: 'status-done', name: 'Done', category: 'done', ...LOOK } as const;
const STATUSES = [TODO, DOING, DONE];

const TASK = { id: 'type-task', name: 'Task', glyph: 'task', contains: false } as const;
const STAGE = { id: 'type-stage', name: 'Stage', glyph: 'stage', contains: true } as const;
const TYPES = [TASK, STAGE];

const NOTHING_USED: ReadonlySet<string> = new Set();

describe('a change of a project’s statuses', () => {
  test('a reorder keeps every id, and each row takes the place it is given', () => {
    expect(shapeChange(STATUS_RULES, STATUSES, [DONE, TODO, DOING], new Set([TODO.id]))).toEqual({
      removed: [],
      rows: [
        { ...DONE, position: 0 },
        { ...TODO, position: 1 },
        { ...DOING, position: 2 },
      ],
    });
  });

  test('a row without an id is new, and one left out is removed when nothing uses it', () => {
    const waiting = { name: 'Waiting', category: 'open', ...LOOK } as const;
    expect(shapeChange(STATUS_RULES, STATUSES, [TODO, waiting, DONE], NOTHING_USED)).toEqual({
      removed: [DOING.id],
      rows: [
        { ...TODO, position: 0 },
        { ...waiting, position: 1 },
        { ...DONE, position: 2 },
      ],
    });
  });

  test('a renamed status keeps its id, used or not', () => {
    const renamed = { ...TODO, name: 'Backlog' };
    expect(shapeChange(STATUS_RULES, STATUSES, [renamed, DOING, DONE], new Set([TODO.id]))).toEqual(
      {
        removed: [],
        rows: [
          { ...renamed, position: 0 },
          { ...DOING, position: 1 },
          { ...DONE, position: 2 },
        ],
      },
    );
  });

  test('a status in use cannot be removed', () => {
    expect(shapeChange(STATUS_RULES, STATUSES, [TODO, DONE], new Set([DOING.id]))).toMatchObject({
      code: 'STATUS_IN_USE',
    });
  });

  test('a status in use cannot change its category; one nobody uses can', () => {
    const wanted = [TODO, { ...DOING, category: 'done' } as const, DONE];
    expect(shapeChange(STATUS_RULES, STATUSES, wanted, new Set([DOING.id]))).toMatchObject({
      code: 'STATUS_IN_USE',
    });
    expect(shapeChange(STATUS_RULES, STATUSES, wanted, new Set([TODO.id]))).toMatchObject({
      removed: [],
    });
  });

  test('leaving no done status, or no open one, is refused naming the list', () => {
    expect(shapeChange(STATUS_RULES, STATUSES, [TODO, DOING], NOTHING_USED)).toEqual({
      code: 'VALIDATION_FAILED',
      field: 'statuses',
      says: 'Keep at least one open status and one done status.',
    });
    expect(shapeChange(STATUS_RULES, STATUSES, [DONE], NOTHING_USED)).toMatchObject({
      code: 'VALIDATION_FAILED',
      field: 'statuses',
    });
  });

  test('more than the most a project holds is refused as its limit', () => {
    const many = Array.from({ length: STATUSES_PER_PROJECT_MAX + 1 }, (_, at) => ({
      name: `Status ${String(at)}`,
      category: at === 0 ? ('done' as const) : ('open' as const),
      ...LOOK,
    }));
    expect(STATUSES_PER_PROJECT_MAX).toBe(12);
    expect(shapeChange(STATUS_RULES, STATUSES, many, NOTHING_USED)).toMatchObject({
      code: 'PROJECT_SHAPE_LIMIT',
    });
    expect(
      shapeChange(STATUS_RULES, STATUSES, [...many.slice(1, 12), DONE], NOTHING_USED),
    ).toMatchObject({
      removed: [TODO.id, DOING.id],
    });
  });

  test('an id that is not one of the project’s, or one named twice, is refused naming where', () => {
    expect(
      shapeChange(
        STATUS_RULES,
        STATUSES,
        [TODO, { ...DOING, id: 'elsewhere' }, DONE],
        NOTHING_USED,
      ),
    ).toEqual({
      code: 'VALIDATION_FAILED',
      field: 'statuses/1/id',
      says: 'Name a status of this project, once.',
    });
    expect(shapeChange(STATUS_RULES, STATUSES, [TODO, DONE, TODO], NOTHING_USED)).toMatchObject({
      code: 'VALIDATION_FAILED',
      field: 'statuses/2/id',
    });
  });
});

describe('a change of a project’s types', () => {
  test('a type in use cannot be removed', () => {
    expect(shapeChange(TYPE_RULES, TYPES, [TASK], new Set([STAGE.id]))).toMatchObject({
      code: 'TYPE_IN_USE',
    });
  });

  test('a type in use cannot change whether it contains; its name and glyph can', () => {
    const used = new Set([TASK.id]);
    expect(
      shapeChange(TYPE_RULES, TYPES, [{ ...TASK, contains: true }, STAGE], used),
    ).toMatchObject({ code: 'TYPE_IN_USE' });
    expect(
      shapeChange(TYPE_RULES, TYPES, [{ ...TASK, name: 'Bug', glyph: 'bug' }, STAGE], used),
    ).toEqual({
      removed: [],
      rows: [
        { ...TASK, name: 'Bug', glyph: 'bug', position: 0 },
        { ...STAGE, position: 1 },
      ],
    });
  });

  test('more types than a project holds is refused as its limit, and the ids are named as the types’', () => {
    const many = Array.from({ length: TYPES_PER_PROJECT_MAX + 1 }, (_, at) => ({
      name: `Type ${String(at)}`,
      glyph: 'item' as const,
      contains: false,
    }));
    expect(shapeChange(TYPE_RULES, TYPES, many, NOTHING_USED)).toMatchObject({
      code: 'PROJECT_SHAPE_LIMIT',
    });
    expect(shapeChange(TYPE_RULES, TYPES, [{ ...TASK, id: 'elsewhere' }], NOTHING_USED)).toEqual({
      code: 'VALIDATION_FAILED',
      field: 'types/0/id',
      says: 'Name a type of this project, once.',
    });
  });
});
