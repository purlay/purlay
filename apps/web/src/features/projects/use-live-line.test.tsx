/** A screen reader reads the live line when it changes: every sentence said has to change it, and to be in it (#2606). */
import { expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { useLiveLine, type LiveLine } from './use-live-line';

installDom();

const CHANGED = 'Ayşe changed the title';

/** The line as it was drawn, one entry for each change of it. */
const heard = (): {
  readonly say: (...sentences: readonly string[]) => void;
  readonly lines: readonly string[];
  readonly latest: () => ReturnType<typeof useLiveLine>['say'];
} => {
  const lines: string[] = [];
  const { result } = renderHook(() => {
    const line = useLiveLine();
    if (line.words !== (lines.at(-1) ?? '')) lines.push(line.words);
    return line;
  });
  return {
    lines,
    latest: (): LiveLine['say'] => result.current.say,
    say: (...sentences): void => {
      act(() => {
        for (const sentence of sentences) result.current.say(sentence);
      });
    },
  };
};

test('the same words three times in a row change the line three times, and read the same', () => {
  const { say, lines } = heard();
  for (let turn = 0; turn < 3; turn += 1) say(CHANGED);
  expect(lines).toHaveLength(3);
  expect(lines.map((line) => line.trim())).toEqual([CHANGED, CHANGED, CHANGED]);
});

test('two sentences of one moment are both in the line, the same words too, and again the next time', () => {
  const { say, lines } = heard();
  say('Status changed.', CHANGED);
  say(CHANGED, CHANGED);
  say(CHANGED, CHANGED);
  expect(lines.map((line) => line.trim())).toEqual([
    `Status changed. ${CHANGED}`,
    `${CHANGED}. ${CHANGED}`,
    `${CHANGED}. ${CHANGED}`,
  ]);
  expect(new Set(lines).size).toBe(3);
});

test('the line goes with its person: the next one hears the same words as their first', () => {
  const { say, lines, latest } = heard();
  say(CHANGED);
  const theirs = latest();
  act(personLeft);
  expect(lines.at(-1)).toBe('');
  act(() => {
    theirs(CHANGED);
  });
  expect(lines.at(-1)).toBe('');
  say(CHANGED);
  expect(lines).toEqual([CHANGED, '', CHANGED]);
});
