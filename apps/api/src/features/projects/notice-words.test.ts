/** What a device is told of projects' notices (`notice-words.ts`): who and why, in the person's language, and which item it opens. */
import { describe, expect, test } from 'bun:test';
import { projectsNoticeWords } from './notice-words';

const ITEM = '00000000-0000-4000-8000-0000000000a1';

describe('the words of a push about an item', () => {
  test.each([
    ['work_item_assigned', 'en', 'Ada assigned an item to you'],
    ['work_item_assigned', 'tr', 'Ada size bir iş atadı'],
    ['work_item_mentioned', 'en', 'Ada mentioned you on an item'],
    ['work_item_mentioned', 'tr', 'Ada bir işte sizden bahsetti'],
    ['work_item_repeated', 'en', 'An item that repeats was made, and it is yours'],
    ['work_item_repeated', 'tr', 'Tekrarlanan bir iş günü gelince açıldı, sizde'],
    ['work_item_reminder', 'en', 'You asked to be reminded of an item'],
    ['work_item_reminder', 'tr', 'Bir iş için hatırlatma istemiştiniz'],
  ] as const)('%s in %s says who and why, and opens the item', (kind, locale, body) => {
    expect(projectsNoticeWords(kind, locale, 'Ada', ITEM)).toEqual({
      body,
      path: `projects/none?item=${ITEM}`,
    });
  });

  test.each([
    ['en', 499, 'Ada assigned an item to you, with 499 more waiting'],
    ['en', 1, 'Ada assigned an item to you, with 1 more waiting'],
    ['tr', 499, 'Ada size bir iş atadı, 499 iş daha bekliyor'],
  ] as const)(
    'an assignment of many in %s says how many more there are',
    (locale, others, body) => {
      expect(projectsNoticeWords('work_item_assigned', locale, 'Ada', ITEM, others)?.body).toBe(
        body,
      );
    },
  );

  test('a name with a dollar sign is written as its owner wrote it', () => {
    expect(projectsNoticeWords('work_item_assigned', 'en', 'A$&B $$', ITEM)?.body).toBe(
      'A$&B $$ assigned an item to you',
    );
  });

  test('a kind no device is told of has no words', () => {
    expect(projectsNoticeWords('work_item_closed', 'en', 'Ada', ITEM)).toBeUndefined();
  });

  test('an id cannot add to the address it is put in', () => {
    expect(projectsNoticeWords('work_item_assigned', 'en', 'Ada', 'a&b=c')?.path).toBe(
      'projects/none?item=a%26b%3Dc',
    );
  });
});
