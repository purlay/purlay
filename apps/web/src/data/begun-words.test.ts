/**
 * What a person has begun to write and not sent (#2483, #2400): kept for one person and one thing, never handed to anybody
 * else, gone with the person and not with a session that only ended, and the newest words kept even where the browser's storage
 * refuses the write.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { pageIsFor, personLeft } from '../lib/page-person';
import { installDom } from '../testing/dom';
import { memoryStorage, type MemoryStorage } from '../testing/fakes';
import { begunInBrowser, begunOnPage } from './begun-words';
import { PERSON_KEY, forgetPersonalData, type ClientStorage } from './browser-storage';

installDom();

const onPage = begunOnPage<string>();
// A prefix of the person's own, as every one that keeps words in the browser has.
const inBrowser = begunInBrowser<{ readonly text: string }>({
  prefix: 'purlay.comment.',
  name: 'begun-test',
  readAs: ({ text }) => (typeof text === 'string' ? { text } : undefined),
});
const KEY = 'purlay.comment.ayse.i1';
const FIRST = { text: 'İlk yazılan' };
const NEWEST = { text: 'Son yazılan' };

const claimed = (): MemoryStorage => memoryStorage({ [PERSON_KEY]: 'ayse' });
const refuse = (): never => {
  throw new Error('QuotaExceededError');
};

beforeEach(() => {
  personLeft();
});

describe('words begun on the page', () => {
  test('are one person’s and about one thing', () => {
    onPage.keep('ayse', 'p1', 'begun');
    expect(onPage.read('ayse', 'p1')).toBe('begun');
    expect(onPage.read('ayse', 'p2')).toBeUndefined();
    expect(onPage.read('mehmet', 'p1')).toBeUndefined();
    onPage.drop('ayse', 'p1');
    expect(onPage.read('ayse', 'p1')).toBeUndefined();
  });

  test('wait for the same person, and are gone once another has signed in here', () => {
    pageIsFor('ayse');
    onPage.keep('ayse', 'p1', 'begun');
    pageIsFor('ayse');
    expect(onPage.read('ayse', 'p1')).toBe('begun');
    pageIsFor('mehmet');
    pageIsFor('ayse');
    expect(onPage.read('ayse', 'p1')).toBeUndefined();
  });
});

describe('words begun in the browser', () => {
  test('are kept, read back and let go', () => {
    const storage = claimed();
    const words = inBrowser(storage);
    expect(words.read('ayse', 'i1')).toBeUndefined();
    words.keep('ayse', 'i1', NEWEST);
    expect(words.read('ayse', 'i1')).toEqual(NEWEST);
    expect(words.read('mehmet', 'i1')).toBeUndefined();
    words.drop('ayse', 'i1');
    expect(words.read('ayse', 'i1')).toBeUndefined();
    expect(Object.keys(storage.data)).toEqual([PERSON_KEY]);
  });

  test.each([
    ['text that is no JSON', '{'],
    ['no object', '"words"'],
    ['nothing', 'null'],
    ['another shape', '{"text":3}'],
  ])('are none where the record holds %s', (_, stored) => {
    const storage = memoryStorage({ [PERSON_KEY]: 'ayse', [KEY]: stored });
    expect(inBrowser(storage).read('ayse', 'i1')).toBeUndefined();
  });

  test.each([undefined, 'mehmet'])('are not put back once the page is for %s', (owner) => {
    const storage = memoryStorage(owner === undefined ? {} : { [PERSON_KEY]: owner });
    inBrowser(storage).keep('ayse', 'i1', FIRST);
    expect(storage.data[KEY]).toBeUndefined();
    expect(inBrowser(storage).read('ayse', 'i1')).toBeUndefined();
  });

  test('go with a sign-out, and stay gone', () => {
    const storage = claimed();
    const words = inBrowser(storage);
    words.keep('ayse', 'i1', FIRST);
    forgetPersonalData(storage);
    expect(words.read('ayse', 'i1')).toBeUndefined();
    words.keep('ayse', 'i1', NEWEST);
    expect(words.read('ayse', 'i1')).toBeUndefined();
  });

  test('are let go only as this tab knows them: newer ones of another tab stay (#3089)', () => {
    const storage = claimed();
    const other = JSON.stringify(NEWEST);
    const words = inBrowser(storage);
    words.keep('ayse', 'i1', FIRST);
    storage.setItem(KEY, other);
    words.drop('ayse', 'i1');
    expect(storage.data[KEY]).toBe(other);
    // Read here, they are known, and may be let go.
    expect(words.read('ayse', 'i1')).toEqual(NEWEST);
    words.drop('ayse', 'i1');
    expect(storage.data[KEY]).toBeUndefined();
  });

  test('a refused write leaves another tab’s record where it is (#3089)', () => {
    const storage = claimed();
    const other = JSON.stringify(FIRST);
    storage.setItem(KEY, other);
    inBrowser({ ...storage, setItem: refuse }).keep('ayse', 'i1', NEWEST);
    expect(storage.data[KEY]).toBe(other);
    expect(inBrowser(storage).read('ayse', 'i1')).toEqual(NEWEST);
  });

  test('last the page’s life where there is no storage', () => {
    const words = inBrowser(null);
    words.keep('ayse', 'i1', FIRST);
    words.keep('ayse', 'i1', NEWEST);
    expect(words.read('ayse', 'i1')).toEqual(NEWEST);
    words.drop('ayse', 'i1');
    expect(words.read('ayse', 'i1')).toBeUndefined();
  });

  test('a refused write keeps the newest words, never the older record', () => {
    const storage = claimed();
    let full = false;
    const words = inBrowser({
      ...storage,
      setItem: (key, value): void => {
        if (full) refuse();
        storage.setItem(key, value);
      },
    });
    words.keep('ayse', 'i1', FIRST);
    full = true;
    words.keep('ayse', 'i1', NEWEST);
    expect(words.read('ayse', 'i1')).toEqual(NEWEST);
    // Nor does a page loaded again find the older words.
    expect(storage.data[KEY]).toBeUndefined();
    // Once there is room again, the record is the copy.
    full = false;
    words.keep('ayse', 'i1', FIRST);
    expect(words.read('ayse', 'i1')).toEqual(FIRST);
    expect(storage.data[KEY]).toBeDefined();
  });

  test('a storage that refuses everything throws nothing through, says so on the page, and the page keeps the words', () => {
    const closed: ClientStorage = {
      getItem: refuse,
      setItem: refuse,
      removeItem: refuse,
      key: refuse,
      length: 0,
    };
    const words = inBrowser(closed);
    expect(words.read('ayse', 'i1')).toBeUndefined();
    words.keep('ayse', 'i1', FIRST);
    expect(words.read('ayse', 'i1')).toEqual(FIRST);
    expect(document.documentElement.dataset['storageFailed']).toContain('begun-test-write');
    expect(document.documentElement.dataset['storageFailed']).toContain('begun-test-read');
    words.drop('ayse', 'i1');
    expect(words.read('ayse', 'i1')).toBeUndefined();
  });
});
