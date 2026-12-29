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

  test.each(Object.keys(OPENED) as (keyof ItemWindowFields)[])(
    'keeps the person’s own %s, and that alone',
    (field) => {
      const theirs = { ...filled, [field]: 'theirs' };
      expect(refilled(theirs, filled, next)).toEqual({
        ...next,
        [field]: 'theirs',
      });
    },
  );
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
      bodyFormat: 'markdown',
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
