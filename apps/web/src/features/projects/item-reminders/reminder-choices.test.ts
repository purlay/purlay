/** What Remind me offers (D-522): only what is ahead and not set, the mornings in the person's zone and the due date in the workspace's. */
import { describe, expect, test } from 'bun:test';
import type { ItemReminder } from '@purlay/types';
import { createFormatters } from '../../../i18n/format';
import { aReminder } from '../testing/item-reminders-server';
import { choicesFor } from './reminder-choices';

const offered = (
  now: string,
  {
    dueOn = null,
    set = [],
    person = 'UTC',
    workspace = 'UTC',
  }: {
    readonly dueOn?: string | null;
    readonly set?: readonly ItemReminder[];
    readonly person?: string;
    readonly workspace?: string;
  } = {},
): readonly string[] => {
  const { mornings, byDue } = choicesFor({ dueOn }, set, new Date(now), {
    person: createFormatters('en', person),
    workspace,
  });
  return [...mornings, ...byDue].map(({ id, at }) => `${id} ${at.slice(0, 16)}`);
};

describe('what is offered', () => {
  test('without a due date: tomorrow and the next Monday at nine where the person is', () => {
    expect(offered('2026-12-30T10:00:00Z', { person: 'Europe/Istanbul' })).toEqual([
      'tomorrow 2026-12-31T06:00',
      'monday 2027-01-04T06:00',
    ]);
  });

  test('on a Sunday the next Monday is tomorrow, and is offered once', () => {
    expect(offered('2027-01-03T10:00:00Z')).toEqual(['tomorrow 2027-01-04T09:00']);
  });

  test('the days before the due date, at nine in the workspace’s zone whatever the person’s', () => {
    expect(
      offered('2026-12-30T10:00:00Z', {
        dueOn: '2027-01-08',
        person: 'America/New_York',
        workspace: 'Europe/Istanbul',
      }),
    ).toEqual([
      'tomorrow 2026-12-31T14:00',
      'monday 2027-01-04T14:00',
      'due-0 2027-01-08T06:00',
      'due-1 2027-01-07T06:00',
      'due-2 2027-01-06T06:00',
      'due-7 2027-01-01T06:00',
    ]);
  });

  test('none that is past, nor less than a minute ahead, which the server refuses', () => {
    const due = (now: string): readonly string[] =>
      offered(now, { dueOn: '2027-01-01' }).filter((each) => each.startsWith('due'));
    expect(due('2026-12-31T08:59:00Z')).toEqual([
      'due-0 2027-01-01T09:00',
      'due-1 2026-12-31T09:00',
    ]);
    expect(due('2026-12-31T08:59:01Z')).toEqual(['due-0 2027-01-01T09:00']);
    expect(due('2027-01-02T00:00:00Z')).toEqual([]);
  });

  test('none that is set already', () => {
    const set = [
      aReminder({ remindAt: '2026-12-31T09:00:00.000Z' }),
      aReminder({ remindAt: null, daysBefore: 0 }),
    ];
    expect(offered('2026-12-30T10:00:00Z', { dueOn: '2027-01-02', set })).toEqual([
      'monday 2027-01-04T09:00',
      'due-1 2027-01-01T09:00',
      'due-2 2026-12-31T09:00',
    ]);
  });
});
