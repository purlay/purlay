import { describe, expect, test } from 'bun:test';
import {
  commentInSearch,
  itemHref,
  itemIdOfAddress,
  projectHref,
  projectInSearch,
  projectItemHref,
  projectPath,
  withoutComment,
  withoutItem,
} from './project-addresses';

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

describe('an item’s address that points at a comment (D-395)', () => {
  const COMMENT = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d';

  test('is the item’s address with the comment, in a project or with none, read back and dropped', () => {
    expect(itemHref('acme', ITEM, COMMENT)).toBe(
      `/w/acme/projects/none?item=${ITEM}&comment=${COMMENT}`,
    );
    expect(projectItemHref('acme', PROJECT, ITEM, COMMENT)).toBe(
      `/w/acme/projects/p/${PROJECT}?item=${ITEM}&comment=${COMMENT}`,
    );
    expect(commentInSearch(`?item=${ITEM}&comment=${COMMENT}`)).toBe(COMMENT);
    expect(commentInSearch('?comment=not-an-id')).toBeNull();
    expect(withoutComment(`?item=${ITEM}&comment=${COMMENT}`)).toBe(`?item=${ITEM}`);
    expect(withoutComment(`?comment=${COMMENT}`)).toBe('');
  });
});

describe('a project’s addresses', () => {
  test('are its own screen, and the Overview with it marked, which reads it back', () => {
    expect(projectHref('acme', PROJECT)).toBe(`/w/acme/projects/p/${PROJECT}`);
    expect(projectPath(PROJECT)).toBe(`projects?project=${PROJECT}`);
    expect(projectInSearch(`?${projectPath(PROJECT).split('?')[1] ?? ''}`)).toBe(PROJECT);
  });
});

describe('an address whose item has left', () => {
  test('keeps everything but the item', () => {
    expect(withoutItem(`?view=board&item=${ITEM}&sort=due`)).toBe('?view=board&sort=due');
    expect(withoutItem(`?item=${ITEM}`)).toBe('');
  });
});
