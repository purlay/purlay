/** The screen's live line: what a screen reader is told politely of what happened on it. */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { forgetWithPerson, useReadOutWhileHere } from '../../lib/page-person';

export interface LiveLine {
  readonly words: string;
  /** Says a sentence, the last one's words again included. Those said in one moment are all said, in their order. */
  readonly say: (words: string) => void;
}

const inOneLine = (sentences: readonly string[]): string =>
  sentences.reduce((line, next) => `${line}${/[.!?…]$/.test(line) ? '' : '.'} ${next}`);

export const useLiveLine = (): LiveLine => {
  const [words, setWords] = useState('');
  /** What the page shows, which is what a screen reader has read. */
  const drawn = useRef(words);
  /** What was said since: React draws it at once, so a sentence set over another of the same moment would never be read. */
  const since = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    drawn.current = words;
    since.current = [];
  }, [words]);
  useLayoutEffect(
    () =>
      forgetWithPerson(() => {
        since.current = [];
        setWords('');
      }),
    [],
  );
  const write = useCallback((sentence: string): void => {
    since.current = [...since.current, sentence];
    const line = inOneLine(since.current);
    // A line that does not change is not read anew: the same words come back with a space that is not seen.
    setWords(line === drawn.current ? `${line}\u00a0` : line);
  }, []);
  return { words, say: useReadOutWhileHere(write) };
};
