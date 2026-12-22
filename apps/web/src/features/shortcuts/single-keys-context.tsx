/**
 * The person's single-key setting (D-453), held for the signed-in page and kept in the browser (`single-keys.ts`).
 *
 * Every module's single-key layer asks `allowed`, the one gate, and draws its key caps and `aria-keyshortcuts` through `shown`
 * (or, for a hint line of several caps, `on`). `allowed` is the same function for as long as the person is signed in and reads the setting
 * as it is at the press, so a listener bound once (the screen's keys, a feed's) never asks a stale copy. A change in another tab
 * of the same browser applies here too. A page without storage, or whose storage refuses, keeps the choice for as long as it is
 * open and leaves one inspectable note (`noteStorageFailure`). With nothing above it the hook says on and changes nothing, so a
 * layer drawn on its own (a test, a story) keeps its keys.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { noteStorageFailure, type ClientStorage } from '../../data/browser-storage';
import { useClientStorage } from '../../data/storage-provider';
import {
  isSingleKey,
  parseSingleKeys,
  serialiseSingleKeys,
  singleKeyAllowed,
  singleKeysKey,
} from './single-keys';

interface SingleKeys {
  /** Whether single keys are on. */
  readonly on: boolean;
  readonly change: (on: boolean) => void;
  /** The gate: whether a key pressed without a modifier may run as a shortcut now. */
  readonly allowed: (key: string) => boolean;
  /** A shortcut as a key cap or `aria-keyshortcuts` names it, or nothing for a single key while they are off. */
  readonly shown: (shortcut: string) => string | undefined;
}

const ALWAYS: SingleKeys = {
  on: true,
  change: () => undefined,
  allowed: () => true,
  shown: (shortcut) => shortcut,
};

const Context = createContext<SingleKeys>(ALWAYS);

const readFrom = (storage: ClientStorage | null, key: string): boolean => {
  try {
    return parseSingleKeys(storage?.getItem(key) ?? null);
  } catch {
    noteStorageFailure('single-keys-read');
    return true;
  }
};

export const SingleKeysProvider = ({
  userId,
  children,
}: {
  readonly userId: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const storage = useClientStorage();
  const key = singleKeysKey(userId);
  const [on, setOn] = useState(() => readFrom(storage, key));
  // What the gate reads at a press: set with the state, never during a render.
  const current = useRef(on);
  const apply = useCallback((next: boolean): void => {
    current.current = next;
    setOn(next);
  }, []);

  useEffect(() => {
    const changed = (event: StorageEvent): void => {
      if (event.key === key || event.key === null) apply(readFrom(storage, key));
    };
    window.addEventListener('storage', changed);
    return (): void => {
      window.removeEventListener('storage', changed);
    };
  }, [apply, storage, key]);

  const change = useCallback(
    (next: boolean): void => {
      apply(next);
      try {
        storage?.setItem(key, serialiseSingleKeys(next));
      } catch {
        noteStorageFailure('single-keys-write');
      }
    },
    [apply, storage, key],
  );
  const allowed = useCallback(
    (pressed: string): boolean => singleKeyAllowed(pressed, current.current),
    [],
  );
  const shown = useCallback(
    (shortcut: string): string | undefined => (on || !isSingleKey(shortcut) ? shortcut : undefined),
    [on],
  );
  const value = useMemo(() => ({ on, change, allowed, shown }), [on, change, allowed, shown]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
};

export const useSingleKeys = (): SingleKeys => useContext(Context);
