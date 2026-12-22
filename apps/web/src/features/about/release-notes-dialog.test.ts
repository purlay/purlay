import { describe, expect, test } from 'bun:test';
import type { ReleaseNotesItem } from '@purlay/types';
import { areaRuns, readableNote } from './release-notes-dialog';

describe('a release note bullet, as the window shows it', () => {
  test('starts with a capital, since it stands alone under its area', () => {
    expect(readableNote('a message can be sent as Important')).toBe(
      'A message can be sent as Important',
    );
  });

  test('keeps a first word that is a name as it is written', () => {
    expect(readableNote('iOS clients have a minimum of their own')).toBe(
      'iOS clients have a minimum of their own',
    );
    expect(readableNote('`bun run quota:set` limits a workspace')).toBe(
      '`bun run quota:set` limits a workspace',
    );
  });

  test('leaves out the decisions it cites', () => {
    expect(readableNote('an operator can keep a ledger (D-317, D-318)')).toBe(
      'An operator can keep a ledger',
    );
  });
});

describe('the bullets of a category, as the window groups them by area', () => {
  const item = (area: string | null, body: string): ReleaseNotesItem => ({
    area,
    body,
    markdown: body,
    tr: null,
  });

  test('a bullet names its area once, under the first of its run, and a later one of that area follows it', () => {
    const runs = areaRuns([
      item('Projects', 'one'),
      item('Chat', 'two'),
      item('Projects', 'three'),
      item(null, 'four'),
      item('Projects', 'five'),
    ]);
    expect(runs.map((each) => [each.item.body, each.heading])).toEqual([
      ['one', 'Projects'],
      ['three', null],
      ['five', null],
      ['two', 'Chat'],
      ['four', null],
    ]);
  });

  test('a bullet with no area stays its words alone, and none of them is headed', () => {
    const runs = areaRuns([item(null, 'one'), item(null, 'two')]);
    expect(runs.map((each) => each.heading)).toEqual([null, null]);
  });
});
