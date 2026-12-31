/** How a template fills New item, and what is then sent (D-516). */
import { describe, expect, test } from 'bun:test';
import { IDS } from '../../../testing/fixtures';
import { DOING, STAGE, TASK, TODO } from '../testing/project-world';
import { template } from '../testing/item-templates-server';
import { choicesOver, filledFrom, refilled, type ItemWindowFields } from './template-fill';

const TODAY = '2026-12-29';
const OPENED: ItemWindowFields = {
  title: '',
  body: '',
  bodyFormat: 'markdown',
  priority: 'none',
  assigneeId: IDS.me,
  dueOn: '2027-01-15',
  typeId: null,
  statusId: null,
};
const FULL = template(1, 'Sürüm', [
  {
    title: 'Sürüm hazırlığı',
    body: 'Adımlar',
    priority: 'high',
    assigneeId: IDS.alice,
    dueOffsetDays: 5,
    typeId: TASK,
    statusId: DOING,
  },
]);
const BARE = template(2, 'Hata', [{ title: 'Hata: ', typeId: STAGE }]);

describe('what a template puts in the window', () => {
  test('is every field it names, its due day counted from today over the year’s end', () => {
    expect(filledFrom(FULL, OPENED, TODAY)).toEqual({
      title: 'Sürüm hazırlığı',
      body: 'Adımlar',
      bodyFormat: 'markdown',
      priority: 'high',
      assigneeId: IDS.alice,
      dueOn: '2027-01-03',
      typeId: TASK,
      statusId: DOING,
    });
  });

  test('leaves what it says nothing of as the window opened: the person, the day and the status', () => {
    const opened = { ...OPENED, statusId: TODO };
    expect(filledFrom(BARE, opened, TODAY)).toMatchObject({
      assigneeId: IDS.me,
      dueOn: '2027-01-15',
      statusId: TODO,
      typeId: STAGE,
    });
  });
});

describe('another template chosen', () => {
  const filled = filledFrom(FULL, OPENED, TODAY);
  const next = filledFrom(BARE, OPENED, TODAY);

  test('takes every field nobody touched', () => {
    expect(refilled(filled, filled, next)).toEqual(next);
  });

  test('takes a description’s format with its text, whosever it is (#3028)', () => {
    const plain = { ...next, body: 'Yeni *düz*', bodyFormat: 'plain' as const };
    expect(refilled(filled, filled, plain)).toMatchObject({ bodyFormat: 'plain' });
    const theirs = { ...filled, body: 'theirs' };
    expect(refilled(theirs, filled, plain)).toMatchObject({ bodyFormat: filled.bodyFormat });
  });

  // The format is not a choice of its own: it goes with the text it is of.
  const OWN = (Object.keys(OPENED) as (keyof ItemWindowFields)[]).filter(
    (field) => field !== 'bodyFormat',
  );

  test.each(OWN)('keeps the person’s own %s, and that alone', (field) => {
    const theirs = { ...filled, [field]: 'theirs' };
    expect(refilled(theirs, filled, next)).toEqual({
      ...next,
      [field]: 'theirs',
    });
  });
});

describe('what is sent over the template', () => {
  const filled = filledFrom(FULL, OPENED, TODAY);

  test('is nothing where nothing was changed', () => {
    expect(choicesOver(FULL, filled, TODAY, TODO)).toEqual({});
  });

  test('is each field changed, and null for what was taken out', () => {
    expect(
      choicesOver(
        FULL,
        {
          title: 'Başka',
          body: 'Yeni',
          bodyFormat: 'plain',
          priority: 'low',
          assigneeId: null,
          dueOn: null,
          typeId: STAGE,
          statusId: TODO,
        },
        TODAY,
        TODO,
      ),
    ).toEqual({
      title: 'Başka',
      body: 'Yeni',
      bodyFormat: 'plain',
      priority: 'low',
      assigneeId: null,
      dueOn: null,
      typeId: STAGE,
      statusId: TODO,
    });
  });

  test('is what the window opened with, where the template says nothing of it', () => {
    expect(
      choicesOver(BARE, { ...filledFrom(BARE, OPENED, TODAY), statusId: TODO }, TODAY, TODO),
    ).toEqual({
      assigneeId: IDS.me,
      dueOn: '2027-01-15',
    });
  });
});
