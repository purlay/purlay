/**
 * What a List cell's conflict says of each field (spec §12, #2025): whose value stands, and that the person's was not saved — a
 * value named as the cell reads it, a field left empty said as cleared, a writer nobody knows said as someone else; each
 * sentence ends in its full stop, and the name and the values are phrases of their own, which the note line marks.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectField, SnapshotItem } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { IDS } from '../../../testing/fixtures';
import { ITEMS, MEMBERS, PROJECT, TODO, id, must } from '../testing/project-world';
import { conflictWords } from './cell-conflict';
import { plainOf, type ConflictWords } from './project-views';

const EN = createTranslate('en', en);
const TR = createTranslate('tr', tr);
const FIELDS: readonly ProjectField[] = [
  {
    id: id(950),
    name: 'Segment',
    kind: 'select',
    options: [
      { id: id(951), name: 'Kurumsal', tone: 'blue' },
      { id: id(952), name: 'KOBİ', tone: 'green' },
    ],
  },
  {
    id: id(960),
    name: 'Bedel',
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 0 },
  },
];
const WORK = {
  project: PROJECT,
  members: MEMBERS,
  labels: [
    { id: id(901), name: 'İstanbul', tone: 'blue' },
    { id: id(902), name: 'Acil', tone: 'red' },
  ],
  fields: FIELDS,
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

/** The two sentences as a screen reader and a toast read them. */
const read = (words: ConflictWords): { theirs: string; mine: string } => ({
  theirs: plainOf(words.theirs),
  mine: plainOf(words.mine),
});

describe('a conflict’s words', () => {
  test('name their value and the person’s, as each cell reads it, each sentence ending in its stop', () => {
    expect(read(conflictWords(EN, 'en', WORK, 'title', AYSE, FULL, EMPTY))).toEqual({
      theirs: 'Ayşe Yılmaz changed the title to “Raf söküm” while you were editing.',
      mine: 'Your change to “Raf montajı” wasn’t saved.',
    });
    const words = (column: Parameters<typeof conflictWords>[3]): string =>
      plainOf(conflictWords(EN, 'en', WORK, column, AYSE, FULL, EMPTY).theirs);
    expect(plainOf(conflictWords(EN, 'en', WORK, 'status', AYSE, FULL, FULL).theirs)).toBe(
      'Ayşe Yılmaz changed the status to To do while you were editing.',
    );
    expect(words('assignee')).toBe(
      'Ayşe Yılmaz changed the assignee to Dogancan while you were editing.',
    );
    expect(words('start')).toContain('changed the start date to Dec 18');
    expect(words('due')).toContain('changed the due date to Jan 8');
    expect(words('priority')).toBe(
      'Ayşe Yılmaz changed the priority to Urgent while you were editing.',
    );
    expect(words('estimate')).toContain('changed the estimate to 1h 30m');
  });

  test('in Turkish, name the field “olarak”, with no ending put on a person or a status (#2025)', () => {
    expect(read(conflictWords(TR, 'tr', WORK, 'status', AYSE, FULL, FULL))).toEqual({
      theirs: 'Ayşe Yılmaz siz düzenlerken durumu To do olarak değiştirdi.',
      mine: 'Seçtiğiniz To do kaydedilmedi.',
    });
    expect(plainOf(conflictWords(TR, 'tr', WORK, 'assignee', AYSE, FULL, EMPTY).theirs)).toBe(
      'Ayşe Yılmaz siz düzenlerken atanan kişiyi Dogancan olarak değiştirdi.',
    );
    expect(plainOf(conflictWords(TR, 'tr', WORK, 'title', AYSE, EMPTY, FULL).mine)).toBe(
      'Girdiğiniz “Raf söküm” kaydedilmedi.',
    );
  });

  test('mark the name and the values as phrases of their own, the words around them plain', () => {
    const words = conflictWords(TR, 'tr', WORK, 'priority', AYSE, FULL, {
      ...FULL,
      priority: 'low',
    });
    expect(words.theirs).toEqual([
      { text: 'Ayşe Yılmaz', mark: 'name' },
      { text: ' siz düzenlerken önceliği ', mark: 'plain' },
      { text: 'Acil', mark: 'value' },
      { text: ' olarak değiştirdi.', mark: 'plain' },
    ]);
    expect(words.mine).toEqual([
      { text: 'Seçtiğiniz ', mark: 'plain' },
      { text: 'Düşük', mark: 'value' },
      { text: ' kaydedilmedi.', mark: 'plain' },
    ]);
  });

  test('say a field left empty as cleared, on either side', () => {
    const due = read(conflictWords(EN, 'en', WORK, 'due', AYSE, EMPTY, FULL));
    expect(due.theirs).toBe('Ayşe Yılmaz cleared the due date while you were editing.');
    expect(due.mine).toContain('Your change to Jan 8');
    const mine = (locale: 'en' | 'tr', column: Parameters<typeof conflictWords>[3]): string =>
      plainOf(
        conflictWords(locale === 'en' ? EN : TR, locale, WORK, column, AYSE, FULL, EMPTY).mine,
      );
    expect(mine('en', 'priority')).toBe('Your change to clear the priority wasn’t saved.');
    expect(mine('tr', 'priority')).toBe('Önceliği kaldırmanız kaydedilmedi.');
    // Each field with its own accusative ending, at the head of the sentence.
    expect(mine('tr', 'assignee')).toBe('Atanan kişiyi kaldırmanız kaydedilmedi.');
    expect(mine('tr', 'start')).toBe('Başlangıç tarihini kaldırmanız kaydedilmedi.');
    expect(plainOf(conflictWords(TR, 'tr', WORK, 'start', AYSE, EMPTY, FULL).theirs)).toBe(
      'Ayşe Yılmaz siz düzenlerken başlangıç tarihini kaldırdı.',
    );
  });

  test('name an item’s labels in its order, and none as cleared, with Turkish endings', () => {
    expect(read(conflictWords(EN, 'en', WORK, 'labels', AYSE, FULL, EMPTY))).toEqual({
      theirs: 'Ayşe Yılmaz changed the labels to Acil, İstanbul while you were editing.',
      mine: 'Your change to clear the labels wasn’t saved.',
    });
    expect(plainOf(conflictWords(TR, 'tr', WORK, 'labels', AYSE, FULL, EMPTY).mine)).toBe(
      'Etiketleri kaldırmanız kaydedilmedi.',
    );
    expect(plainOf(conflictWords(TR, 'tr', WORK, 'labels', AYSE, EMPTY, FULL).theirs)).toBe(
      'Ayşe Yılmaz siz düzenlerken etiketleri kaldırdı.',
    );
  });

  test('name a writer nobody knows as someone else, and an assignee who left as a former member', () => {
    const gone = { ...FULL, assigneeId: id(999) };
    expect(plainOf(conflictWords(EN, 'en', WORK, 'assignee', null, gone, EMPTY).theirs)).toBe(
      'Someone else changed the assignee to A former member while you were editing.',
    );
  });

  test('name nobody where the last write was the person’s own, from another tab (#2745)', () => {
    const theirs: SnapshotItem = { ...FULL, values: { '0': 1 } };
    const own = (
      t: typeof EN,
      locale: 'en' | 'tr',
      column: Parameters<typeof conflictWords>[3],
      now = theirs,
    ): string => plainOf(conflictWords(t, locale, WORK, column, 'oneself', now, FULL).theirs);
    expect(own(EN, 'en', 'priority', { ...theirs, priority: 'urgent' })).toBe(
      'While you were editing, the priority changed to Urgent.',
    );
    expect(own(TR, 'tr', 'priority', { ...theirs, priority: 'urgent' })).toBe(
      'Siz düzenlerken öncelik Acil olarak değişti.',
    );
    expect(own(EN, 'en', 'due', { ...theirs, dueOn: null })).toBe(
      'While you were editing, the due date was cleared.',
    );
    expect(own(TR, 'tr', `f:${id(950)}`)).toBe(
      'Siz düzenlerken Segment alanı KOBİ olarak değişti.',
    );
    expect(own(EN, 'en', `f:${id(950)}`, { ...theirs, values: {} })).toBe(
      'While you were editing, the Segment field was cleared.',
    );
    expect(own(EN, 'en', `f:${id(999)}`)).toBe(
      'While you were editing, this item changed; this field is gone.',
    );
  });

  test('name a project’s field by its name, and its value as the field shows it (D-457)', () => {
    const theirs = { ...FULL, values: { '0': 1, '1': 96_000 } };
    const mine = { ...FULL, values: { '0': 0, '1': 412_500 } };
    expect(read(conflictWords(TR, 'tr', WORK, `f:${id(950)}`, AYSE, theirs, mine))).toEqual({
      theirs: 'Ayşe Yılmaz siz düzenlerken Segment alanını KOBİ olarak değiştirdi.',
      mine: 'Seçtiğiniz Kurumsal kaydedilmedi.',
    });
    expect(plainOf(conflictWords(EN, 'en', WORK, `f:${id(960)}`, AYSE, theirs, mine).mine)).toBe(
      'Your change to TRY\u00a0412,500 wasn’t saved.',
    );
    expect(
      plainOf(
        conflictWords(TR, 'tr', WORK, `f:${id(960)}`, AYSE, { ...FULL, values: {} }, mine).theirs,
      ),
    ).toBe('Ayşe Yılmaz siz düzenlerken Bedel alanını boşalttı.');
  });

  test('a field deleted meanwhile is said to be gone, not named "a field field" (D-457)', () => {
    const gone = `f:${id(999)}` as const;
    expect(read(conflictWords(TR, 'tr', WORK, gone, AYSE, FULL, FULL))).toEqual({
      theirs: 'Ayşe Yılmaz siz düzenlerken bu işi değiştirdi; bu alan artık yok.',
      mine: 'Bu alana yaptığınız değişiklik kaydedilmedi.',
    });
    expect(read(conflictWords(EN, 'en', WORK, gone, AYSE, FULL, FULL))).toEqual({
      theirs: 'Ayşe Yılmaz changed this item while you were editing; this field is gone.',
      mine: 'Your change to this field wasn’t saved.',
    });
  });
});
