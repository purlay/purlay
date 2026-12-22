import { describe, expect, test } from 'bun:test';
import {
  IDEA_CONVERT_CHILDREN_MAX,
  IDEA_TITLE_MAX,
  type Idea,
  type ProjectDetail,
  type ProjectStatus,
} from '@purlay/types';
import { aDecidedIdea, anIdea } from '../testing/idea-world';
import {
  convertPriority,
  convertProblem,
  convertRefusal,
  convertRequest,
  hasEpicType,
  namedChildren,
  openStatuses,
  roomForChild,
  type ChildRow,
  type ConvertDraft,
} from './convert-model';

const ID = '0190a000-0000-7000-8000-0000000000c1';
const PROJECT = '0190a000-0000-7000-8000-0000000000a1';
const STATUS = '0190a000-0000-7000-8000-0000000000b2';
const ITEM = '0190a000-0000-7000-8000-0000000000d3';

const rows = (...titles: string[]): readonly ChildRow[] =>
  titles.map((title, key) => ({ key, title }));

const draft = (over: Partial<ConvertDraft> = {}): ConvertDraft => ({
  shape: 'single',
  projectId: PROJECT,
  statusId: null,
  children: [],
  ...over,
});

describe('who and what converts', () => {
  test('an idea decided Yap with no work converts, for whoever decides', () => {
    expect(convertRefusal(aDecidedIdea('do'), true)).toBeNull();
  });

  test('a member hears who converts, whatever the idea is', () => {
    expect(convertRefusal(aDecidedIdea('do'), false)).toEqual({ kind: 'decidersOnly' });
    expect(convertRefusal(anIdea(), false)).toEqual({ kind: 'decidersOnly' });
  });

  test('an idea with work names its work, the first item it became', () => {
    const idea = aDecidedIdea('do', {
      works: [{ itemId: ITEM, state: 'open', started: false, finishedAt: null }],
    });
    expect(convertRefusal(idea, true)).toEqual({ kind: 'converted', itemId: ITEM });
  });

  test('an idea awaiting a decision, merged, or decided Sonra or Hayır does not convert', () => {
    expect(convertRefusal(anIdea(), true)).toEqual({ kind: 'undecided' });
    expect(convertRefusal(anIdea({ state: { status: 'evaluating' } }), true)).toEqual({
      kind: 'undecided',
    });
    expect(
      convertRefusal(anIdea({ state: { status: 'merged', mergedIntoId: ITEM } }), true),
    ).toEqual({ kind: 'merged' });
    expect(convertRefusal(aDecidedIdea('later'), true)).toEqual({ kind: 'notDo', value: 'later' });
    expect(convertRefusal(aDecidedIdea('no'), true)).toEqual({ kind: 'notDo', value: 'no' });
  });
});

describe('the first step', () => {
  /** A project with an epic type and an open status; one without an epic type. */
  const FULL = { epic: true, openStatus: true } as const;
  const NO_EPIC = { epic: false, openStatus: true } as const;

  test('a single item in a project may be previewed', () => {
    expect(convertProblem(draft(), FULL)).toBeNull();
  });

  test('no project chosen stops it first', () => {
    expect(convertProblem(draft({ projectId: '', shape: 'epic' }), FULL)).toEqual({
      field: 'project',
    });
  });

  test('a project with no open status to start the work in stops at the status', () => {
    expect(convertProblem(draft(), { epic: true, openStatus: false })).toEqual({
      field: 'status',
    });
  });

  test('an epic in a project with no epic type stops at the shape', () => {
    expect(convertProblem(draft({ shape: 'epic', children: rows('A') }), NO_EPIC)).toEqual({
      field: 'shape',
    });
  });

  test('an epic needs a named sub-item: rows left empty or blank are none', () => {
    expect(convertProblem(draft({ shape: 'epic', children: [] }), FULL)).toEqual({
      field: 'children',
      index: 0,
      problem: 'none',
    });
    expect(convertProblem(draft({ shape: 'epic', children: rows('', '   ') }), FULL)).toEqual({
      field: 'children',
      index: 0,
      problem: 'none',
    });
    expect(convertProblem(draft({ shape: 'epic', children: rows('', 'Şema') }), FULL)).toBeNull();
  });

  test('a sub-item the server would refuse is named by its row', () => {
    const long = 'ş'.repeat(IDEA_TITLE_MAX + 1);
    expect(convertProblem(draft({ shape: 'epic', children: rows('İlk', '', long) }), FULL)).toEqual(
      { field: 'children', index: 2, problem: 'tooLong' },
    );
    expect(
      convertProblem(draft({ shape: 'epic', children: rows('a\tb', 'İkinci') }), FULL),
    ).toEqual({ field: 'children', index: 0, problem: 'tab' });
    // Exactly the limit, in characters: an emoji is one.
    expect(
      convertProblem(draft({ shape: 'epic', children: rows('🙂'.repeat(IDEA_TITLE_MAX)) }), FULL),
    ).toBeNull();
  });

  test('a single item ignores sub-item rows left from an epic', () => {
    expect(convertProblem(draft({ children: rows('a\tb') }), NO_EPIC)).toBeNull();
  });

  test('rows are added up to the most an epic is given at once', () => {
    const full = rows(
      ...Array.from({ length: IDEA_CONVERT_CHILDREN_MAX }, (_, at) => `İş ${String(at)}`),
    );
    expect(roomForChild(full)).toBe(false);
    expect(roomForChild(full.slice(1))).toBe(true);
  });
});

describe('the request', () => {
  test('a single item names its project, and a status only when one other than the first open was chosen', () => {
    expect(convertRequest(ID, draft())).toEqual({ id: ID, projectId: PROJECT, shape: 'single' });
    expect(convertRequest(ID, draft({ statusId: STATUS }))).toEqual({
      id: ID,
      projectId: PROJECT,
      statusId: STATUS,
      shape: 'single',
    });
  });

  test('an epic sends its named sub-items trimmed, in their order, empty rows left out', () => {
    expect(
      convertRequest(ID, draft({ shape: 'epic', children: rows('  Şema ', '', 'Arayüz') })),
    ).toEqual({
      id: ID,
      projectId: PROJECT,
      shape: 'epic',
      children: [{ title: 'Şema' }, { title: 'Arayüz' }],
    });
    expect(namedChildren(rows(' a ', ' ', 'b'))).toEqual(['a', 'b']);
  });
});

describe('what the project offers', () => {
  const type = (
    glyph: ProjectDetail['types'][number]['glyph'],
    contains: boolean,
  ): ProjectDetail['types'][number] => ({
    id: ITEM,
    name: glyph,
    position: 0,
    glyph,
    contains,
  });

  test('an epic needs a container type with the epic glyph', () => {
    expect(hasEpicType({ types: [type('task', false), type('epic', true)] })).toBe(true);
    expect(hasEpicType({ types: [type('task', false), type('stage', true)] })).toBe(false);
    expect(hasEpicType({ types: [type('epic', false)] })).toBe(false);
  });

  test('work starts in an open status only', () => {
    const status = (id: string, category: 'open' | 'done'): ProjectStatus => ({
      id,
      name: id,
      position: 0,
      category,
      tone: 'neutral' as const,
      glyph: 'dashed' as const,
      wipLimit: null,
      wipMode: 'soft' as const,
    });
    const statuses = [status('a', 'open'), status('b', 'open'), status('c', 'done')];
    expect(openStatuses({ statuses }).map((each) => each.id)).toEqual(['a', 'b']);
  });

  test('a bug’s severity is its work’s priority; an idea or an unrated bug has none', () => {
    const bug = (severity: 'critical' | 'high' | null): Idea =>
      anIdea({
        detail: {
          kind: 'bug',
          severity,
          environment: null,
          steps: null,
          expected: null,
          actual: null,
        },
      });
    expect(convertPriority(bug('high'))).toBe('high');
    expect(convertPriority(bug('critical'))).toBe('urgent');
    expect(convertPriority(bug(null))).toBeNull();
    expect(convertPriority(anIdea())).toBeNull();
  });
});
