/** How words are compared in the lists the page filters by itself, and where a text holds them. */
import { describe, expect, test } from 'bun:test';
import { caseFold, foundIn, searchFold } from './letters';

describe('searchFold', () => {
  test('drops case and marks, and makes I ı İ i one letter', () => {
    expect(searchFold('ĞğIıİiŞşÇçÖöÜü')).toBe('ggiiiissccoouu');
    expect(searchFold('Âlâ Ñandú café')).toBe('ala nandu cafe');
  });

  test('is the same for a letter in one piece and a letter with its mark apart', () => {
    expect(searchFold('Şükrü Çağlayan'.normalize('NFD'))).toBe('sukru caglayan');
  });

  test('keeps letters of their own, and the vowels Hindi and Arabic write as marks', () => {
    expect(searchFold('Straße Ødegård Łódź')).toBe('straße ødegard łodz');
    expect(searchFold('हिन्दी')).toBe('हिन्दी');
  });
});

describe('caseFold', () => {
  test('drops case alone: ç is not c, and one letter however it is composed', () => {
    expect(caseFold('ÇAĞLA')).toBe('çağla');
    expect(caseFold('Çağla'.normalize('NFD'))).toBe('çağla');
    expect(caseFold('Iğdır İzmir')).toBe('iğdir izmir');
  });
});

describe('foundIn', () => {
  const written = (text: string, words: string): string[] =>
    foundIn(text, words).map(({ start, end }) => text.slice(start, end));

  test('says where the words are as they are written', () => {
    expect(foundIn('Yeni şifremi', 'SIFRE')).toEqual([{ start: 5, end: 10 }]);
    expect(written('İşte iş, IŞ', 'is')).toEqual(['İş', 'iş', 'IŞ']);
    expect(written('aaaaa', 'aa')).toEqual(['aa', 'aa']);
  });

  test('takes the marks after a letter with it, and is not moved by them or by a pair of code units', () => {
    const text = '🚀 görüş, ş'.normalize('NFD');
    expect(written(text, 'gorus')).toEqual(['görüş'.normalize('NFD')]);
    expect(written(text, 's')).toEqual(['ş'.normalize('NFD'), 'ş'.normalize('NFD')]);
  });

  test('takes a whole letter that folds to several, though the words end inside it', () => {
    expect(written('한국', '하')).toEqual(['한']);
  });

  test('finds nothing for nothing, and for marks alone', () => {
    expect(foundIn('words', '')).toEqual([]);
    expect(foundIn('words', '\u0327')).toEqual([]);
    expect(foundIn('', 'a')).toEqual([]);
  });
});
