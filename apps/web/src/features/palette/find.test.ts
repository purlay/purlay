/**
 * The find's sections in the palette: in the client's own order, messages first, whatever order the server's modules started
 * in (an optional partner starts first, D-391), so a server's start order never reorders the screen.
 */
import { describe, expect, test } from 'bun:test';
import type { FindGroup } from '@purlay/types';
import { en } from '../../i18n/catalogue/en';
import { createTranslate } from '../../i18n/translate';
import { foundItems } from './find';

const hit = (
  id: string,
  target: FindGroup['hits'][number]['target'],
): FindGroup['hits'][number] => ({
  id,
  title: `Title ${id.slice(-1)}`,
  excerpt: null,
  at: '2026-12-10T12:00:00.000Z',
  target,
});

const groups: readonly FindGroup[] = [
  {
    source: 'projects',
    hits: [
      hit('00000000-0000-4000-8000-000000000003', {
        type: 'project',
        projectId: '00000000-0000-4000-8000-000000000003',
      }),
    ],
    more: false,
  },
  {
    source: 'work_items',
    hits: [
      hit('00000000-0000-4000-8000-000000000002', {
        type: 'work_item',
        itemId: '00000000-0000-4000-8000-000000000002',
      }),
    ],
    more: false,
  },
  {
    source: 'messages',
    hits: [
      hit('00000000-0000-4000-8000-000000000001', {
        type: 'message',
        channelId: '00000000-0000-4000-8000-0000000000c1',
        messageId: '00000000-0000-4000-8000-000000000001',
      }),
    ],
    more: false,
  },
];

describe('the find’s sections', () => {
  test('are messages, projects, then items, in whatever order the server sent them', () => {
    const items = foundItems(groups, {
      t: createTranslate('en', en),
      slug: 'acme',
      navigate: () => undefined,
      words: 'title',
    });
    expect(items.map((item) => item.section?.id)).toEqual(['messages', 'projects', 'work_items']);
  });
});
