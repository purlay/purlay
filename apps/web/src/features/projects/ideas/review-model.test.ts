import { describe, expect, test } from 'bun:test';
import type { Idea } from '@purlay/types';
import { aDecidedIdea, anIdea } from '../testing/idea-world';
import {
  backOne,
  decidedHere,
  endReview,
  isOver,
  reviewQueue,
  skipOne,
  startReview,
  summaryOf,
  undoneHere,
} from './review-model';

const bug = (severity: 'low' | 'medium' | 'high' | 'critical' | null, createdAt: string): Idea =>
  anIdea({
    createdAt,
    detail: { kind: 'bug', severity, environment: null, steps: null, expected: null, actual: null },
  });

describe('the queue', () => {
  test('critical bugs first, then high ones, then the oldest of the rest, whatever their kind or severity', () => {
    const oldIdea = anIdea({ createdAt: '2026-12-01T09:00:00.000Z' });
    const medium = bug('medium', '2026-12-03T09:00:00.000Z');
    const high = bug('high', '2026-12-10T09:00:00.000Z');
    const critical = bug('critical', '2026-12-12T09:00:00.000Z');
    const low = bug('low', '2026-12-02T09:00:00.000Z');
    const unset = bug(null, '2026-12-04T09:00:00.000Z');
    const olderHigh = bug('high', '2026-12-05T09:00:00.000Z');
    expect(reviewQueue([medium, high, oldIdea, critical, low, unset, olderHigh])).toEqual([
      critical.id,
      olderHigh.id,
      high.id,
      oldIdea.id,
      low.id,
      medium.id,
      unset.id,
    ]);
  });

  test('only what awaits a decision: a decided or merged idea is not reviewed', () => {
    const waiting = anIdea({ state: { status: 'evaluating' } });
    const merged = anIdea({ state: { status: 'merged', mergedIntoId: waiting.id } });
    expect(reviewQueue([aDecidedIdea('do'), merged, waiting])).toEqual([waiting.id]);
  });

  test('ideas captured at the same moment keep the order of their numbers', () => {
    const second = anIdea({ number: 2 });
    const first = anIdea({ number: 1 });
    expect(reviewQueue([second, first])).toEqual([first.id, second.id]);
  });
});

describe('a session', () => {
  const ids = ['a', 'b', 'c'];

  test('a decision moves on and is counted; a skip moves on and is counted as skipped', () => {
    const session = skipOne(decidedHere(startReview(ids), 'a', 'do'));
    expect(session.at).toBe(2);
    expect(summaryOf(session)).toEqual({ looked: 2, do: 1, later: 0, no: 0, skipped: 1, left: 2 });
  });

  test('K goes back to the decided idea, and a changed decision counts once, as the new one', () => {
    let session = decidedHere(startReview(ids), 'a', 'do');
    session = backOne(session);
    expect(session.at).toBe(0);
    expect(session.marks['a']).toBe('do');
    session = decidedHere(session, 'a', 'later');
    expect(summaryOf(session)).toMatchObject({ looked: 1, do: 0, later: 1 });
    expect(session.at).toBe(1);
  });

  test('K at the first idea stays there; skipping a decided idea again keeps its decision', () => {
    expect(backOne(startReview(ids)).at).toBe(0);
    const session = skipOne(backOne(decidedHere(startReview(ids), 'a', 'no')));
    expect(session.marks['a']).toBe('no');
  });

  test('an Undo takes the decision out of the count: the idea awaits again', () => {
    const session = undoneHere(decidedHere(startReview(ids), 'a', 'do'), 'a');
    expect(summaryOf(session)).toMatchObject({ looked: 0, do: 0, left: 3 });
  });

  test('it is over past the last idea, or when it is ended (Esc)', () => {
    const session = startReview(['a']);
    expect(isOver(session)).toBe(false);
    expect(isOver(skipOne(session))).toBe(true);
    expect(isOver(endReview(session))).toBe(true);
    expect(isOver(startReview([]))).toBe(true);
  });

  test('ended on an idea left undecided, that idea was looked at and is counted as skipped', () => {
    const session = endReview(decidedHere(startReview(ids), 'a', 'do'));
    expect(summaryOf(session)).toEqual({ looked: 2, do: 1, later: 0, no: 0, skipped: 1, left: 2 });
    // Ended on an idea decided before (K, then Esc): nothing is added.
    expect(summaryOf(endReview(backOne(decidedHere(startReview(ids), 'a', 'do'))))).toMatchObject({
      looked: 1,
      skipped: 0,
    });
  });
});
