/** The item templates' sentences (D-516), in both languages: what one brings, what it left out, what it holds, and its name. */
import { describe, expect, test } from 'bun:test';
import type { ProjectField, ProjectLabel } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { IDS } from '../../../testing/fixtures';
import { DONE, id, item, recordOf } from '../testing/project-world';
import { template } from '../testing/item-templates-server';
import { madeWords } from './made-words';
import { factsOf, factsOfTemplate, heldWords } from './template-facts';
import { nameFromTitle, nameReason } from './template-name';
import { bringsWords, leftWords, underWords } from './template-words';

const inEnglish = createTranslate('en', en);
const inTurkish = createTranslate('tr', tr);
const LABEL = id(501);
const FIELD = id(502);
const labels: ProjectLabel[] = [
  { id: LABEL, name: 'Acil', color: 'blue', position: 0 } as unknown as ProjectLabel,
  { id: id(503), name: 'Dış', color: 'blue', position: 1 } as unknown as ProjectLabel,
];
const fields: ProjectField[] = [
  { id: FIELD, name: 'Ortam', type: 'text', position: 0 } as unknown as ProjectField,
];
const RICH = template(1, 'Sürüm', [
  {
    labelIds: [LABEL],
    fieldValues: { [FIELD]: 'canlı' },
    estimateMinutes: 90,
    startOffsetDays: 1,
  },
  { title: 'Not', assigneeId: IDS.me },
  { title: 'Duyuru' },
]);

describe('what a template brings besides the fields in sight', () => {
  test('is one sentence, in the language’s own way of joining', () => {
    // The template starts its item one day after the day it is used.
    expect(bringsWords(inEnglish, 'en', RICH, '2027-01-02')).toBe(
      'Also from the template: 2 sub-items, 1 label, 1 field, an estimate of 1h 30m, and a start on Jan 3',
    );
    expect(bringsWords(inTurkish, 'tr', RICH, '2027-01-02')).toBe(
      'Şablondan ayrıca gelir: 2 alt iş, 1 etiket, 1 alan, 1 sa 30 dk tahmin ve başlangıç tarihi 3 Oca',
    );
  });

  test('is not said where it brings nothing more, and one item is no number', () => {
    expect(bringsWords(inEnglish, 'en', template(2, 'Hata'), '2027-01-02')).toBeNull();
    expect(underWords(inEnglish, 0)).toBeUndefined();
    expect(underWords(inEnglish, 1)).toBe('1 sub-item');
  });
});

describe('what was made', () => {
  const made = {
    id: id(41),
    item: recordOf(item(41, { title: 'Sürüm' })),
    under: 0,
    left: [],
    earlier: null,
  };

  const HERE = { at: 'here', key: 'IZM' } as const;

  test('is the item, with how many under it', () => {
    expect(madeWords(inEnglish, 'en', made, HERE)).toEqual({ message: 'IZM-41 added' });
    expect(madeWords(inEnglish, 'en', { ...made, under: 6 }, HERE)).toEqual({
      message: 'IZM-41 and 6 sub-items added',
    });
  });

  test('says what the project no longer has under it, and long enough to be read', () => {
    const left = [
      { kind: 'label', count: 2 },
      { kind: 'person', count: 1 },
    ] as const;
    const words = madeWords(inEnglish, 'en', { ...made, left }, HERE);
    expect(words).toMatchObject({
      title: 'IZM-41 added',
      message: 'Left out, as the project no longer has them: 2 labels and 1 person.',
    });
    expect(words.durationMs).toBeGreaterThan(8000);
    expect(leftWords(inEnglish, 'en', [])).toBeNull();
  });

  test('in no project is said by its title', () => {
    expect(madeWords(inEnglish, 'en', made, { at: 'none' }).message).toBe(
      '“Sürüm” added to No project',
    );
  });

  test('and moved by somebody since is said with the project it is in, by its title alone where that has no name here', () => {
    const [beta, unnamed] = [
      { at: 'elsewhere', name: 'Beta' },
      { at: 'elsewhere', name: undefined },
    ] as const;
    expect(madeWords(inEnglish, 'en', made, beta)).toMatchObject({
      title: '“Sürüm” added',
      message: 'It is in Beta now.',
    });
    expect(madeWords(inTurkish, 'tr', made, beta)).toMatchObject({
      title: '“Sürüm” eklendi',
      message: 'Şimdi Beta projesinde.',
    });
    expect(madeWords(inEnglish, 'en', made, unnamed).message).toBe('“Sürüm” added');
  });

  test('by an earlier press says so under its title: that it is as first asked, where it is, and what is kept of the last', () => {
    const says = (
      earlier: 'words' | 'choices',
      place: Parameters<typeof madeWords>[3],
    ): ReturnType<typeof madeWords> => madeWords(inEnglish, 'en', { ...made, earlier }, place);
    expect(says('choices', HERE)).toMatchObject({
      title: 'IZM-41 had been made already',
      message: 'It is as you first asked.',
    });
    expect(says('choices', { at: 'elsewhere', name: 'Beta' })).toMatchObject({
      title: '“Sürüm” had been made already',
      message: 'It is as you first asked, in Beta.',
    });
    expect(says('words', { at: 'elsewhere', name: 'Beta' }).message).toBe(
      'It is as you first asked, in Beta. What you changed since is kept in New item.',
    );
    expect(says('words', { at: 'elsewhere', name: undefined }).message).toBe(
      says('words', { at: 'none' }).message,
    );
  });
});

describe('what an item gives a template, and what a template holds, in the same words', () => {
  const items = [
    item(1, { labelRefs: [0], estimateMinutes: 90 }),
    item(2, { parentId: id(1), depth: 2, state: 'done', statusId: DONE, values: { 0: 'x' } }),
    item(3, { parentId: id(2), depth: 3, assigneeId: IDS.me, dueOn: '2026-12-30' }),
    item(4, { labelRefs: [1] }),
  ];
  const has = { items, labels, fields };

  test('an item’s own and all under it, and nothing of its neighbours', () => {
    const [top] = items;
    if (top === undefined) throw new Error('no item');
    const facts = factsOf(top, has, true);
    expect(facts).toMatchObject({ under: 2, finishedUnder: 1, assigned: true, dated: true });
    const words = heldWords(inEnglish, 'en', facts);
    expect(words[0]).toBe('Title, description, type, and status');
    // A finished one starts open: its status is not kept, so not named.
    expect(heldWords(inEnglish, 'en', { ...facts, open: false })[0]).toBe(
      'Title, description, and type',
    );
    expect(heldWords(inTurkish, 'tr', { ...facts, prioritised: true })[0]).toBe(
      'Başlık, açıklama, tür, durum ve öncelik',
    );
    expect(words.join('|')).toContain('2 sub-items');
    expect(words.join('|')).toContain('Acil');
    expect(words.join('|')).toContain('Ortam');
    expect(words.join('|')).not.toContain('Dış');
  });

  test('a template’s, which names a label the project deleted no more', () => {
    const facts = factsOfTemplate(RICH.definition, { ...has, labels: [] });
    expect(facts).toEqual({
      described: false,
      open: false,
      prioritised: false,
      under: 2,
      finishedUnder: 0,
      labels: [],
      fields: ['Ortam'],
      assigned: true,
      dated: true,
      estimateMinutes: 90,
    });
    expect(factsOfTemplate(template(2, 'Hata').definition, has)).toMatchObject({
      assigned: false,
      dated: false,
      estimateMinutes: null,
    });
  });
});

describe('a template’s name', () => {
  test('begins as the item’s title, cut by characters and not in the middle of one', () => {
    expect(nameFromTitle('  Sürüm hazırlığı ')).toBe('Sürüm hazırlığı');
    expect(Array.from(nameFromTitle('🚢'.repeat(80)))).toHaveLength(60);
  });

  test('is refused empty, too long, and taken however it is written', () => {
    expect(nameReason(inEnglish, '   ', [])).toBe('Give the template a name.');
    expect(nameReason(inEnglish, 'a'.repeat(61), [])).toContain('60');
    expect(nameReason(inEnglish, 'a'.repeat(60), [])).toBeNull();
    expect(nameReason(inEnglish, ' SÜRÜM ', [{ name: 'Sürüm' }])).toContain('already');
    expect(nameReason(inEnglish, 'Sürüm 2', [{ name: 'Sürüm' }])).toBeNull();
  });
});
