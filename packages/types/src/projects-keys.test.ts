import { describe, expect, test } from 'bun:test';
import {
  PROJECT_KEY_FALLBACK,
  isProjectKey,
  itemKeyOf,
  parseItemKey,
  projectKeyFrom,
  uniqueProjectKey,
} from './projects-keys';

/**
 * Names and the keys they make. The migration that gave every older project its key is held to `projectKeyFrom` over the same
 * names (`packages/db/src/projects-migration.integration.test.ts`), so the database and the code make one key of one name.
 */
const KEY_FIXTURES: readonly (readonly [name: string, key: string])[] = [
  ['İzmir şube açılışı', 'ISA'],
  ['izmir', 'IZM'],
  ['Iğdır', 'IGD'],
  ['ışık testi', 'IT'],
  ['Çağrı merkezi', 'CM'],
  ['Öğrenci Üye Şenliği 2027', 'OUS'],
  ['Website', 'WEB'],
  ['Go', 'GO'],
  ['X', PROJECT_KEY_FALLBACK],
  ['Q4 planning', 'QP'],
  ['2026 bütçesi', 'BUT'],
  ['2026', PROJECT_KEY_FALLBACK],
  ['東京オフィス', PROJECT_KEY_FALLBACK],
  ['🚀 🚀', PROJECT_KEY_FALLBACK],
  ['Crème brûlée — Paris', 'CBP'],
  ['  spaced   out  ', 'SO'],
  ['a-b_c.d', 'ABC'],
  ['Straße', 'STR'],
  ['Москва Ömer', 'OME'],
];

describe('a project’s key from its name', () => {
  test.each(KEY_FIXTURES)('%p makes %p', (name, key) => {
    expect(projectKeyFrom(name)).toBe(key);
    expect(isProjectKey(key)).toBe(true);
  });

  test('the dotted and the dotless i are one letter, whatever the reader’s language', () => {
    expect(projectKeyFrom('İnsan ılık')).toBe(projectKeyFrom('Insan ilik'));
  });
});

describe('a key a project may hold', () => {
  test.each(['IZM', 'AB', 'A1', 'ABCDEFGHIJ', 'Q2026'])('%p is a key', (key) => {
    expect(isProjectKey(key)).toBe(true);
  });

  test.each(['', 'A', 'izm', 'İZM', '1AB', 'AB-1', 'ABCDEFGHIJK', 'A B', 'IZM\n'])(
    '%p is not',
    (key) => {
      expect(isProjectKey(key)).toBe(false);
    },
  );
});

describe('a key no other project of the workspace holds', () => {
  test('the base when it is free', () => {
    expect(uniqueProjectKey('IZM', new Set(['ANK']))).toBe('IZM');
  });

  test('the base and the smallest number from 2 that is free', () => {
    expect(uniqueProjectKey('IZM', new Set(['IZM', 'IZM2', 'IZM4']))).toBe('IZM3');
  });

  test('a long base gives up its last letters to the number, so the key stays ten long', () => {
    const taken = new Set([
      'ABCDEFGHIJ',
      ...Array.from({ length: 8 }, (_, at) => `ABCDEFGHI${String(at + 2)}`),
    ]);
    expect(uniqueProjectKey('ABCDEFGHIJ', taken)).toBe('ABCDEFGH10');
  });
});

describe('an item’s key', () => {
  test('is the project’s key and the item’s number', () => {
    expect(itemKeyOf('IZM', 14)).toBe('IZM-14');
  });

  test('is read back into the two', () => {
    expect(parseItemKey('IZM-14')).toEqual({ projectKey: 'IZM', number: 14 });
    expect(parseItemKey(' izm-14 ')).toEqual({ projectKey: 'IZM', number: 14 });
  });

  test.each([
    'IZM',
    'IZM-0',
    'IZM-014',
    'IZM-',
    '-14',
    '1ZM-14',
    'IZM-14-2',
    'IZM-12345678901',
    'İZM-14',
  ])('%p is no item’s key', (text) => {
    expect(parseItemKey(text)).toBeNull();
  });
});
