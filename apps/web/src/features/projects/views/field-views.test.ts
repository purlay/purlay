/**
 * A view of the List by a project's own fields (D-457, F6): its filter's clauses in the address (`field=`), the fields it hides
 * (`hide=`), its sort and grouping by a field, the round trip through a saved view's definition, and a view read against the
 * project's fields as they are now (`known-fields.ts`): a field since deleted passed over without a word.
 */
import { describe, expect, test } from 'bun:test';
import {
  FIELD_KINDS,
  SAVED_VIEW_ASSIGNEES_MAX,
  SavedViewDefinition,
  groupsByKind,
  type FieldClause,
  type ProjectField,
  type TreeSort,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { fieldViewsEn } from '../../../i18n/catalogue/field-views-en';
import { fieldViewsTr } from '../../../i18n/catalogue/field-views-tr';
import { fieldsEn } from '../../../i18n/catalogue/fields-en';
import { fieldsTr } from '../../../i18n/catalogue/fields-tr';
import { fieldFilterAddress, fieldFilterIn } from './field-filters';
import { knownFields } from './known-fields';
import { filterAddress, filterIn } from './more-filters';
import {
  PLAIN_STATE,
  addressOf,
  definitionOf,
  hiddenOf,
  isModified,
  stateIn,
  stateOfDefinition,
  type ViewState,
} from './view-state';

const SEGMENT = '0199155c-8100-7b7f-8c11-2a4d3f9e1c01';
const BUDGET = '0199155c-8100-7b7f-8c11-2a4d3f9e1c02';
const REVIEW = '0199155c-8100-7b7f-8c11-2a4d3f9e1c03';
const OWNER = '0199155c-8100-7b7f-8c11-2a4d3f9e1c04';
const LEGAL = '0199155c-8100-7b7f-8c11-2a4d3f9e1c05';
const NOTE = '0199155c-8100-7b7f-8c11-2a4d3f9e1c06';
const UNITS = '0199155c-8100-7b7f-8c11-2a4d3f9e1c07';
const GONE = '0199155c-8100-7b7f-8c11-2a4d3f9e1c99';
const CORPORATE = '0199155c-8100-7b7f-8c11-2a4d3f9e1d01';
const SME = '0199155c-8100-7b7f-8c11-2a4d3f9e1d02';
const ADA = '0199155c-8100-7b7f-8c11-2a4d3f9e1e01';

const FIELDS: readonly ProjectField[] = [
  {
    id: SEGMENT,
    name: 'Müşteri segmenti',
    kind: 'select',
    options: [
      { id: CORPORATE, name: 'Kurumsal', tone: 'blue' },
      { id: SME, name: 'KOBİ', tone: 'green' },
    ],
  },
  {
    id: BUDGET,
    name: 'Sözleşme bedeli',
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 2 },
  },
  { id: REVIEW, name: 'Denetim günü', kind: 'date' },
  { id: OWNER, name: 'Onaylayan', kind: 'person' },
  { id: LEGAL, name: 'Hukuk onayı', kind: 'checkbox' },
  { id: NOTE, name: 'Not', kind: 'text' },
  { id: UNITS, name: 'Etkilenen birimler', kind: 'multi_select', options: [] },
];

/** Each value list in the address's canonical order (sorted as written, `none` among them), so a round trip is the same list. */
const CLAUSES: readonly FieldClause[] = [
  { field: SEGMENT, options: [SME, null] },
  { field: BUDGET, atLeast: 1000, atMost: 2500.5 },
  { field: REVIEW, dates: [null, 'this_week'] },
  { field: OWNER, people: [ADA, null] },
  { field: LEGAL, ticked: true },
  { field: NOTE, empty: false },
];

const applied = (changes: Readonly<Record<string, string | null>>): string => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(changes)) if (value !== null) params.set(name, value);
  const written = params.toString();
  return written === '' ? '' : `?${written}`;
};

describe('a field’s clauses in the address (field=)', () => {
  test('each kind of clause round-trips, in one canonical form whatever order it was made in', () => {
    const written = fieldFilterAddress(CLAUSES);
    expect(written).not.toBeNull();
    const read = fieldFilterIn(written);
    expect(read).toHaveLength(CLAUSES.length);
    for (const clause of CLAUSES) expect(read).toContainEqual(clause);
    expect(fieldFilterAddress([...CLAUSES].reverse())).toBe(written);
    expect(fieldFilterAddress([{ field: SEGMENT, options: [null, SME] }])).toBe(
      fieldFilterAddress([{ field: SEGMENT, options: [SME, null] }]),
    );
    expect(fieldFilterAddress([{ field: REVIEW, dates: ['this_week', null] }])).toBe(
      `${REVIEW}.d.none~this_week`,
    );
    expect(fieldFilterAddress([])).toBeNull();
    expect(fieldFilterAddress(undefined)).toBeNull();
  });

  test('one bound alone is a clause; neither, both the wrong way round, or a bound past a field’s is none', () => {
    expect(fieldFilterIn(`${BUDGET}.n.~500`)).toEqual([{ field: BUDGET, atMost: 500 }]);
    expect(fieldFilterIn(`${BUDGET}.n.-20~`)).toEqual([{ field: BUDGET, atLeast: -20 }]);
    expect(fieldFilterIn(`${BUDGET}.n.~`)).toEqual([]);
    expect(fieldFilterIn(`${BUDGET}.n.900~100`)).toEqual([]);
    expect(fieldFilterIn(`${BUDGET}.n.1e12~`)).toEqual([]);
    expect(fieldFilterIn(`${BUDGET}.n.ten~`)).toEqual([]);
    expect(fieldFilterIn(`${BUDGET}.n.1~2~3`)).toEqual([]);
  });

  test('what is not a clause is passed over, the others kept: a mistyped id, letter or value, a field twice', () => {
    expect(fieldFilterIn(null)).toEqual([]);
    expect(fieldFilterIn('')).toEqual([]);
    expect(fieldFilterIn(`not-an-id.o.none`)).toEqual([]);
    expect(fieldFilterIn(`${SEGMENT}.x.none`)).toEqual([]);
    expect(fieldFilterIn(`${SEGMENT}.o.`)).toEqual([]);
    expect(fieldFilterIn(`${SEGMENT}.o.kurumsal`)).toEqual([]);
    expect(fieldFilterIn(`${REVIEW}.d.tomorrow`)).toEqual([]);
    expect(fieldFilterIn(`${LEGAL}.t.yes`)).toEqual([]);
    expect(fieldFilterIn(`${NOTE}.e.2`)).toEqual([]);
    expect(fieldFilterIn(`${LEGAL}.t.0,${LEGAL}.t.1,${NOTE}.e.1`)).toEqual([
      { field: LEGAL, ticked: false },
      { field: NOTE, empty: true },
    ]);
    // A value twice is the value once.
    expect(fieldFilterIn(`${SEGMENT}.o.none~none`)).toEqual([{ field: SEGMENT, options: [null] }]);
  });

  test('more people than a saved view’s clause holds is no clause, so the address never makes one the schema refuses', () => {
    const many = Array.from(
      { length: SAVED_VIEW_ASSIGNEES_MAX + 1 },
      (_, at) => `0199155c-8100-7b7f-8c11-${String(at).padStart(12, '0')}`,
    );
    expect(fieldFilterIn(`${OWNER}.p.${many.join('~')}`)).toEqual([]);
  });

  test('More filters reads and writes them with its other clauses', () => {
    const filter = filterIn(`?field=${fieldFilterAddress(CLAUSES) ?? ''}&priority=high`);
    expect(filter.priorities).toEqual(['high']);
    expect(filter.fields).toHaveLength(CLAUSES.length);
    expect(filterAddress(filter).field).toBe(fieldFilterAddress(CLAUSES));
    expect(filterIn('?field=')).toEqual({});
  });
});

describe('a List view by the fields, through the address and a saved view', () => {
  const BY_FIELDS: ViewState = {
    only: null,
    filter: { fields: CLAUSES, hideFinished: true },
    grouping: `f:${SEGMENT}`,
    sort: [
      { key: `f:${BUDGET}`, dir: 'desc' },
      { key: 'due', dir: 'asc' },
    ],
    hidden: [...hiddenOf(PLAIN_STATE), `f:${NOTE}`, `f:${UNITS}`].toSorted(),
  };

  test('definition → state → address → state → definition is the same view', () => {
    const definition = definitionOf(BY_FIELDS, 'list');
    expect(Value.Check(SavedViewDefinition, definition)).toBe(true);
    const saved = stateOfDefinition(definition, 'list');
    const address = applied(addressOf(PLAIN_STATE, saved, 'list'));
    expect(address).toContain('hide=');
    expect(address).toContain('field=');
    const shown = stateIn(address, PLAIN_STATE, 'list');
    expect(isModified(saved, shown, 'list')).toBe(false);
    expect(definitionOf(shown, 'list')).toEqual(definition);
  });

  test('the fields hidden are hide= alone: the List’s own columns change without showing them, and hide= empty shows them', () => {
    const saved = stateOfDefinition(definitionOf(BY_FIELDS, 'list'), 'list');
    const ownColumns = stateIn('?cols=status,assignee', saved, 'list');
    expect(hiddenOf(ownColumns)).toContain(`f:${NOTE}`);
    expect(hiddenOf(ownColumns)).not.toContain('status');
    const shownAll = stateIn('?hide=', saved, 'list');
    expect(hiddenOf(shownAll).filter((key) => key.startsWith('f:'))).toEqual([]);
    expect(stateIn(`?hide=f:${NOTE},nonsense,f:${NOTE}`, PLAIN_STATE, 'list').hidden).toContain(
      `f:${NOTE}`,
    );
  });

  test('an older view, saved before the fields, reads as it did', () => {
    const old = stateOfDefinition({ v: 1, group: 'status', sort: 'due' }, 'list');
    expect(old.grouping).toBe('status');
    expect(old.filter).toEqual({});
    expect(old.sort).toEqual([{ key: 'due', dir: 'asc' }] satisfies TreeSort);
  });
});

describe('a view read against the project’s fields (known-fields.ts)', () => {
  const NAMING_GONE: ViewState = {
    only: null,
    filter: {
      statuses: ['kept'],
      fields: [
        { field: GONE, ticked: true },
        { field: SEGMENT, options: [GONE, SME] },
        { field: LEGAL, options: [CORPORATE] },
      ],
    },
    grouping: `f:${GONE}`,
    sort: [
      { key: `f:${GONE}`, dir: 'asc' },
      { key: 'due', dir: 'asc' },
    ],
    hidden: [`f:${GONE}`, `f:${NOTE}`, 'estimate'],
  };

  test('a saved view naming a field since deleted opens without it, every other part as it was', () => {
    const known = knownFields(NAMING_GONE, FIELDS);
    expect(known.sort).toEqual([{ key: 'due', dir: 'asc' }]);
    expect(known.grouping).toBeNull();
    expect(known.hidden).toEqual([`f:${NOTE}`, 'estimate']);
    // A clause on the deleted field and one that no longer fits its field's kind go; an option the field lost is taken off.
    expect(known.filter).toEqual({
      statuses: ['kept'],
      fields: [{ field: SEGMENT, options: [SME] }],
    });
  });

  test('a view whose every field is the project’s is the same object; a grouping by a field it does not group by goes', () => {
    const fine: ViewState = {
      ...PLAIN_STATE,
      grouping: `f:${OWNER}`,
      sort: [{ key: `f:${NOTE}`, dir: 'asc' }],
    };
    expect(knownFields(fine, FIELDS)).toBe(fine);
    expect(knownFields({ ...PLAIN_STATE, grouping: `f:${BUDGET}` }, FIELDS).grouping).toBeNull();
    expect(knownFields({ ...PLAIN_STATE, grouping: 'status' }, FIELDS).grouping).toBe('status');
  });

  test('the Group menu’s note names every kind it leaves out and no other, by the New field menu’s own words', () => {
    for (const [locale, words] of [
      ['en', { ...fieldsEn, ...fieldViewsEn }],
      ['tr', { ...fieldsTr, ...fieldViewsTr }],
    ] as const) {
      const note = words['projects.fieldViews.groupNote'].toLocaleLowerCase(locale);
      // “Çoklu seçim” holds the word of a select, “seçim”, so a select is not asked after.
      for (const kind of FIELD_KINDS.filter((each) => each !== 'select')) {
        const word = words[`projects.fields.kind.${kind}`].toLocaleLowerCase(locale);
        expect({ locale, kind, named: note.includes(word) }).toEqual({
          locale,
          kind,
          named: !groupsByKind(kind),
        });
      }
    }
  });

  test('the last clause taken leaves the filter with no fields at all, as the address reads it', () => {
    const only: ViewState = { ...PLAIN_STATE, filter: { fields: [{ field: GONE, empty: true }] } };
    expect(knownFields(only, FIELDS).filter).toEqual({});
  });
});
