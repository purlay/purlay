import { describe, expect, test } from 'bun:test';
import type { Idea, IdeaRelease, IdeaWork } from '@purlay/types';
import { aDecidedIdea, anIdea } from '../testing/idea-world';
import {
  daysToShip,
  lifecycleGroupsOf,
  lifecycleOrder,
  pathOf,
  shippedAt,
  stageCounts,
} from './lifecycle-model';

const ITEM = '0190a000-0000-7000-8000-0000000000aa';
const done = (finishedAt: string): IdeaWork => ({
  itemId: ITEM,
  state: 'done' as const,
  started: true,
  finishedAt,
});
const open = (started: boolean): IdeaWork => ({
  itemId: ITEM,
  state: 'open' as const,
  started,
  finishedAt: null,
});
const release = (title: string, finishedAt: string | null): IdeaRelease => ({
  itemId: `0190a000-0000-7000-8000-0000000${title.replaceAll('.', '').padStart(5, '0')}`,
  title,
  finishedAt,
});

const shippedIn = (title: string, finishedAt: string, over: Partial<Idea> = {}): Idea =>
  aDecidedIdea('do', {
    works: [done('2026-12-10T09:00:00.000Z')],
    milestones: ['done'],
    release: release(title, finishedAt),
    ...over,
  });

describe('the road’s groups', () => {
  const v15 = shippedIn('v0.15.0', '2026-12-17T09:00:00.000Z');
  const v15b = shippedIn('v0.15.0', '2026-12-17T09:00:00.000Z');
  const v14 = shippedIn('v0.14.0', '2026-12-04T09:00:00.000Z');
  const loose = aDecidedIdea('do', { works: [done('2026-12-08T09:00:00.000Z')] });
  const going = aDecidedIdea('do', { works: [open(true)], release: release('v0.16.0', null) });
  const planned = aDecidedIdea('do', { works: [open(false)] });
  const yap = aDecidedIdea('do');
  const fresh = anIdea();
  const weighed = anIdea({ state: { status: 'evaluating' } });
  const later = aDecidedIdea('later');
  const no = aDecidedIdea('no');
  const merged = anIdea({ state: { status: 'merged', mergedIntoId: fresh.id } });

  test('Yayında by release, the newest release first; then Yolda, Bekliyor, Durdu, Birleşti', () => {
    const groups = lifecycleGroupsOf([
      fresh,
      v14,
      planned,
      later,
      merged,
      v15,
      going,
      weighed,
      no,
      yap,
      loose,
      v15b,
    ]);
    expect(groups.map((group) => [group.id, group.release?.title ?? null, group.ideas])).toEqual([
      ['shipped', 'v0.15.0', [v15, v15b]],
      ['shipped', null, [loose]],
      ['shipped', 'v0.14.0', [v14]],
      // Yolda leads with the work furthest along.
      ['way', null, [going, planned, yap]],
      ['waiting', null, [weighed, fresh]],
      ['stopped', null, [later, no]],
      ['merged', null, [merged]],
    ]);
    expect(lifecycleOrder(groups)).toEqual([
      v15.id,
      v15b.id,
      loose.id,
      v14.id,
      going.id,
      planned.id,
      yap.id,
      weighed.id,
      fresh.id,
      later.id,
      no.id,
      merged.id,
    ]);
  });

  test('an empty group is left out', () => {
    expect(lifecycleGroupsOf([fresh]).map((group) => group.id)).toEqual(['waiting']);
    expect(lifecycleGroupsOf([])).toEqual([]);
  });
});

describe('when an idea shipped', () => {
  test('the release’s finish; under no milestone, its last work’s', () => {
    expect(shippedAt(shippedIn('v1', '2026-12-17T09:00:00.000Z'))).toBe('2026-12-17T09:00:00.000Z');
    const loose = aDecidedIdea('do', {
      works: [done('2026-12-08T09:00:00.000Z'), done('2026-12-12T09:00:00.000Z')],
    });
    expect(shippedAt(loose)).toBe('2026-12-12T09:00:00.000Z');
  });

  test('none for an idea that has not shipped', () => {
    expect(shippedAt(aDecidedIdea('do', { works: [open(true)] }))).toBeNull();
    expect(shippedAt(anIdea())).toBeNull();
  });

  test('in how many days: calendar days of the workspace, from its capture to its release', () => {
    const idea = shippedIn('v1', '2026-12-17T21:30:00.000Z', {
      createdAt: '2026-12-06T09:00:00.000Z',
    });
    // 21:30 UTC on the 17th is already the 18th in Istanbul.
    expect(daysToShip(idea, 'Europe/Istanbul')).toBe(12);
    expect(daysToShip(idea, 'UTC')).toBe(11);
    expect(daysToShip(anIdea(), 'UTC')).toBeNull();
  });
});

describe('the counts of the ratio bar', () => {
  test('each of the six steps counts the ideas standing on it; a Sonra and a Hayır stand on Karar; merged ones are not counted', () => {
    const counts = stageCounts([
      anIdea(),
      anIdea({ state: { status: 'evaluating' } }),
      aDecidedIdea('later'),
      aDecidedIdea('no'),
      aDecidedIdea('do'),
      aDecidedIdea('do', { works: [open(false)] }),
      shippedIn('v1', '2026-12-17T09:00:00.000Z'),
      anIdea({ state: { status: 'merged', mergedIntoId: ITEM } }),
    ]);
    expect(counts).toEqual({
      new: 1,
      evaluating: 1,
      decided: 3,
      planned: 1,
      progress: 0,
      shipped: 1,
    });
  });
});

describe('the path a row draws', () => {
  test('the days known: captured, scored, decided, shipped; planned and under way have no day of their own', () => {
    const idea = shippedIn('v1', '2026-12-17T09:00:00.000Z', {
      createdAt: '2026-12-06T09:00:00.000Z',
      score: {
        impact: 3,
        effort: 2,
        confidence: 2,
        scoredBy: null,
        scoredAt: '2026-12-07T09:00:00.000Z',
      },
    });
    expect(pathOf(idea)).toEqual({
      new: '2026-12-06T09:00:00.000Z',
      evaluating: '2026-12-07T09:00:00.000Z',
      decided: '2026-12-19T10:00:00.000Z',
      planned: null,
      progress: null,
      shipped: '2026-12-17T09:00:00.000Z',
    });
  });

  test('a score given after the decision is no day of evaluation; a step not reached has none', () => {
    const idea = aDecidedIdea('no', {
      score: {
        impact: 1,
        effort: 1,
        confidence: 1,
        scoredBy: null,
        scoredAt: '2026-12-20T09:00:00.000Z',
      },
    });
    expect(pathOf(idea)).toMatchObject({
      evaluating: null,
      decided: '2026-12-19T10:00:00.000Z',
      shipped: null,
    });
    expect(pathOf(anIdea())).toMatchObject({ new: '2026-12-18T09:00:00.000Z', evaluating: null });
  });
});
