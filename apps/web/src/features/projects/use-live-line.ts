/** The screen's live line: what a screen reader is told politely of what happened on it. */
import { useCallback, useState } from 'react';

export interface LiveLine {
  readonly words: string;
  readonly say: (words: string) => void;
  /** Says the same words again where they are the line's already: a line that does not change is not read anew. */
  readonly sayAgain: (words: string) => void;
}

export const useLiveLine = (): LiveLine => {
  const [words, say] = useState('');
  const sayAgain = useCallback((next: string): void => {
    say((was) => (was === next ? `${next}\u00a0` : next));
  }, []);
  return { words, say, sayAgain };
};
