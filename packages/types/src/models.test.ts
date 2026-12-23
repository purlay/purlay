/** How an erased person is shown, and told from one who only chose a like name (`models.ts`, D-139). */
import { describe, expect, test } from 'bun:test';
import { erasedPerson, isErased } from './models';

const ID = '0f1e2d3c-4b5a-4687-9788-a9bacbdcedfe';

describe('an erased person', () => {
  test('is the id, the reserved name and nothing the account held', () => {
    expect(erasedPerson(ID)).toEqual({
      id: ID,
      username: 'deleted-user-0f1e2d3c',
      displayName: 'Deleted user',
      avatarUrl: null,
    });
  });

  test('is known by the reserved name, however it is written', () => {
    expect(isErased(erasedPerson(ID))).toBe(true);
    expect(isErased({ username: 'Deleted-User-0F1E2D3C' })).toBe(true);
  });

  test.each(['ada', 'deleted-user', 'not-deleted-user-1'])('%s is not erased', (username) => {
    expect(isErased({ username })).toBe(false);
  });
});
