import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  BUILT_PROJECT_VIEW_KINDS,
  CreateSavedViewRequest,
  PERSONAL_VIEWS_PER_PERSON_MAX,
  PROJECT_VIEW_KINDS,
  ProjectViewsReceived,
  PutViewDefaultRequest,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SAVED_VIEW_DENSITIES,
  SAVED_VIEW_HIDDEN_LANES_MAX,
  SAVED_VIEW_GROUPS,
  SAVED_VIEW_NAME_MAX,
  SAVED_VIEW_SORTS,
  SHARED_VIEWS_PER_PROJECT_MAX,
  SavedViewDefinition,
  UpdateSavedViewRequest,
  fieldRangeReversed,
  isFieldRef,
  isStandardViewName,
  savedViewDefinitionBytes,
  savedViewDefinitionFault,
  type SavedViewDefinitionFault,
} from './projects-views';
import { savedViewName, savedViewNameKey } from './projects-names';

const ID = '01890a5d-ac96-774b-bcce-b302099a8057';

/** `count` column keys a view may keep, each a valid key of three letters: `caa`, `cab`, … */
const columnKeys = (count: number): string[] =>
  Array.from(
    { length: count },
    (_, at) =>
      `c${String.fromCodePoint(97 + Math.floor(at / 26))}${String.fromCodePoint(97 + (at % 26))}`,
  );

describe('the limits of saved views (D-377, spec §4)', () => {
  test('each has the value the spec gives it', () => {
    expect({
      SHARED_VIEWS_PER_PROJECT_MAX,
      PERSONAL_VIEWS_PER_PERSON_MAX,
      SAVED_VIEW_NAME_MAX,
      SAVED_VIEW_DEFINITION_MAX_BYTES,
    }).toEqual({
      SHARED_VIEWS_PER_PROJECT_MAX: 50,
      PERSONAL_VIEWS_PER_PERSON_MAX: 50,
      SAVED_VIEW_NAME_MAX: 60,
      SAVED_VIEW_DEFINITION_MAX_BYTES: 4096,
    });
  });

  test('the stored kinds are the five standard views in the bar’s order; only List, Board, Timeline and Calendar are built', () => {
    expect(PROJECT_VIEW_KINDS).toEqual(['list', 'board', 'timeline', 'calendar', 'workload']);
    expect(BUILT_PROJECT_VIEW_KINDS).toEqual(['list', 'board', 'timeline', 'calendar']);
  });
});

describe('a saved view’s name key', () => {
  test('folds the Turkish i’s and the case one way in every language, and trims and joins the spaces', () => {
    for (const same of ['İstanbul', 'istanbul', 'ISTANBUL', 'ıstanbul', '  İstanbul ', 'İSTANBUL'])
      expect({ same, key: savedViewNameKey(same) }).toEqual({ same, key: 'istanbul' });
    expect(savedViewNameKey('Bu   hafta')).toBe('bu hafta');
    expect(savedViewNameKey('Iğdır')).toBe('iğdir');
    // NFKC: a compatibility form is its plain letter.
    expect(savedViewNameKey('ﬁli')).toBe('fili');
  });

  test('drops the invisible format characters, so a zero-width space, a soft hyphen or a joiner never makes a name new', () => {
    for (const same of [
      'Ekip',
      'Ek\u200Bip',
      'E\u00ADkip',
      'Ekip\u200C',
      '\u2060Ek\u200Dip',
      '\uFEFFEKİP',
    ])
      expect({ same, key: savedViewNameKey(same) }).toEqual({ same, key: 'ekip' });
    expect(savedViewNameKey('Bu\u200B \u200Bhafta')).toBe('bu hafta');
    for (const name of ['List\u200B', 'Li\u00ADst', 'Tak\u200Dvim'])
      expect({ name, standard: isStandardViewName(name) }).toEqual({ name, standard: true });
  });

  test('a standard view’s name, in English or Turkish, is one; another name is not', () => {
    for (const name of [
      'List',
      'board',
      'TIMELINE',
      'Takvim',
      'iş yükü',
      'İŞ YÜKÜ',
      'zaman çizelgesi',
      'Pano',
    ])
      expect({ name, standard: isStandardViewName(name) }).toEqual({ name, standard: true });
    for (const name of ['Lists', 'Bu hafta', 'Gecikenler'])
      expect({ name, standard: isStandardViewName(name) }).toEqual({ name, standard: false });
  });
});

describe('a saved view’s name as kept', () => {
  test('loses the spaces and invisible format characters at its edges and keeps what is inside, Turkish letters and emoji joiners too', () => {
    expect(savedViewName('\u200B Çalışma\u00AD ')).toBe('Çalışma');
    expect(savedViewName('\uFEFFBu hafta\u2060')).toBe('Bu hafta');
    expect(savedViewName('Aile 👨‍👩‍👧 ğüşöç')).toBe('Aile 👨‍👩‍👧 ğüşöç');
    expect(savedViewName('İzmir')).toBe('İzmir');
    // A format character beyond the first plane is one character of two code units; an emoji at an edge is kept.
    expect(savedViewName('\u{E0001} Liste \u{E0001}')).toBe('Liste');
    expect(savedViewName('😀 Liste 😀​')).toBe('😀 Liste 😀');
    expect(savedViewName(' ​ ')).toBe('');
  });

  test('takes time in step with its length, however many spaces a name holds inside (CodeQL js/polynomial-redos)', () => {
    // A run of spaces that does not reach the end made the trailing-edge pattern retry from every one of them: quadratic.
    const inner = ` a${'​ '.repeat(100_000)}b `;
    const started = performance.now();
    expect(savedViewName(inner)).toBe(inner.trim());
    expect(savedViewName('​'.repeat(100_000))).toBe('');
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe('a saved view’s definition (version 1)', () => {
  test('takes its clauses and nothing else', () => {
    expect(Value.Check(SavedViewDefinition, { v: 1 })).toBe(true);
    expect(
      Value.Check(SavedViewDefinition, {
        v: 1,
        only: 'overdue',
        filter: {
          statuses: [ID],
          assignees: [ID, null],
          priorities: ['urgent'],
          types: [ID],
          due: { kind: 'between', from: '2026-12-01', to: '2026-12-31' },
          hideFinished: true,
          blocked: true,
          labels: [ID],
        },
        group: 'stage',
        sort: 'manual',
        fields: { hidden: ['priority', 'timeSpent'] },
        density: 'spacious',
      }),
    ).toBe(true);
    for (const density of SAVED_VIEW_DENSITIES)
      expect(Value.Check(SavedViewDefinition, { v: 1, density })).toBe(true);
    for (const wrong of [
      {},
      { v: 2 },
      { v: 1, extra: true },
      { v: 1, sort: 'remaining' },
      { v: 1, group: 'labels' },
      { v: 1, filter: { labels: [ID, ID] } },
      { v: 1, filter: { labels: [null] } },
      { v: 1, filter: { statuses: [ID, ID] } },
      { v: 1, filter: { due: { kind: 'before' } } },
      { v: 1, filter: { blocked: 'yes' } },
      { v: 1, density: 'default' },
      { v: 1, density: 'Compact' },
      { v: 1, fields: { hidden: ['Priority'] } },
      { v: 1, fields: { hidden: ['a'.repeat(33)] } },
    ])
      expect({ wrong, valid: Value.Check(SavedViewDefinition, wrong) }).toEqual({
        wrong,
        valid: false,
      });
  });

  test('keeps a Board’s hidden columns by key and its empty ones hidden, on any kind of view, still version 1 (D-464)', () => {
    const keys = Array.from({ length: SAVED_VIEW_HIDDEN_LANES_MAX }, (_, at) => `k${String(at)}`);
    for (const lanes of [
      { hidden: [ID, 'nobody'] },
      { empty: 'hidden' },
      { hidden: ['urgent', 'opt_7-x'], empty: 'hidden' },
      { hidden: keys },
      { hidden: ['a'.repeat(64)] },
    ])
      expect({ lanes, valid: Value.Check(SavedViewDefinition, { v: 1, lanes }) }).toEqual({
        lanes,
        valid: true,
      });
    for (const lanes of [
      {},
      { hidden: [] },
      { hidden: [ID, ID] },
      { hidden: [...keys, 'one-more'] },
      { hidden: ['a'.repeat(65)] },
      { hidden: [''] },
      { hidden: ['f:status'] },
      { hidden: ['İş'] },
      { hidden: [null] },
      { empty: 'shown' },
      { empty: true },
      { hidden: [ID], collapsed: [ID] },
    ])
      expect({ lanes, valid: Value.Check(SavedViewDefinition, { v: 1, lanes }) }).toEqual({
        lanes,
        valid: false,
      });
  });

  test('keeps the List table’s sorts, columns and widths beside what it held, still version 1 (D-431)', () => {
    const table: SavedViewDefinition = {
      v: 1,
      group: 'priority',
      sorts: [
        { key: 'priority', dir: 'desc' },
        { key: 'due', dir: 'asc' },
        { key: 'createdBy', dir: 'asc' },
      ],
      columns: { order: ['title', 'status', 'estimate'], widths: { title: 440, estimate: 32 } },
    };
    expect(Value.Check(SavedViewDefinition, table)).toBe(true);
    expect(
      Value.Check(SavedViewDefinition, { v: 1, group: 'due', columns: { widths: { a: 720 } } }),
    ).toBe(true);
    expect(SAVED_VIEW_GROUPS).toEqual(['status', 'assignee', 'stage', 'priority', 'due', 'label']);
    // A view groups by an item's first label, and filters by labels, from the labels' release on (D-439).
    expect(
      Value.Check(SavedViewDefinition, { v: 1, group: 'label', filter: { labels: [ID] } }),
    ).toBe(true);
    expect(SAVED_VIEW_SORTS).toEqual([
      'manual',
      'due',
      'priority',
      'start',
      'title',
      'created',
      'status',
      'assignee',
      'estimate',
      'edited',
      'createdBy',
    ]);
    for (const key of SAVED_VIEW_SORTS) {
      expect(Value.Check(SavedViewDefinition, { v: 1, sort: key })).toBe(true);
      expect(Value.Check(SavedViewDefinition, { v: 1, sorts: [{ key, dir: 'desc' }] })).toBe(true);
    }
    const sort = (key: string, dir = 'asc'): { key: string; dir: string } => ({ key, dir });
    const columns = columnKeys(33);
    for (const wrong of [
      // One sort or a chain, never both: an older tab reads `sort` and would show what the chain does not say.
      { v: 1, sort: 'due', sorts: [sort('due')] },
      { v: 1, sorts: [] },
      { v: 1, sorts: [sort('due'), sort('title'), sort('start'), sort('created')] },
      { v: 1, sorts: [sort('remaining')] },
      { v: 1, sorts: [sort('labels')] },
      { v: 1, sorts: [sort('due', 'up')] },
      { v: 1, sorts: [{ key: 'due' }] },
      { v: 1, sorts: [{ key: 'due', dir: 'asc', nulls: 'first' }] },
      { v: 1, sorts: [sort('due'), sort('due')] },
      { v: 1, columns: {} },
      { v: 1, columns: { order: [] } },
      { v: 1, columns: { hidden: ['title'] } },
      { v: 1, columns: { order: ['title', 'title'] } },
      { v: 1, columns: { order: ['Title'] } },
      { v: 1, columns: { order: ['due-day'] } },
      { v: 1, columns: { order: columns } },
      { v: 1, columns: { widths: {} } },
      { v: 1, columns: { widths: { title: 28 } } },
      { v: 1, columns: { widths: { title: 724 } } },
      { v: 1, columns: { widths: { title: 440.5 } } },
      { v: 1, columns: { widths: { title: '440' } } },
      { v: 1, columns: { widths: { Title: 440 } } },
      { v: 1, columns: { widths: { 'due-day': 440 } } },
    ])
      expect({ wrong, valid: Value.Check(SavedViewDefinition, wrong) }).toEqual({
        wrong,
        valid: false,
      });
  });

  test('what the shape cannot say, the fault says: a key twice in a chain, a width off the 4 px step, more than 32 widths (D-431)', () => {
    // Each passes the shape: the generator's vocabulary has no `multipleOf` or `maxProperties`, and `uniqueItems` compares
    // whole objects, so `due asc` beside `due desc` is two different items.
    const widths = (count: number): Record<string, number> =>
      Object.fromEntries(columnKeys(count).map((key) => [key, 120]));
    const faults: [SavedViewDefinition, SavedViewDefinitionFault | null][] = [
      [{ v: 1 }, null],
      [{ v: 1, sort: 'due' }, null],
      [
        {
          v: 1,
          sorts: [
            { key: 'priority', dir: 'desc' },
            { key: 'due', dir: 'asc' },
          ],
        },
        null,
      ],
      [
        {
          v: 1,
          sorts: [
            { key: 'due', dir: 'asc' },
            { key: 'due', dir: 'desc' },
          ],
        },
        'sort-repeated',
      ],
      [{ v: 1, columns: { widths: { title: 32, due: 720, item: 444 } } }, null],
      [{ v: 1, columns: { widths: { title: 101 } } }, 'width-off-step'],
      [{ v: 1, columns: { widths: { title: 440, due: 442 } } }, 'width-off-step'],
      [{ v: 1, columns: { widths: widths(32) } }, null],
      [{ v: 1, columns: { widths: widths(33) } }, 'too-many-widths'],
      [{ v: 1, columns: { order: ['title'] } }, null],
    ];
    for (const [definition, fault] of faults) {
      expect(Value.Check(SavedViewDefinition, definition)).toBe(true);
      expect({ definition, fault: savedViewDefinitionFault(definition) }).toEqual({
        definition,
        fault,
      });
    }
  });

  test('names a project’s own field as f: and its id in a column, a hidden field, a sort and a grouping, and filters by fields, still version 1 (D-457)', () => {
    const field = `f:${ID}` as const;
    expect(isFieldRef(field)).toBe(true);
    for (const named of [`F:${ID}`, `f:${ID.toUpperCase()}`, 'f:', `f:${ID}x`, `x${field}`, 'due'])
      expect({ named, ref: isFieldRef(named) }).toEqual({ named, ref: false });
    const kept: SavedViewDefinition = {
      v: 1,
      sorts: [
        { key: field, dir: 'desc' },
        { key: 'due', dir: 'asc' },
      ],
      group: field,
      fields: { hidden: [field, 'estimate'] },
      columns: { order: ['title', field], widths: { [field]: 200 } },
      filter: {
        hideFinished: true,
        fields: [
          { field: ID, options: [ID] },
          { field: '01890a5d-ac96-774b-bcce-b302099a8058', people: [ID] },
          { field: '01890a5d-ac96-774b-bcce-b302099a8059', ticked: false },
          { field: '01890a5d-ac96-774b-bcce-b302099a805a', empty: true },
        ],
      },
    };
    expect(Value.Check(SavedViewDefinition, kept)).toBe(true);
    expect(savedViewDefinitionFault(kept)).toBeNull();
    expect(Value.Check(SavedViewDefinition, { v: 1, sort: field })).toBe(true);
    // Anything else that looks like a field, or a clause that says two things or nothing, is not a definition.
    for (const definition of [
      { v: 1, sort: `f:${ID.toUpperCase()}` },
      { v: 1, group: 'f:status' },
      { v: 1, fields: { hidden: ['f:not-an-id'] } },
      { v: 1, columns: { order: [`g:${ID}`] } },
      { v: 1, filter: { fields: [] } },
      { v: 1, filter: { fields: [{ field: ID }] } },
      { v: 1, filter: { fields: [{ field: ID, options: [] }] } },
      { v: 1, filter: { fields: [{ field: ID, ticked: true, empty: false }] } },
      { v: 1, filter: { fields: [{ field: ID, people: [] }] } },
      { v: 1, filter: { fields: [{ field: ID, options: [null, null] }] } },
      { v: 1, filter: { fields: [{ field: ID, atLeast: '1' }] } },
      { v: 1, filter: { fields: [{ field: ID, atMost: 100_000_000_000 }] } },
      { v: 1, filter: { fields: [{ field: ID, atLeast: 1, ticked: true }] } },
      { v: 1, filter: { fields: [{ field: ID, dates: [] }] } },
      { v: 1, filter: { fields: [{ field: ID, dates: ['tomorrow'] }] } },
      { v: 1, filter: { fields: [{ field: ID, dates: ['past', 'past'] }] } },
    ])
      expect({ definition, valid: Value.Check(SavedViewDefinition, definition) }).toEqual({
        definition,
        valid: false,
      });
    // One clause a field: the shape passes two (they are different objects), the fault refuses them.
    const twice: SavedViewDefinition = {
      v: 1,
      filter: {
        fields: [
          { field: ID, ticked: true },
          { field: ID, empty: false },
        ],
      },
    };
    expect(Value.Check(SavedViewDefinition, twice)).toBe(true);
    expect(savedViewDefinitionFault(twice)).toBe('field-clause-repeated');
  });

  test('a field clause says none beside the options and the people, a number between bounds, and a day by quick range (F6)', () => {
    const other = '01890a5d-ac96-774b-bcce-b302099a8058';
    const widened: SavedViewDefinition = {
      v: 1,
      filter: {
        fields: [
          { field: ID, options: [other, null] },
          { field: '01890a5d-ac96-774b-bcce-b302099a8059', people: [null] },
          { field: '01890a5d-ac96-774b-bcce-b302099a805a', atLeast: -2.5 },
          { field: '01890a5d-ac96-774b-bcce-b302099a805b', atMost: 99_999_999_999.9999 },
          { field: '01890a5d-ac96-774b-bcce-b302099a805c', atLeast: 10, atMost: 10 },
          { field: '01890a5d-ac96-774b-bcce-b302099a805d', dates: ['past', 'this_week', null] },
        ],
      },
    };
    expect(Value.Check(SavedViewDefinition, widened)).toBe(true);
    expect(savedViewDefinitionFault(widened)).toBeNull();
    // A view a build before F6 saved reads as it did: the narrower clauses are members of the wider ones.
    const older: SavedViewDefinition = {
      v: 1,
      filter: { fields: [{ field: ID, options: [other] }] },
    };
    expect(Value.Check(SavedViewDefinition, older)).toBe(true);
    // No number is at least 10 and at most 9: the shape passes it, the fault refuses it.
    const reversed: SavedViewDefinition = {
      v: 1,
      filter: { fields: [{ field: ID, atLeast: 10, atMost: 9 }] },
    };
    expect(Value.Check(SavedViewDefinition, reversed)).toBe(true);
    expect(savedViewDefinitionFault(reversed)).toBe('field-range-reversed');
    expect(fieldRangeReversed({ field: ID, atLeast: 10 })).toBe(false);
    expect(fieldRangeReversed({ field: ID, ticked: true })).toBe(false);
  });

  test('its size is the octets of its compact JSON, Turkish letters counted as two', () => {
    expect(savedViewDefinitionBytes({ v: 1 })).toBe('{"v":1}'.length);
    expect(savedViewDefinitionBytes({ v: 1, fields: { hidden: ['ş'] } })).toBe(
      '{"v":1,"fields":{"hidden":["ş"]}}'.length + 1,
    );
  });
});

describe('the requests of saved views', () => {
  test('a make names its id, name, built kind, visibility and definition', () => {
    const make = {
      id: ID,
      name: 'Bu hafta',
      kind: 'board',
      visibility: 'shared',
      definition: { v: 1 },
    };
    expect(Value.Check(CreateSavedViewRequest, make)).toBe(true);
    expect(Value.Check(CreateSavedViewRequest, { ...make, kind: 'timeline' })).toBe(true);
    expect(Value.Check(CreateSavedViewRequest, { ...make, kind: 'workload' })).toBe(false);
    expect(Value.Check(CreateSavedViewRequest, { ...make, name: '' })).toBe(false);
    expect(Value.Check(CreateSavedViewRequest, { ...make, name: 'a‮b' })).toBe(false);
  });

  test('a change gives at least one field; a default is a kind, a view or neither, never both', () => {
    expect(Value.Check(UpdateSavedViewRequest, {})).toBe(false);
    expect(Value.Check(UpdateSavedViewRequest, { name: 'Yeni' })).toBe(true);
    expect(Value.Check(PutViewDefaultRequest, { scope: 'me' })).toBe(true);
    expect(Value.Check(PutViewDefaultRequest, { scope: 'project', kind: 'board' })).toBe(true);
    expect(Value.Check(PutViewDefaultRequest, { scope: 'me', viewId: ID })).toBe(true);
    expect(Value.Check(PutViewDefaultRequest, { scope: 'me', kind: 'board', viewId: ID })).toBe(
      false,
    );
    expect(Value.Check(PutViewDefaultRequest, { scope: 'all', kind: 'board' })).toBe(false);
  });
});

describe('the views as a client receives them', () => {
  const view = {
    id: ID,
    projectId: ID,
    name: 'Bu hafta',
    kind: 'board',
    visibility: 'personal',
    definition: { v: 1, sort: 'due' },
    createdBy: ID,
    position: 0,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
  };

  test('a view a later build saved (a kind or a definition version this one does not know) never refuses the answer', () => {
    const answer = {
      views: [view, { ...view, kind: 'timeline', definition: { v: 2, zoom: 'week' } }],
      defaults: { project: { kind: 'calendar' }, mine: { viewId: ID } },
    };
    expect(Value.Check(ProjectViewsReceived, answer)).toBe(true);
  });

  test('the envelope is still held to the contract', () => {
    const defaults = { project: null, mine: null };
    expect(Value.Check(ProjectViewsReceived, { views: [{ ...view, id: 'x' }], defaults })).toBe(
      false,
    );
    expect(Value.Check(ProjectViewsReceived, { views: [] })).toBe(false);
  });
});
