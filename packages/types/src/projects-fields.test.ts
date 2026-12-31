import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  CreateFieldOptionRequest,
  CreateProjectFieldRequest,
  FIELD_EMAIL_MAX,
  FIELD_KINDS,
  FIELD_NAME_KEY_MAX,
  FIELD_NAME_MAX,
  FIELD_NUMBER_DECIMALS_MAX,
  FIELD_NUMBER_MAX,
  FIELD_OPTIONS_MAX,
  FIELD_TEXT_MAX,
  FIELD_URL_MAX,
  FIELDS_PER_PROJECT_MAX,
  FieldValueInput,
  ProjectField,
  ReorderFieldOptionsRequest,
  ReorderProjectFieldsRequest,
  SnapshotFieldValue,
  UpdateFieldOptionRequest,
  UpdateProjectFieldRequest,
  clearsField,
  fieldValueFits,
  isOptionFieldKind,
  type FieldKind,
} from './projects-fields';
import { SAVED_VIEW_COLUMNS_MAX } from './projects-view-columns';
import { STATUS_TONES } from './projects-tones';
import { WORK_ITEM_TITLE_MAX } from './projects';

const ID = '0192d7a8-0000-7000-8000-000000000001';
const OTHER_ID = '0192d7a8-0000-7000-8000-000000000002';

describe('a project’s fields on the wire (D-457)', () => {
  test('nine kinds; eight fields a project, which fit a saved view beside the List’s eleven columns of its own', () => {
    expect([...FIELD_KINDS]).toEqual([
      'text',
      'number',
      'date',
      'select',
      'multi_select',
      'person',
      'checkbox',
      'url',
      'email',
    ]);
    expect(FIELDS_PER_PROJECT_MAX).toBe(8);
    expect(FIELDS_PER_PROJECT_MAX + 11).toBeLessThanOrEqual(SAVED_VIEW_COLUMNS_MAX);
    expect(FIELD_TEXT_MAX).toBe(WORK_ITEM_TITLE_MAX);
    expect(FIELD_KINDS.filter(isOptionFieldKind)).toEqual(['select', 'multi_select']);
  });

  test('a field is made with its kind’s own settings and nothing else: a number’s look, a select’s options', () => {
    const made = (body: unknown): boolean => Value.Check(CreateProjectFieldRequest, body);
    for (const kind of ['text', 'date', 'person', 'checkbox', 'url', 'email'] as const)
      expect(made({ id: ID, name: 'İş akışı', kind })).toBe(true);
    expect(
      made({ id: ID, name: 'Tutar', kind: 'number', number: { style: 'plain', decimals: 0 } }),
    ).toBe(true);
    expect(
      made({ id: ID, name: 'Oran', kind: 'number', number: { style: 'percent', decimals: 1 } }),
    ).toBe(true);
    expect(
      made({
        id: ID,
        name: 'Bütçe',
        kind: 'number',
        number: { style: 'currency', currency: 'TRY', decimals: 2 },
      }),
    ).toBe(true);
    expect(made({ id: ID, name: 'Aşama', kind: 'select' })).toBe(true);
    expect(
      made({
        id: ID,
        name: 'Ekip',
        kind: 'multi_select',
        options: [
          { id: OTHER_ID, name: 'Ön yüz', tone: 'teal' },
          { id: ID, name: 'Arka uç' },
        ],
      }),
    ).toBe(true);

    for (const wrong of [
      // A number without its look, or with another kind's settings.
      { id: ID, name: 'Tutar', kind: 'number' },
      { id: ID, name: 'Tutar', kind: 'number', number: { style: 'currency', decimals: 2 } },
      {
        id: ID,
        name: 'Tutar',
        kind: 'number',
        number: { style: 'currency', currency: 'try', decimals: 2 },
      },
      {
        id: ID,
        name: 'Tutar',
        kind: 'number',
        number: { style: 'percent', currency: 'TRY', decimals: 2 },
      },
      {
        id: ID,
        name: 'Tutar',
        kind: 'number',
        number: { style: 'plain', decimals: FIELD_NUMBER_DECIMALS_MAX + 1 },
      },
      { id: ID, name: 'Tutar', kind: 'number', number: { style: 'scientific', decimals: 2 } },
      // Options on a kind that has none, a look on a kind that is no number.
      { id: ID, name: 'Not', kind: 'text', options: [] },
      { id: ID, name: 'Gün', kind: 'date', number: { style: 'plain', decimals: 0 } },
      // A kind of none of the nine, a name of none or too many characters or of two lines, more than fifty options.
      { id: ID, name: 'Formül', kind: 'formula' },
      { id: ID, name: '', kind: 'text' },
      { id: ID, name: ' ', kind: 'text' },
      { id: ID, name: 'ş'.repeat(FIELD_NAME_MAX + 1), kind: 'text' },
      { id: ID, name: 'İki\nsatır', kind: 'text' },
      {
        id: ID,
        name: 'Çok',
        kind: 'select',
        options: Array.from({ length: FIELD_OPTIONS_MAX + 1 }, (_, at) => ({
          id: ID,
          name: String(at),
        })),
      },
      // An id that is not one, and anything else.
      { id: 'ID', name: 'Müşteri', kind: 'text' },
      { id: ID, name: 'Müşteri', kind: 'text', required: true },
    ])
      expect(made(wrong)).toBe(false);
    expect(Value.Check(CreateFieldOptionRequest, { id: ID, name: 'Açık', tone: 'orange' })).toBe(
      false,
    );
  });

  test('a change renames, re-formats or recolours; a kind never changes; an order names each once', () => {
    expect(Value.Check(UpdateProjectFieldRequest, { name: 'Müşteri adı' })).toBe(true);
    expect(
      Value.Check(UpdateProjectFieldRequest, { number: { style: 'percent', decimals: 0 } }),
    ).toBe(true);
    expect(Value.Check(UpdateProjectFieldRequest, {})).toBe(false);
    expect(Value.Check(UpdateProjectFieldRequest, { kind: 'number' })).toBe(false);
    expect(Value.Check(UpdateFieldOptionRequest, { tone: 'pink' })).toBe(true);
    expect(Value.Check(UpdateFieldOptionRequest, {})).toBe(false);
    expect(Value.Check(ReorderProjectFieldsRequest, { ids: [ID, OTHER_ID] })).toBe(true);
    expect(Value.Check(ReorderProjectFieldsRequest, { ids: [ID, ID] })).toBe(false);
    expect(
      Value.Check(ReorderProjectFieldsRequest, {
        ids: Array.from({ length: FIELDS_PER_PROJECT_MAX + 1 }, () => ID),
      }),
    ).toBe(false);
    expect(Value.Check(ReorderFieldOptionsRequest, { ids: [OTHER_ID, ID] })).toBe(true);
  });

  test('a field as answered carries its kind’s settings and no other', () => {
    expect(
      Value.Check(ProjectField, {
        id: ID,
        name: 'Bütçe',
        kind: 'number',
        number: { style: 'currency', currency: 'EUR', decimals: 2 },
      }),
    ).toBe(true);
    expect(
      Value.Check(ProjectField, {
        id: ID,
        name: 'Aşama',
        kind: 'select',
        options: [{ id: OTHER_ID, name: 'Açık', tone: 'green' }],
      }),
    ).toBe(true);
    expect(Value.Check(ProjectField, { id: ID, name: 'Aşama', kind: 'select' })).toBe(false);
    expect(Value.Check(ProjectField, { id: ID, name: 'Tutar', kind: 'number' })).toBe(false);
  });

  test('a value fits its kind, or is refused at the boundary', () => {
    const fits: readonly (readonly [FieldKind, FieldValueInput])[] = [
      ['text', 'Ege Lojistik'],
      ['text', 'ş'.repeat(FIELD_TEXT_MAX)],
      ['number', 0],
      ['number', -1250.5],
      ['number', FIELD_NUMBER_MAX],
      ['number', -FIELD_NUMBER_MAX],
      ['number', 0.0001],
      ['date', '2028-02-29'],
      ['select', ID],
      ['multi_select', [ID, OTHER_ID]],
      ['person', ID],
      ['checkbox', true],
      ['url', 'https://purlay.test/İzmir?q=çağrı#ödeme'],
      ['url', `http://purlay.test/${'a'.repeat(FIELD_URL_MAX - 19)}`],
      ['email', 'ayse@örnek.test'],
    ];
    for (const [kind, value] of fits)
      expect([kind, fieldValueFits(kind, value)]).toEqual([kind, true]);

    const refused: readonly (readonly [FieldKind, FieldValueInput])[] = [
      ['text', ''],
      ['text', ' '],
      ['text', 'ş'.repeat(FIELD_TEXT_MAX + 1)],
      ['text', 'iki\nsatır'],
      ['text', 12],
      ['number', FIELD_NUMBER_MAX + 1],
      ['number', 100_000_000_000],
      ['number', 0.00001],
      ['number', 0.1 + 0.2],
      ['number', '12'],
      ['date', '2027-02-29'],
      ['date', '20.12.2026'],
      ['select', ID.toUpperCase()],
      ['select', [ID]],
      ['multi_select', [ID, ID]],
      ['multi_select', ID],
      ['person', 'ayse'],
      ['checkbox', 'true'],
      ['url', 'purlay.test'],
      ['url', 'ftp://purlay.test'],
      ['url', 'javascript:alert(1)'],
      ['url', 'https://purlay test'],
      ['url', 'https://purlay.test/\u202Egnp.exe'],
      ['url', `https://purlay.test/${'a'.repeat(FIELD_URL_MAX)}`],
      ['email', 'ayse'],
      ['email', 'ayse@purlay'],
      // What the address rule lets by and no column can hold, or no eye can read.
      ['email', 'ay\0se@purlay.test'],
      ['email', 'ay\uD800se@purlay.test'],
      ['email', 'ayse\u202E@purlay.test'],
      ['email', `${'a'.repeat(FIELD_EMAIL_MAX)}@purlay.test`],
    ];
    for (const [kind, value] of refused)
      expect([kind, value, fieldValueFits(kind, value)]).toEqual([kind, value, false]);
  });

  test('a length is counted in characters, as the table counts it: an emoji is one, and a text’s edge spaces are none', () => {
    // Outside the basic plane: two UTF-16 units each, one code point each.
    const rocket = '🚀';
    const link = 'https://purlay.test/';
    const domain = '@purlay.test';
    const linkOf = (length: number): string => `${link}${rocket.repeat(length - link.length)}`;
    const bounds: readonly (readonly [FieldKind, (length: number) => string, number])[] = [
      ['text', (length: number): string => rocket.repeat(length), FIELD_TEXT_MAX],
      ['url', linkOf, FIELD_URL_MAX],
      [
        'email',
        (length: number): string => `${rocket.repeat(length - domain.length)}${domain}`,
        FIELD_EMAIL_MAX,
      ],
    ];
    for (const [kind, ofLength, max] of bounds) {
      expect([kind, fieldValueFits(kind, ofLength(max))]).toEqual([kind, true]);
      expect([kind, fieldValueFits(kind, ofLength(max + 1))]).toEqual([kind, false]);
    }
    expect(fieldValueFits('text', rocket.repeat(150))).toBe(true);
    // A text is kept trimmed, so it is counted trimmed, as the request boundary counts a name.
    expect(fieldValueFits('text', `  ${rocket.repeat(FIELD_TEXT_MAX)}  `)).toBe(true);
    // The request's own shape lets the longest of them through to this check.
    expect(Value.Check(FieldValueInput, linkOf(FIELD_URL_MAX))).toBe(true);
  });

  test('null clears any field, false a checkbox and [] a multi-select; nothing else clears', () => {
    for (const kind of FIELD_KINDS) expect(clearsField(kind, null)).toBe(true);
    expect(clearsField('checkbox', false)).toBe(true);
    expect(clearsField('multi_select', [])).toBe(true);
    expect(clearsField('text', '')).toBe(false);
    expect(clearsField('checkbox', true)).toBe(false);
    expect(clearsField('select', [])).toBe(false);
    expect(fieldValueFits('checkbox', false)).toBe(false);
    expect(fieldValueFits('multi_select', [])).toBe(false);
  });

  test('a snapshot carries an option by its place and a tick as true', () => {
    for (const value of ['Ege', 12.5, true, [0, 3], '2026-12-20'])
      expect(Value.Check(SnapshotFieldValue, value)).toBe(true);
    for (const value of [false, null, [-1], [ID]])
      expect(Value.Check(SnapshotFieldValue, value)).toBe(false);
  });

  test('the database holds the same kinds, tones, lengths, places and digits (projects/0031)', () => {
    const migration = readFileSync(
      'packages/db/migrations/projects/0031_projects_fields.sql',
      'utf8',
    );
    const listed = (pattern: RegExp): (string | undefined)[] =>
      [...(pattern.exec(migration)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
    expect(listed(/kind {10}TEXT NOT NULL CHECK \(kind IN \(([^)]*)\)\)/)).toEqual([
      ...FIELD_KINDS,
    ]);
    expect(listed(/CHECK \(tone IN \(([^)]*)\)\)/)).toEqual([...STATUS_TONES]);
    for (const bound of [
      `CHECK (char_length(name) BETWEEN 1 AND ${String(FIELD_NAME_MAX)})`,
      `CHECK (char_length(name_key) BETWEEN 1 AND ${String(FIELD_NAME_KEY_MAX)})`,
      `CHECK (decimals BETWEEN 0 AND ${String(FIELD_NUMBER_DECIMALS_MAX)})`,
      `WHEN 'text' THEN char_length(text_value) BETWEEN 1 AND ${String(FIELD_TEXT_MAX)}`,
      `WHEN 'url' THEN char_length(text_value) BETWEEN 1 AND ${String(FIELD_URL_MAX)}`,
      `WHEN 'email' THEN char_length(text_value) BETWEEN 1 AND ${String(FIELD_EMAIL_MAX)}`,
      `CHECK (position BETWEEN 0 AND ${String(FIELD_OPTIONS_MAX - 1)})`,
      // Fifteen digits, four of them decimals: the largest value the column holds is the contract's.
      `NUMERIC(15, ${String(FIELD_NUMBER_DECIMALS_MAX)})`,
    ])
      expect(migration).toContain(bound);
    expect(String(FIELD_NUMBER_MAX)).toBe(`${'9'.repeat(15 - FIELD_NUMBER_DECIMALS_MAX)}.9999`);
  });
});
