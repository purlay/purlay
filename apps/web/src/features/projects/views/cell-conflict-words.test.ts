/**
 * What a List cell's conflict says of each field (spec §12): whose value stands, and that the person's was not saved — a value
 * named as the cell reads it, a field left empty said as cleared, and a writer nobody knows said as someone else.
 */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { IDS } from '../../../testing/fixtures';
import { ITEMS, MEMBERS, PROJECT, TODO, id, must } from '../testing/project-world';
import { conflictWords } from './cell-conflict';

const EN = createTranslate('en', en);
const TR = createTranslate('tr', tr);
const WORK = {
  project: PROJECT,
  members: MEMBERS,
  labels: [
    { id: id(901), name: 'İstanbul', tone: 'blue' },
    { id: id(902), name: 'Acil', tone: 'red' },
  ],
} as const;
const AYSE = { displayName: 'Ayşe Yılmaz' };
const EMPTY: SnapshotItem = {
  ...must(ITEMS.find((each) => each.id === id(6))),
  title: 'Raf montajı',
  statusId: TODO,
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  priority: 'none',
  estimateMinutes: null,
};
const FULL: SnapshotItem = {
  ...EMPTY,
  title: 'Raf söküm',
  assigneeId: IDS.me,
  startsOn: '2026-12-18',
  dueOn: '2027-01-08',
  priority: 'urgent',
  estimateMinutes: 90,
  labelRefs: [1, 0],
};

describe('a conflict’s words', () => {
  test('name their value and the person’s, as each cell reads it', () => {
    expect(conflictWords(EN, 'en', WORK, 'title', AYSE, FULL, EMPTY)).toEqual({
      theirs: 'Ayşe Yılmaz changed the title to “Raf söküm” while you were editing',
      mine: 'Your change to “Raf montajı” wasn’t saved.',
    });
    expect(conflictWords(EN, 'en', WORK, 'status', AYSE, FULL, FULL).theirs).toBe(
      'Ayşe Yılmaz changed the status to To do while you were editing',
    );
    expect(conflictWords(EN, 'en', WORK, 'assignee', AYSE, FULL, EMPTY).theirs).toBe(
      'Ayşe Yılmaz changed the assignee to Dogancan while you were editing',
    );
    expect(conflictWords(EN, 'en', WORK, 'start', AYSE, FULL, EMPTY).theirs).toContain(
      'changed the start date to Dec 18',
    );
    expect(conflictWords(EN, 'en', WORK, 'due', AYSE, FULL, EMPTY).theirs).toContain(
      'changed the due date to Jan 8',
    );
    expect(conflictWords(EN, 'en', WORK, 'priority', AYSE, FULL, EMPTY).theirs).toBe(
      'Ayşe Yılmaz changed the priority to Urgent while you were editing',
    );
    expect(conflictWords(EN, 'en', WORK, 'estimate', AYSE, FULL, EMPTY).theirs).toContain(
      'changed the estimate to 1h 30m',
    );
  });

  test('say a field left empty as cleared, on either side', () => {
    const due = conflictWords(EN, 'en', WORK, 'due', AYSE, EMPTY, FULL);
    expect(due.theirs).toBe('Ayşe Yılmaz cleared the due date while you were editing');
    expect(due.mine).toContain('Your change to Jan 8');
    expect(conflictWords(EN, 'en', WORK, 'priority', AYSE, FULL, EMPTY).mine).toBe(
      'Your change to clear the priority wasn’t saved.',
    );
    expect(conflictWords(TR, 'tr', WORK, 'priority', AYSE, FULL, EMPTY).mine).toBe(
      'Önceliği kaldırmanız kaydedilmedi.',
    );
    // Each field with its own accusative ending, at the head of the sentence.
    expect(conflictWords(TR, 'tr', WORK, 'assignee', AYSE, FULL, EMPTY).mine).toBe(
      'Atanan kişiyi kaldırmanız kaydedilmedi.',
    );
    expect(conflictWords(TR, 'tr', WORK, 'start', AYSE, FULL, EMPTY).mine).toBe(
      'Başlangıç tarihini kaldırmanız kaydedilmedi.',
    );
    expect(conflictWords(TR, 'tr', WORK, 'start', AYSE, EMPTY, FULL).theirs).toBe(
      'Ayşe Yılmaz siz düzenlerken başlangıç tarihini kaldırdı',
    );
  });

  test('name an item’s labels in its order, and none as cleared, with Turkish endings', () => {
    expect(conflictWords(EN, 'en', WORK, 'labels', AYSE, FULL, EMPTY)).toEqual({
      theirs: 'Ayşe Yılmaz changed the labels to Acil, İstanbul while you were editing',
      mine: 'Your change to clear the labels wasn’t saved.',
    });
    expect(conflictWords(TR, 'tr', WORK, 'labels', AYSE, FULL, EMPTY).mine).toBe(
      'Etiketleri kaldırmanız kaydedilmedi.',
    );
    expect(conflictWords(TR, 'tr', WORK, 'labels', AYSE, EMPTY, FULL).theirs).toBe(
      'Ayşe Yılmaz siz düzenlerken etiketleri kaldırdı',
    );
  });

  test('name a writer nobody knows as someone else, and an assignee who left as a former member', () => {
    const gone = { ...FULL, assigneeId: id(999) };
    expect(conflictWords(EN, 'en', WORK, 'assignee', null, gone, EMPTY).theirs).toBe(
      'Someone else changed the assignee to A former member while you were editing',
    );
  });
});
