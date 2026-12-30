/** A pasted text read as a list of titles (D-535): its lines, its marks, its limits, and the line that cannot be a title. */
import { describe, expect, test } from 'bun:test';
import { WORK_ITEMS_MADE_PER_REQUEST_MAX, WORK_ITEM_TITLE_MAX } from '@purlay/types';
import { pastedListOf } from './pasted-list';

const titlesOf = (text: string): readonly string[] | string | null => {
  const list = pastedListOf(text);
  if (list === null) return null;
  return list.kind === 'titles' ? list.titles : list.kind;
};

describe('a pasted text as a list', () => {
  test('a line is a title whatever ends it; empty lines and the spaces and tabs around a line are left out', () => {
    expect(titlesOf('Iğdır şubesi\r\n\r\n  İzmir çatısı \r\n\tŞube açılışı\r\n')).toEqual([
      'Iğdır şubesi',
      'İzmir çatısı',
      'Şube açılışı',
    ]);
    for (const end of ['\n', '\r', '\v', '\f', '\u0085', '\u2028', '\u2029'])
      expect(titlesOf(`Bir${end}İki`)).toEqual(['Bir', 'İki']);
  });

  test('one line is no list, with its line break or empty lines about it too', () => {
    for (const text of ['', 'Tek satır', '- Tek satır', '\nTek satır\n', ' \n\t\n'])
      expect(pastedListOf(text)).toBeNull();
    // Marks with nothing after them make nothing.
    expect(pastedListOf('-\n*\n')).toBeNull();
  });

  test('a list’s marks are taken off, one bullet, number and box each', () => {
    expect(
      titlesOf(
        '- Bir\n* İki\n+ Üç\n•\tDört\n  ◦ Beş\n- [ ] Altı\n- [x] Yedi\n[ ] Sekiz\n☐ Dokuz\n– On\n-',
      ),
    ).toEqual(['Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz', 'On']);
    expect(titlesOf('1. Bir\n2) İki\n   1. İçinde\n   - Yanında\n3.\t[ ] Üç')).toEqual([
      'Bir',
      'İki',
      'İçinde',
      'Yanında',
      'Üç',
    ]);
  });

  test('what only looks like a mark stays', () => {
    const lines = [
      '-5 derece deposu',
      '1.5 metrelik raf',
      '*önemli* not',
      '2026. yıl raporu',
      '[A] blok',
    ];
    expect(titlesOf(lines.join('\n'))).toEqual(lines);
    // Ordinals, which Turkish writes with a full stop: they do not count the lines.
    expect(titlesOf('3. kat boyası\n5. kat elektriği')).toEqual([
      '3. kat boyası',
      '5. kat elektriği',
    ]);
    expect(titlesOf('Zemin\n2. kat boyası')).toEqual(['Zemin', '2. kat boyası']);
  });

  test('a hundred are a list, a hundred and one are too many', () => {
    const lines = (count: number): string =>
      Array.from({ length: count }, (_, at) => `Satır ${String(at + 1)}`).join('\n');
    expect(titlesOf(lines(WORK_ITEMS_MADE_PER_REQUEST_MAX))).toHaveLength(100);
    expect(pastedListOf(lines(WORK_ITEMS_MADE_PER_REQUEST_MAX + 1))).toEqual({
      kind: 'tooMany',
      count: 101,
    });
  });

  test('the first line that cannot be a title is named by where it stands in the text', () => {
    const long = 'ş'.repeat(WORK_ITEM_TITLE_MAX + 1);
    expect(pastedListOf(`Bir\n\n- ${long}\nİki\tsütun`)).toEqual({
      kind: 'refused',
      count: 3,
      line: 3,
      title: long,
    });
    // Windows' two characters end one line.
    expect(pastedListOf(`Bir\r\n\r\n${long}\r\n`)).toMatchObject({ line: 3 });
    expect(pastedListOf('Bir\nAyşe\t12.12.2026')).toMatchObject({ kind: 'refused', line: 2 });
    expect(titlesOf(`Bir\n${'😀'.repeat(WORK_ITEM_TITLE_MAX)}`)).toHaveLength(2);
  });
});
