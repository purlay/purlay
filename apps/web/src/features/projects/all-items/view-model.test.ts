import { describe, expect, test } from 'bun:test';
import {
  OPEN_VIEW,
  changesTo,
  definitionOf,
  isModified,
  requestOf,
  stateIn,
  stateOfDefinition,
} from './view-model';

const PROJECT = '0199155c-8100-7b7f-8c11-000000000001';
const PERSON = '0199155c-8100-7b7f-8c11-000000000002';

const at = (search: string): ReturnType<typeof stateIn> => stateIn(search, OPEN_VIEW);

describe('the list of every project in the address', () => {
  test('with nothing said it is the open work by due day', () => {
    expect(at('?view=items')).toEqual({
      filter: { hideFinished: true },
      only: null,
      sort: 'due',
    });
  });

  test('an empty parameter clears what the view holds', () => {
    expect(at('?done=').filter).toEqual({});
  });

  test('projects, none among them, and an "or" set of them are read and written back', () => {
    const state = at(`?in=${PROJECT},none&or=in%3D${PROJECT}%7Cassignee%3Dnone`);
    expect(state.filter.projects).toEqual([PROJECT, null]);
    expect(state.filter.any).toEqual([{ projects: [PROJECT] }, { assignees: [null] }]);
    const written = changesTo(OPEN_VIEW, state);
    expect(written['in']).toBe(`${PROJECT},none`);
    expect(written['done']).toBeNull();
  });

  test('a change back to the view writes nothing', () => {
    const shown = at(`?assignee=${PERSON}&sort=created`);
    expect(isModified(OPEN_VIEW, shown)).toBe(true);
    expect(isModified(OPEN_VIEW, at('?done=hide&sort=due'))).toBe(false);
    expect(changesTo(OPEN_VIEW, { ...OPEN_VIEW, filter: {} })['done']).toBe('');
  });

  test('what one project alone can answer is never asked of the server', () => {
    const state = at(`?status=${PROJECT}&label=none&type=${PROJECT}&blocked=1&priority=high`);
    expect(JSON.parse(requestOf(state).filter ?? '{}')).toEqual({
      priorities: ['high'],
      hideFinished: true,
    });
  });

  test('the request carries the order and the quick filter beside the filter', () => {
    expect(requestOf(at('?sort=created&only=mine'))).toEqual({
      filter: JSON.stringify({ hideFinished: true }),
      only: 'mine',
      sort: 'created',
    });
    expect(requestOf(at('?done='))).toEqual({ sort: 'due' });
  });

  test('a view keeps one "or" set as two, which the server takes', () => {
    const definition = definitionOf({
      filter: { priorities: ['low'], any: [{ assignees: [PERSON] }] },
      only: 'overdue',
      sort: 'created',
    });
    expect(definition.filter?.any).toHaveLength(2);
    expect(definition).toMatchObject({ v: 1, only: 'overdue', sort: 'created' });
  });

  test('a saved view opens as it was kept', () => {
    const state = {
      filter: { projects: [PROJECT], hideFinished: true },
      only: 'mine',
      sort: 'created',
    } as const;
    expect(stateOfDefinition(definitionOf(state))).toEqual(state);
  });
});

describe('“or” sets', () => {
  test('one set alone is asked of the server as two, the fewest it takes', () => {
    const asked = requestOf(at('?priority=high&or=priority=urgent'));
    expect(JSON.parse(asked.filter ?? '{}')).toMatchObject({
      priorities: ['high'],
      any: [{ priorities: ['urgent'] }, { priorities: ['urgent'] }],
    });
  });

  test('a view saved again keeps what the list has no control for, and not the filter left off', () => {
    const held = {
      v: 1 as const,
      density: 'compact' as const,
      columns: { order: ['due'] },
      only: 'mine' as const,
      filter: { priorities: ['urgent' as const] },
    };
    expect(definitionOf(OPEN_VIEW, held)).toEqual({
      v: 1,
      density: 'compact',
      columns: { order: ['due'] },
      filter: { hideFinished: true },
      sort: 'due',
    });
  });

  test('are kept in a saved view without what the list over every project has no use for, each once', () => {
    const state = {
      filter: { any: [{ priorities: ['urgent' as const] }, { priorities: ['urgent' as const] }] },
      only: null,
      sort: 'due' as const,
    };
    const definition = definitionOf(state);
    expect(definition.filter?.any).toHaveLength(2);
    expect(stateOfDefinition(definition).filter.any).toEqual([{ priorities: ['urgent'] }]);
  });
});
