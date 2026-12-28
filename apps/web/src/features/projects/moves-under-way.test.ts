/** What is known of the items on their way out of a project (`moves-under-way.ts`), and what becomes of it on sign-out. */
import { describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import { itemMoveOf, settleItemMove, startItemMove } from './moves-under-way';
import { ITEMS } from './testing/project-world';

const PROJECT = 'project';
const [ITEM] = ITEMS;
if (ITEM === undefined) throw new Error('no item');

describe('the moves and deletes under way', () => {
  test('are forgotten on sign-out, and an answer that comes after it brings nothing back', () => {
    const client = new QueryClient();
    startItemMove(client, PROJECT, ITEM.id, { state: 'deleting', row: ITEM });
    expect(itemMoveOf(client, PROJECT, ITEM.id)?.state).toBe('deleting');
    // What sign-out does to everything this page holds of a person (`data/actions.ts`).
    client.clear();
    expect(itemMoveOf(client, PROJECT, ITEM.id)).toBeUndefined();
    settleItemMove(client, PROJECT, ITEM.id, { state: 'moved' });
    expect(itemMoveOf(client, PROJECT, ITEM.id)).toBeUndefined();
  });

  test('a settled move is what was said of it, and a refused one leaves nothing', () => {
    const client = new QueryClient();
    startItemMove(client, PROJECT, ITEM.id, { state: 'moving', row: ITEM });
    settleItemMove(client, PROJECT, ITEM.id, { state: 'moved' });
    expect(itemMoveOf(client, PROJECT, ITEM.id)?.state).toBe('moved');
    startItemMove(client, PROJECT, ITEM.id, { state: 'deleting', row: ITEM });
    settleItemMove(client, PROJECT, ITEM.id, null);
    expect(itemMoveOf(client, PROJECT, ITEM.id)).toBeUndefined();
    client.clear();
  });
});
