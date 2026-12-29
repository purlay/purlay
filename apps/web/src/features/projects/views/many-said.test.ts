/**
 * Why an item was left out of a change of many (design §6.34): each refusal the server gives one item of many, in the few words
 * that stand in the brackets after its key; what has none is said as any failure is.
 */
import { describe, expect, test } from 'bun:test';
import type { WorkItemSet } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import {
  DOING,
  ITEMS,
  PROJECT,
  blockedRefusal,
  blockingLeadRefusal,
  id,
  must,
} from '../testing/project-world';
import { isContainer } from '../project-work';
import { inOneLine, leftOutReason, refusedPhrase } from './many-said';

const EN = createTranslate('en', en);
const [STAGE_ROW, TASK_ROW] = [id(1), id(4)].map((itemId) =>
  must(ITEMS.find((each) => each.id === itemId)),
);

const refusedWith = (code: ApiError['code'], fields: Record<string, string> = {}): ApiError =>
  new ApiError(409, code, 'no', fields);

const reasonOf = (
  failure: unknown,
  {
    row = must(TASK_ROW),
    request = {},
    t = EN,
  }: {
    readonly row?: (typeof ITEMS)[number];
    readonly request?: WorkItemSet;
    readonly t?: typeof EN;
  } = {},
): string => leftOutReason(t, () => 'said in full', failure, isContainer(PROJECT, row), request);

describe('why an item was left out', () => {
  test('each refusal has its few words', () => {
    const said = (
      [
        [refusedWith('WORK_ITEM_CHANGED'), 'it changed meanwhile'],
        [refusedWith('WORK_ITEM_NOT_FOUND'), 'it is no longer there'],
        [refusedWith('STAGE_HAS_OPEN_ITEMS'), 'an item under it is open'],
        [blockedRefusal([], 1, true), en['projects.mine.bulk.blocked']],
        [refusedWith('DEPTH_LIMIT'), 'it would be too deep there'],
        [refusedWith('WIP_LIMIT_REACHED'), 'the status is at its limit'],
        [refusedWith('VALIDATION_FAILED', { dueOn: 'x' }), 'it starts after that day'],
        [refusedWith('VALIDATION_FAILED', { parentId: 'x' }), 'it can’t go there'],
        [refusedWith('VALIDATION_FAILED', { after: 'x' }), 'it changed meanwhile'],
      ] as const
    ).map(([failure, words]) => [failure.code, reasonOf(failure), words]);
    expect(said.map(([code, now]) => [code, now])).toEqual(
      said.map(([code, , words]) => [code, words]),
    );
  });

  test('a finished parent is the one it is under, or the place it was to go', () => {
    const failure = refusedWith('CONTAINER_DONE');
    expect(reasonOf(failure, { request: { status: DOING } })).toBe('what it is under is done');
    expect(reasonOf(failure, { request: { parentId: id(2) } })).toBe('that place is done');
  });

  test('who may is named: the lead or an admin, an admin alone where nobody leads, and for a stage', () => {
    const lead = 'only the project’s lead or an admin may';
    expect(reasonOf(blockingLeadRefusal('reopen'))).toBe(lead);
    expect(reasonOf(blockingLeadRefusal('reopen', true))).toBe('only an admin may');
    expect(reasonOf(refusedWith('FORBIDDEN'), { row: must(STAGE_ROW) })).toBe(lead);
  });

  test('what has no short words is said in full, and so is what is no answer of the server', () => {
    for (const failure of [
      refusedWith('FORBIDDEN'),
      refusedWith('VALIDATION_FAILED', { title: 'x' }),
      refusedWith('INTERNAL'),
      new Error('no answer'),
    ])
      expect(reasonOf(failure)).toBe('said in full');
  });

  test('in Turkish too', () => {
    expect(reasonOf(refusedWith('WORK_ITEM_CHANGED'), { t: createTranslate('tr', tr) })).toBe(
      tr['projects.bulk.changedSince'] as string,
    );
  });
});

describe('those left out with why', () => {
  test('a reason that is a sentence leaves its full stop outside the brackets (#2749)', () => {
    expect(refusedPhrase(EN, 'IZM-3', 'Something went wrong.')).toBe(
      'IZM-3 (Something went wrong)',
    );
    expect(refusedPhrase(EN, 'IZM-3', 'the status is at its limit')).toBe(
      'IZM-3 (the status is at its limit)',
    );
  });
});

describe('the lines of a toast as one', () => {
  test('each ends once: a line with its own full stop is given no second', () => {
    expect(inOneLine([null, null])).toEqual({});
    expect(inOneLine(['Left: A', null])).toEqual({ detail: 'Left: A' });
    expect(inOneLine(['Left: A', 'Try again.', 'Bitti'])).toEqual({
      detail: 'Left: A. Try again. Bitti',
    });
  });
});
