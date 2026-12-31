import { describe, expect, test } from 'bun:test';
import type { ProjectField, User } from '@purlay/types';
import { tr as trCatalogue } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import {
  choicesInCell,
  fieldColumnOf,
  fieldColumnWidth,
  hintOf,
  numberShown,
  readNumber,
  readTyped,
  shortAddress,
  typedNumber,
  valueWords,
} from './field-text';

const tr = createTranslate('tr', trCatalogue);

const SEGMENT: ProjectField = {
  id: '0199155c-7301-7b7f-8c11-2a4d3f9e1b70',
  name: 'Segment',
  kind: 'multi_select',
  options: [
    { id: '0199155c-7311-7b7f-8c11-2a4d3f9e1b70', name: 'Kurumsal', tone: 'blue' },
    { id: '0199155c-7312-7b7f-8c11-2a4d3f9e1b70', name: 'KOBİ', tone: 'green' },
  ],
};
const AMOUNT: ProjectField = {
  id: '0199155c-7302-7b7f-8c11-2a4d3f9e1b70',
  name: 'Sözleşme bedeli',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 0 },
};
const OWNER: ProjectField = {
  id: '0199155c-7303-7b7f-8c11-2a4d3f9e1b70',
  name: 'Sorumlu',
  kind: 'person',
};
const AYSE: User = {
  id: '0199155c-7401-7b7f-8c11-2a4d3f9e1b70',
  username: 'ayse',
  displayName: 'Ayşe Demir',
} as User;

describe('a field’s column', () => {
  test('is keyed as a saved view names a field, as wide as its kind or its name needs', () => {
    expect(fieldColumnOf(AMOUNT)).toBe(`f:${AMOUNT.id}`);
    expect(fieldColumnWidth({ kind: 'select', name: 'Aşama' })).toBe(132);
    // Its name asks 186; every width stands on the 4 px step.
    expect(fieldColumnWidth(AMOUNT)).toBe(188);
  });

  test('a multi-select’s cell shows a later choice only whole, with room left for its “+n”', () => {
    // Of the column's 196 px, 178 are inside its padding and a measure's slack; each character here is 7 px.
    const fits = (names: readonly string[], width = 196): number =>
      choicesInCell(width, names, (text) => text.length * 7);
    expect(fits([])).toBe(0);
    expect(fits(['Kamu kurumları ve belediyeler'])).toBe(1);
    expect(fits(['Kurumsal', 'KOBİ'])).toBe(2);
    expect(fits(['Kurumsal', 'KOBİ', 'Kamu', 'Bireysel'])).toBe(2);
    // The scan's cell: the second would be cut to its first letter, so it is counted in the "+n" instead.
    expect(fits(['Kamu kurumları', 'Özel sektör', 'KOBİ', 'Bireysel'])).toBe(1);
    // Whole beside the first, but not with a "+n" after it as well.
    expect(fits(['Kurumsal', 'Belediyeler'])).toBe(2);
    expect(fits(['Kurumsal', 'Belediyeler', 'KOBİ'])).toBe(1);
    // A column made wider or narrower shows what now fits.
    expect(fits(['Kamu kurumları', 'Özel sektör', 'KOBİ'], 260)).toBe(2);
    expect(fits(['Kurumsal', 'KOBİ'], 80)).toBe(1);
  });

  test('an empty cell’s hint names what goes in, a number’s by its look', () => {
    expect(hintOf(AMOUNT)).toBe('projects.fields.hint.amount');
    expect(hintOf({ ...AMOUNT, number: { style: 'percent', decimals: 0 } })).toBe(
      'projects.fields.hint.rate',
    );
    expect(hintOf(SEGMENT)).toBe('projects.fields.hint.multi_select');
  });
});

describe('a value in words', () => {
  test('a choice by its names in the value’s order, an index the field lost passed over', () => {
    expect(valueWords(tr, 'tr', SEGMENT, [1, 0, 7], [])).toBe('KOBİ, Kurumsal');
    expect(valueWords(tr, 'tr', SEGMENT, [7], [])).toBeNull();
  });

  test('a number as its field shows it, in the person’s language', () => {
    expect(valueWords(tr, 'tr', AMOUNT, 412_500, [])).toBe('₺412.500');
    expect(numberShown(45, { style: 'percent', decimals: 0 }, 'tr')).toBe('%45');
    expect(numberShown(1250.5, { style: 'plain', decimals: 1 }, 'en')).toBe('1,250.5');
  });

  test('a person by name, one who left as a former member; nothing held is null', () => {
    expect(valueWords(tr, 'tr', OWNER, AYSE.id, [AYSE])).toBe('Ayşe Demir');
    expect(valueWords(tr, 'tr', OWNER, '0199155c-7499-7b7f-8c11-2a4d3f9e1b70', [AYSE])).toBe(
      'Eski bir üye',
    );
    expect(valueWords(tr, 'tr', OWNER, undefined, [AYSE])).toBeNull();
  });

  test('an address without its scheme', () => {
    expect(shortAddress('https://acme.com.tr/teklif/')).toBe('acme.com.tr/teklif');
  });
});

describe('a typed number, as the person’s language writes it', () => {
  test('Turkish: a comma before the decimals, dots only between groups of three', () => {
    expect(readNumber('1250,5', 'tr')).toEqual({ value: 1250.5, decimals: 1 });
    expect(readNumber('412.500', 'tr')).toEqual({ value: 412_500, decimals: 0 });
    expect(readNumber('412.500,50', 'tr')).toEqual({ value: 412_500.5, decimals: 2 });
    expect(readNumber('₺ 412.500', 'tr')).toEqual({ value: 412_500, decimals: 0 });
    expect(readNumber('-3', 'tr')).toEqual({ value: -3, decimals: 0 });
  });

  test('a separator anywhere else is refused, never guessed', () => {
    expect(readNumber('1.5', 'tr')).toBeNull();
    expect(readNumber('1.50,5,2', 'tr')).toBeNull();
    expect(readNumber('12.34.5', 'tr')).toBeNull();
    expect(readNumber('abc', 'tr')).toBeNull();
    expect(readNumber('1,5', 'en')).toBeNull();
    expect(readNumber('412,500.50', 'en')).toEqual({ value: 412_500.5, decimals: 2 });
  });

  test('more than four decimals or eleven digits is said, not rounded', () => {
    expect(readTyped(AMOUNT, '1,23456', 'tr')).toEqual({ kind: 'invalid', why: 'decimals' });
    expect(readTyped(AMOUNT, '100000000000', 'tr')).toEqual({ kind: 'invalid', why: 'tooBig' });
    expect(readTyped(AMOUNT, '1.5', 'tr')).toEqual({ kind: 'invalid', why: 'number' });
    expect(readTyped(AMOUNT, '  ', 'tr')).toEqual({ kind: 'value', value: null });
  });

  test('a stored number is typed back with the person’s decimal mark and no grouping', () => {
    expect(typedNumber(412_500.5, 'tr')).toBe('412500,5');
    expect(readNumber(typedNumber(412_500.5, 'tr'), 'tr')?.value).toBe(412_500.5);
  });
});

describe('a typed link, e-mail or text', () => {
  test('is the field’s kind or says why not', () => {
    expect(readTyped({ kind: 'url' }, 'https://acme.com.tr', 'tr')).toEqual({
      kind: 'value',
      value: 'https://acme.com.tr',
    });
    expect(readTyped({ kind: 'url' }, 'acme.com.tr', 'tr')).toEqual({
      kind: 'invalid',
      why: 'url',
    });
    expect(readTyped({ kind: 'email' }, 'ayse@acme.com.tr', 'tr')).toEqual({
      kind: 'value',
      value: 'ayse@acme.com.tr',
    });
    expect(readTyped({ kind: 'email' }, 'ayse@', 'tr')).toEqual({ kind: 'invalid', why: 'email' });
    expect(readTyped({ kind: 'text' }, 'x'.repeat(201), 'tr')).toEqual({
      kind: 'invalid',
      why: 'text',
    });
    expect(readTyped({ kind: 'text' }, '  Çağrı merkezi  ', 'tr')).toEqual({
      kind: 'value',
      value: 'Çağrı merkezi',
    });
  });
});
