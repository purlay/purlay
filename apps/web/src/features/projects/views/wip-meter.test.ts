import { describe, expect, test } from 'bun:test';
import { wipCards, wipState } from './wip-meter';

describe('a column’s work-in-progress state (D-396)', () => {
  test('no limit is no state', () => {
    expect(wipState(4, null, 'soft')).toBeNull();
    expect(wipState(4, null, 'hard')).toBeNull();
  });

  test('room, the last place, at the limit and over it, whichever the mode', () => {
    expect(wipState(1, 4, 'soft')).toEqual({ level: 'room', count: 1, limit: 4, mode: 'soft' });
    expect(wipState(3, 4, 'soft')?.level).toBe('last');
    expect(wipState(0, 1, 'hard')?.level).toBe('last');
    expect(wipState(4, 4, 'hard')?.level).toBe('at');
    expect(wipState(4, 4, 'soft')?.level).toBe('at');
    expect(wipState(6, 4, 'soft')?.level).toBe('over');
    // A hard limit lowered below its count: over it, until cards leave.
    expect(wipState(6, 4, 'hard')?.level).toBe('over');
  });

  test('a column counts the cards of its status as the server does: every item that holds no others, filters aside', () => {
    const contains = (item: { readonly typeId: string }): boolean => item.typeId === 'stage';
    const items = [
      { statusId: 'doing', typeId: 'task' },
      { statusId: 'doing', typeId: 'stage' },
      { statusId: 'doing', typeId: 'task' },
      { statusId: 'done', typeId: 'task' },
    ];
    expect(wipCards(items, 'doing', contains)).toBe(2);
    expect(wipCards(items, 'todo', contains)).toBe(0);
  });
});
