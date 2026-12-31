/** What a request for the items of every project may ask (D-550, #2386): a filter as text, an order, a page. */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import { ALL_ITEMS_FILTER_MAX, AllItemsQuery } from './projects-all-items';

const ID = '01890a5d-ac96-774b-bcce-000000000001';

describe('a request for all items (D-550)', () => {
  test('takes a filter, whose, an order and either order’s cursor', () => {
    for (const query of [
      {},
      { filter: '{}', only: 'mine', sort: 'due', after: `2026-12-31.${ID}`, limit: 100 },
      { filter: 'x'.repeat(ALL_ITEMS_FILTER_MAX), only: 'overdue', sort: 'created', after: ID },
      { after: `none.${ID}` },
    ])
      expect([query, Value.Check(AllItemsQuery, query)]).toEqual([query, true]);
  });

  test('refuses what no page is asked by', () => {
    for (const query of [
      { filter: 'x'.repeat(ALL_ITEMS_FILTER_MAX + 1) },
      { only: 'theirs' },
      { sort: 'priority' },
      { after: 'nonsense' },
      { limit: 0 },
      { limit: 101 },
      { user: ID },
    ])
      expect([query, Value.Check(AllItemsQuery, query)]).toEqual([query, false]);
  });
});
