import { describe, expect, test } from 'bun:test';
import { aDatabaseThatMustNotBeTouched, NOW } from '../../testing/doubles';
import { noNoticeWords, noPushNotices } from './notices';

describe('the notices of a process that runs no chat', () => {
  test('are none, and the database is not asked', async () => {
    expect(
      await noPushNotices.of(aDatabaseThatMustNotBeTouched(), 'a-message', ['a-person']),
    ).toEqual([]);
    expect(
      await noPushNotices.canDeliver(aDatabaseThatMustNotBeTouched(), 'a-message', 'a-person', NOW),
    ).toBe(false);
  });
});

describe('the words of a process that runs no module with a notice a device is told of', () => {
  test('are none, in either language', () => {
    expect(
      noNoticeWords('work_item_assigned', 'en', 'Ada', '0199155c-8100-7b7f-8c11-2a4d3f9e1b80'),
    ).toBeUndefined();
    expect(
      noNoticeWords('work_item_assigned', 'tr', 'Ada', '0199155c-8100-7b7f-8c11-2a4d3f9e1b80'),
    ).toBeUndefined();
  });
});
