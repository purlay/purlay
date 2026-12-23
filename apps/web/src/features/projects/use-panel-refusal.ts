/** Why a change made in the item panel (`item-panel.tsx`) was refused, said over its properties until the next change. */
import { useEffect, useRef, useState } from 'react';
import type { BlockedRefusal } from './views/project-views';

export interface PanelRefusal {
  readonly words: string | null;
  /** A refused finish over open blockers: its banner offers Open and, for the one who may, Finish anyway… (G2 design §3.2). */
  readonly blocked: BlockedRefusal | null;
  readonly say: (words: string) => void;
  /** Takes the words away. */
  readonly unsay: () => void;
  /** Takes away all an earlier change was refused for: a new one leaves. */
  readonly clear: () => void;
  readonly refuse: (refused: {
    readonly words: string;
    readonly blocked: BlockedRefusal | null;
    /** Whether it is the connection's: once it is back, the words are no longer true and go (as a row's, G0a B6). */
    readonly offline: boolean;
  }) => void;
}

export const usePanelRefusal = (): PanelRefusal => {
  const [words, setWords] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<BlockedRefusal | null>(null);
  const offline = useRef(false);
  useEffect(() => {
    const back = (): void => {
      if (!offline.current) return;
      offline.current = false;
      setWords(null);
    };
    window.addEventListener('online', back);
    return (): void => {
      window.removeEventListener('online', back);
    };
  }, []);
  return {
    words,
    blocked,
    say: setWords,
    unsay: (): void => {
      setWords(null);
    },
    clear: (): void => {
      setWords(null);
      setBlocked(null);
      offline.current = false;
    },
    refuse: (refused): void => {
      setWords(refused.words);
      if (refused.blocked !== null) setBlocked(refused.blocked);
      offline.current = refused.offline;
    },
  };
};
