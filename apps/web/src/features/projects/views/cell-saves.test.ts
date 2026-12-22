/**
 * A List cell's save of one field (D-448, spec §7): nothing where the cell holds the value already; otherwise what the row shows
 * and sends, what its Undo puts back, and what its toasts say once taken and when it never reached the server.
 */
import { describe, expect, test } from 'bun:test';
import type { FieldRef, ProjectField, ProjectLabel, SnapshotItem } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { ITEMS, id, must } from '../testing/project-world';
import type { CellSave } from './cell-edit';
import { fieldSave, valueSave } from './cell-saves';

const EN = createTranslate('en', en);
const TR = createTranslate('tr', tr);
const KEY = 'OM-12';
const LABELS: readonly ProjectLabel[] = [
  { id: id(901), name: 'İstanbul', tone: 'blue' },
  { id: id(902), name: 'Acil', tone: 'red' },
  { id: id(903), name: 'Tedarik', tone: 'green' },
];

const ITEM: SnapshotItem = {
  ...must(ITEMS[0]),
  title: 'Raf montajı',
  estimateMinutes: 90,
  startsOn: '2026-12-18',
  dueOn: '2027-01-08',
  priority: 'low',
  labelRefs: [1, 0],
};

const saveOf = (
  save: Exclude<CellSave, { readonly column: 'assignee' | FieldRef }>,
  translate = EN,
): ReturnType<typeof fieldSave> =>
  fieldSave(translate, translate === EN ? 'en' : 'tr', ITEM, save, LABELS);

describe('a cell’s save of one field', () => {
  test('is nothing where the field holds that value already', () => {
    expect(saveOf({ column: 'title', title: 'Raf montajı' })).toBeNull();
    expect(saveOf({ column: 'estimate', minutes: 90 })).toBeNull();
    expect(saveOf({ column: 'start', day: '2026-12-18' })).toBeNull();
    expect(saveOf({ column: 'due', day: '2027-01-08' })).toBeNull();
    expect(saveOf({ column: 'priority', priority: 'low' })).toBeNull();
    expect(saveOf({ column: 'labels', labelIds: [id(902), id(901)] })).toBeNull();
  });

  test('a title: shown and sent, the old one put back by Undo, said with its words', () => {
    const save = must(saveOf({ column: 'title', title: 'Raf söküm' }));
    expect(save.shown).toEqual({ title: 'Raf söküm' });
    expect(save.sent).toEqual({ title: 'Raf söküm' });
    expect(save.back).toEqual({ title: 'Raf montajı' });
    expect(save.sentBack).toEqual({ title: 'Raf montajı' });
    expect(save.said(KEY)).toBe('Title of OM-12 set to “Raf söküm”');
    expect(save.unsent(KEY)).toBe('Couldn’t save the title of OM-12. Check your connection.');
  });

  test('an estimate set or cleared', () => {
    const set = must(saveOf({ column: 'estimate', minutes: 120 }));
    expect(set.shown).toEqual({ estimateMinutes: 120 });
    expect(set.back).toEqual({ estimateMinutes: 90 });
    expect(set.said(KEY)).toStartWith('Estimate of OM-12 set to ');
    const cleared = must(saveOf({ column: 'estimate', minutes: null }));
    expect(cleared.said(KEY)).toBe('Estimate of OM-12 cleared');
    expect(cleared.unsent(KEY)).toBe('Couldn’t save the estimate of OM-12. Check your connection.');
  });

  test('a start set or cleared, its day in the person’s words', () => {
    const set = must(saveOf({ column: 'start', day: '2026-12-21' }));
    expect(set.shown).toEqual({ startsOn: '2026-12-21' });
    expect(set.back).toEqual({ startsOn: '2026-12-18' });
    expect(set.said(KEY)).toBe('Start of OM-12 set to Dec 21');
    const cleared = must(saveOf({ column: 'start', day: null }));
    expect(cleared.said(KEY)).toBe('Start of OM-12 cleared');
    expect(cleared.unsent(KEY)).toBe('Couldn’t save the start of OM-12. Check your connection.');
  });

  test('a due date set or cleared, in Turkish too', () => {
    const set = must(saveOf({ column: 'due', day: '2027-01-15' }));
    expect(set.shown).toEqual({ dueOn: '2027-01-15' });
    expect(set.back).toEqual({ dueOn: '2027-01-08' });
    expect(set.said(KEY)).toBe('Due date of OM-12 set to Jan 15');
    const cleared = must(saveOf({ column: 'due', day: null }));
    expect(cleared.said(KEY)).toBe('Due date of OM-12 cleared');
    expect(cleared.unsent(KEY)).toBe('Couldn’t save the due date of OM-12. Check your connection.');
    const turkish = must(saveOf({ column: 'due', day: '2027-01-15' }, TR));
    expect(turkish.said(KEY)).toStartWith('OM-12 son tarihi ');
    expect(turkish.said(KEY)).toContain('15');
  });

  test('a priority, named', () => {
    const save = must(saveOf({ column: 'priority', priority: 'urgent' }));
    expect(save.shown).toEqual({ priority: 'urgent' });
    expect(save.back).toEqual({ priority: 'low' });
    expect(save.said(KEY)).toBe('Priority of OM-12 set to Urgent');
    expect(save.unsent(KEY)).toBe('Couldn’t save the priority of OM-12. Check your connection.');
  });

  test('labels: shown by their places, sent by their ids, in the order chosen', () => {
    const save = must(saveOf({ column: 'labels', labelIds: [id(902), id(901), id(903)] }));
    expect(save.shown).toEqual({ labelRefs: [1, 0, 2] });
    expect(save.sent).toEqual({ labelIds: [id(902), id(901), id(903)] });
    expect(save.back).toEqual({ labelRefs: [1, 0] });
    expect(save.sentBack).toEqual({ labelIds: [id(902), id(901)] });
    expect(save.said(KEY)).toBe('Labels of OM-12 set to Acil, İstanbul, Tedarik');
    expect(save.unsent(KEY)).toBe('Couldn’t save the labels of OM-12. Check your connection.');
    expect(must(saveOf({ column: 'labels', labelIds: [id(903)] }, TR)).said(KEY)).toBe(
      'OM-12 etiketleri Tedarik olarak değişti',
    );
  });

  test('labels: the same ones in another order are a change, none clears them', () => {
    const turned = must(saveOf({ column: 'labels', labelIds: [id(901), id(902)] }));
    expect(turned.shown).toEqual({ labelRefs: [0, 1] });
    const cleared = must(saveOf({ column: 'labels', labelIds: [] }));
    expect(cleared.shown).toEqual({ labelRefs: [] });
    expect(cleared.sent).toEqual({ labelIds: [] });
    expect(cleared.said(KEY)).toBe('Labels of OM-12 cleared');
    expect(must(saveOf({ column: 'labels', labelIds: [] }, TR)).said(KEY)).toBe(
      'OM-12 etiketleri kaldırıldı',
    );
  });

  test('labels: a label the project no longer holds is left out', () => {
    const save = must(saveOf({ column: 'labels', labelIds: [id(903), id(999)] }));
    expect(save.shown).toEqual({ labelRefs: [2] });
    expect(save.sent).toEqual({ labelIds: [id(903)] });
  });
});

describe('a cell’s save of a project’s field (D-457)', () => {
  const STAGE: ProjectField = {
    id: id(950),
    name: 'Aşama',
    kind: 'select',
    options: [
      { id: id(951), name: 'Teklif', tone: 'blue' },
      { id: id(952), name: 'Sözleşme', tone: 'green' },
    ],
  };
  const DONE_CHECK: ProjectField = { id: id(960), name: 'Onaylandı', kind: 'checkbox' };
  const AMOUNT: ProjectField = {
    id: id(970),
    name: 'Bedel',
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 0 },
  };
  const FIELDS = [STAGE, DONE_CHECK, AMOUNT];
  const column = (field: ProjectField): FieldRef => `f:${field.id}`;
  const held: SnapshotItem = { ...ITEM, values: { '0': 0, '1': true } };
  const saveOf = (
    field: ProjectField,
    value: Parameters<typeof valueSave>[3]['value'],
    translate = TR,
  ): ReturnType<typeof valueSave> =>
    valueSave(
      translate,
      translate === EN ? 'en' : 'tr',
      held,
      { column: column(field), value },
      FIELDS,
      [],
    );

  test('is nothing where the field holds that value already, or the field is gone', () => {
    expect(saveOf(STAGE, id(951))).toBeNull();
    expect(saveOf(DONE_CHECK, true)).toBeNull();
    expect(saveOf(AMOUNT, null)).toBeNull();
    expect(
      valueSave(TR, 'tr', held, { column: `f:${id(999)}`, value: 'x' }, FIELDS, []),
    ).toBeNull();
  });

  test('shows the field alone by its place, sends it by its id, and its Undo puts the value back', () => {
    const save = must(saveOf(STAGE, id(952)));
    expect(save.shown).toEqual({ values: { '0': 1 } });
    expect(save.sent).toEqual({ fieldValues: { [STAGE.id]: id(952) } });
    expect(save.back).toEqual({ values: { '0': 0 } });
    expect(save.sentBack).toEqual({ fieldValues: { [STAGE.id]: id(951) } });
    expect(save.said('OM-12')).toBe('OM-12 Aşama alanı Sözleşme olarak değişti');
    expect(save.unsent('OM-12')).toBe('OM-12 Aşama alanı kaydedilemedi. Bağlantınızı denetleyin.');
  });

  test('a tick taken off clears the field, and its Undo ticks it again', () => {
    const save = must(saveOf(DONE_CHECK, false));
    expect(save.shown).toEqual({ values: { '1': null } });
    expect(save.sent).toEqual({ fieldValues: { [DONE_CHECK.id]: null } });
    expect(save.sentBack).toEqual({ fieldValues: { [DONE_CHECK.id]: true } });
    expect(save.said('OM-12')).toBe('OM-12 Onaylandı alanı boşaltıldı');
  });

  test('a number set on an empty field says it as the field shows it, and its Undo clears it', () => {
    const save = must(saveOf(AMOUNT, 412_500, EN));
    expect(save.shown).toEqual({ values: { '2': 412_500 } });
    expect(save.back).toEqual({ values: { '2': null } });
    expect(save.sentBack).toEqual({ fieldValues: { [AMOUNT.id]: null } });
    expect(save.said('OM-12')).toBe('Bedel of OM-12 set to TRY\u00a0412,500');
  });

  test('an option taken away since the editor opened is not sent', () => {
    expect(saveOf(STAGE, id(959))).toBeNull();
  });
});
