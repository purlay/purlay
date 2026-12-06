import { describe, expect, test } from 'bun:test';
import { heightOf, isInBranch, moveTarget, type Destination } from './move';

/** The project an item moves into: its types and statuses out of their order, so the plan is seen to read the position. */
const SOFTWARE: Destination = {
  projectId: 'project-software',
  types: [
    { id: 'type-bug', position: 2, contains: false },
    { id: 'type-milestone', position: 0, contains: true },
    { id: 'type-task', position: 1, contains: false },
  ],
  statuses: [
    { id: 'status-wont-do', position: 5, category: 'done' },
    { id: 'status-to-do', position: 1, category: 'open' },
    { id: 'status-backlog', position: 0, category: 'open' },
    { id: 'status-done', position: 4, category: 'done' },
  ],
};

/** A project with no container type: an item that holds others has nowhere to go in it. */
const SIMPLE: Destination = {
  projectId: 'project-simple',
  types: [{ id: 'type-simple-task', position: 0, contains: false }],
  statuses: [
    { id: 'status-simple-to-do', position: 0, category: 'open' },
    { id: 'status-simple-done', position: 1, category: 'done' },
  ],
};

const PLAIN_OPEN = { state: 'open', isContainer: false, hasChildren: false } as const;

describe('where an item lands when it moves (design §6.1)', () => {
  test('into a project: its first plain type, its first status of the item’s category, and no parent', () => {
    expect(moveTarget(PLAIN_OPEN, SOFTWARE)).toEqual({
      projectId: 'project-software',
      typeId: 'type-task',
      statusId: 'status-backlog',
      parentId: null,
      state: 'open',
    });
    expect(moveTarget({ ...PLAIN_OPEN, state: 'done' }, SOFTWARE)).toEqual({
      projectId: 'project-software',
      typeId: 'type-task',
      statusId: 'status-done',
      parentId: null,
      state: 'done',
    });
  });

  test('out of a project: no type, no status, no parent, and the state it had', () => {
    for (const state of ['open', 'done'] as const) {
      expect(moveTarget({ ...PLAIN_OPEN, state }, null)).toEqual({
        projectId: null,
        typeId: null,
        statusId: null,
        parentId: null,
        state,
      });
    }
  });

  test('between projects, by category and position, never by name: the destination’s own first rows', () => {
    // A status named "Done" in the project it leaves means nothing here: the category does, and this project's order.
    expect(moveTarget({ ...PLAIN_OPEN, state: 'done' }, SIMPLE)).toMatchObject({
      typeId: 'type-simple-task',
      statusId: 'status-simple-done',
    });
    expect(moveTarget(PLAIN_OPEN, SIMPLE)).toMatchObject({ statusId: 'status-simple-to-do' });
  });

  test('a container with children is refused, wherever it would go', () => {
    const holding = { state: 'open', isContainer: true, hasChildren: true } as const;
    for (const destination of [SOFTWARE, SIMPLE, null]) {
      expect(moveTarget(holding, destination)).toEqual({
        refused: 'An item that holds others moves only once they are moved out of it.',
      });
    }
  });

  test('a container without children moves as a container where the destination has a container type, and is refused where not', () => {
    const empty = { state: 'open', isContainer: true, hasChildren: false } as const;
    expect(moveTarget(empty, SOFTWARE)).toEqual({
      projectId: 'project-software',
      typeId: 'type-milestone',
      statusId: 'status-backlog',
      parentId: null,
      state: 'open',
    });
    expect(moveTarget(empty, SIMPLE)).toEqual({
      refused: 'That project has no type of item that holds others.',
    });
    // Out of every project it is an item like any other.
    expect(moveTarget(empty, null)).toMatchObject({ projectId: null, typeId: null });
  });

  test('a project with no plain type, or no status of the item’s category, takes no plain item', () => {
    const onlyStages: Destination = {
      ...SOFTWARE,
      types: [{ id: 'type-stage', position: 0, contains: true }],
    };
    expect(moveTarget(PLAIN_OPEN, onlyStages)).toEqual({
      refused: 'That project has no type of item that holds no others.',
    });
    const nothingDone: Destination = {
      ...SIMPLE,
      statuses: [{ id: 'status-simple-to-do', position: 0, category: 'open' }],
    };
    expect(moveTarget({ ...PLAIN_OPEN, state: 'done' }, nothingDone)).toEqual({
      refused: 'That project has no done status.',
    });
  });
});

describe('a branch under a new parent (D-366, design §6.11)', () => {
  const task = { id: 'task', depth: 2 };
  const branch = [task, { id: 'sub-1', depth: 3 }, { id: 'sub-2', depth: 3 }];

  test('its height is the item and the deepest level under it', () => {
    expect(heightOf(task, branch)).toBe(2);
    expect(heightOf(task, [task])).toBe(1);
    expect(heightOf({ id: 'stage', depth: 1 }, [{ id: 'stage', depth: 1 }, task, ...branch])).toBe(
      3,
    );
  });

  test('a new parent may not be the item itself or an item of its branch', () => {
    expect(isInBranch('task', branch)).toBe(true);
    expect(isInBranch('sub-2', branch)).toBe(true);
    expect(isInBranch('elsewhere', branch)).toBe(false);
  });
});
