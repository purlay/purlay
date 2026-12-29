/** How long what is said beside an item stays: a refusal goes by itself, but for those the bar for chosen items still speaks of. */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { useRowNotes, type RowNotes } from './use-row-notes';

installDom();

const LONGER_THAN_A_NOTE_MS = 15_000;
const REFUSED = { words: 'You may not.', refused: true, said: true } as const;
const NONE: ReadonlySet<string> = new Set();

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

const notesOnBoard = (): { readonly now: () => RowNotes; readonly noted: () => string[] } => {
  const { result } = renderHook(() => useRowNotes({ onList: false, say: () => undefined }));
  return { now: () => result.current, noted: () => [...result.current.notes.keys()] };
};

const wait = (): void => {
  act(() => {
    jest.advanceTimersByTime(LONGER_THAN_A_NOTE_MS);
  });
};

describe('the notes beside items', () => {
  test('one kept stays past its time and goes when it is let go; one not kept goes by itself', () => {
    const { now, noted } = notesOnBoard();
    act(() => {
      now().put('a', REFUSED);
      now().put('b', REFUSED);
      now().keep(new Set(['a']));
    });
    wait();
    expect(noted()).toEqual(['a']);
    act(() => {
      now().keep(NONE);
    });
    expect(noted()).toEqual([]);
  });

  test('one said anew while kept, as Retry refused again does, stays too', () => {
    const { now, noted } = notesOnBoard();
    act(() => {
      now().keep(new Set(['a']));
      now().clear('a');
      now().put('a', REFUSED);
    });
    wait();
    expect(noted()).toEqual(['a']);
  });

  test('one that waits for the person’s answer is not taken away with the bar', () => {
    const { now, noted } = notesOnBoard();
    const blocked = { blockers: [], count: 1, mayOverride: true, shown: {}, request: {} };
    act(() => {
      now().put('a', { ...REFUSED, blocked } as unknown as Parameters<RowNotes['put']>[1]);
      now().keep(new Set(['a']));
      now().keep(NONE);
    });
    expect(noted()).toEqual(['a']);
  });
});
