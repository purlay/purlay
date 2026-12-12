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
  SAVED_VIEW_NAME_MAX,
  SHARED_VIEWS_PER_PROJECT_MAX,
  SavedViewDefinition,
  UpdateSavedViewRequest,
  isStandardViewName,
  savedViewDefinitionBytes,
  savedViewName,
  savedViewNameKey,
} from './projects-views';

const ID = '01890a5d-ac96-774b-bcce-b302099a8057';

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
      { v: 1, group: 'priority' },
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
