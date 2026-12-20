/**
 * The bulk delete's question (`bulk-delete.tsx`): it names the sub-items only where a chosen item holds any, and with nothing
 * chosen it reads no item, since the List draws the dialog closed on every change (D-448).
 */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { id, item } from '../testing/project-world';
import { holdsSubItems } from './bulk-delete';

const ITEMS: readonly SnapshotItem[] = [item(1), item(2, { parentId: id(1), depth: 2 }), item(3)];

describe('whether the chosen items hold sub-items', () => {
  test('a chosen parent does; a chosen leaf does not', () => {
    expect(holdsSubItems(ITEMS, new Set([id(1)]))).toBe(true);
    expect(holdsSubItems(ITEMS, new Set([id(3)]))).toBe(false);
  });

  test('nothing chosen reads no item', () => {
    const unread = new Proxy([] as SnapshotItem[], {
      get: (): never => {
        throw new Error('the items were walked');
      },
    });
    expect(holdsSubItems(unread, new Set())).toBe(false);
  });
});
