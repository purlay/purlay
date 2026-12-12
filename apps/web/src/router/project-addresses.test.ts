import { describe, expect, test } from 'bun:test';
import { itemHref, itemIdOfAddress, projectItemHref } from './project-addresses';

const ITEM = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const ORIGIN = 'https://purlay.example';

describe('an item’s address read back (D-393)', () => {
  test('is the item of this workspace, opened in its project or with no project, whole or from the path', () => {
    expect(
      itemIdOfAddress(`${ORIGIN}${projectItemHref('acme', PROJECT, ITEM)}`, 'acme', ORIGIN),
    ).toBe(ITEM);
    expect(itemIdOfAddress(`${ORIGIN}${itemHref('acme', ITEM)}`, 'acme', ORIGIN)).toBe(ITEM);
    expect(itemIdOfAddress(`  ${ORIGIN}${itemHref('acme', ITEM)}\n`, 'acme', ORIGIN)).toBe(ITEM);
    expect(
      itemIdOfAddress(`${ORIGIN}${itemHref('acme', ITEM.toUpperCase())}`, 'acme', ORIGIN),
    ).toBe(ITEM);
  });

  test('is nothing for another workspace, another site, another page, an id of another shape or more words', () => {
    expect(itemIdOfAddress(`${ORIGIN}${itemHref('other', ITEM)}`, 'acme', ORIGIN)).toBeNull();
    expect(
      itemIdOfAddress(`https://evil.example${itemHref('acme', ITEM)}`, 'acme', ORIGIN),
    ).toBeNull();
    expect(itemIdOfAddress(`${ORIGIN}/w/acme/channels/x?item=${ITEM}`, 'acme', ORIGIN)).toBeNull();
    expect(itemIdOfAddress(`${ORIGIN}/w/acme/projects/none?item=12`, 'acme', ORIGIN)).toBeNull();
    expect(itemIdOfAddress(`see ${ORIGIN}${itemHref('acme', ITEM)}`, 'acme', ORIGIN)).toBeNull();
    expect(itemIdOfAddress('not an address', 'acme', ORIGIN)).toBeNull();
    expect(itemIdOfAddress('notanaddress', 'acme', ORIGIN)).toBeNull();
  });
});
