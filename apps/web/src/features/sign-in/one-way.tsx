/**
 * One way of signing in at a time on the card (#2517). Two sent together are answered in either order, and the cookie is then the
 * later answer's: somebody with two accounts would be carried from the one they chose to the other. A way takes the card before
 * it asks for anything, and frees it at every end that leaves the card standing; meanwhile the others do nothing and are drawn so.
 * A screen with no card around it (an invitation, an account's page) holds nothing.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { browserSchedule, type Schedule } from '../../lib/schedule';
import { isOnline } from '../../ui/online';

/**
 * How long a way that left for another page keeps the card while this one still stands. A navigation that was stopped on its way
 * tells the page nothing.
 */
export const LEAVING_MS = 15_000;

interface Card {
  readonly holder: string | null;
  readonly take: (way: string) => boolean;
  readonly free: (way: string) => void;
  readonly leave: (way: string) => void;
}

const nothing = (): undefined => undefined;

const FREE: Card = { holder: null, take: () => true, free: nothing, leave: nothing };

const CardContext = createContext<Card>(FREE);

export const OneWayAtATime = ({
  schedule = browserSchedule,
  children,
}: {
  readonly schedule?: Schedule;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  // Read by a second press in the same frame, before anything is drawn again.
  const taken = useRef<string | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const [holder, setHolder] = useState<string | null>(null);
  const put = useCallback((way: string | null): void => {
    cancel.current?.();
    cancel.current = null;
    taken.current = way;
    setHolder(way);
  }, []);
  const take = useCallback(
    (way: string): boolean => {
      if (taken.current !== null) return false;
      put(way);
      return true;
    },
    [put],
  );
  const free = useCallback(
    (way: string): void => {
      if (taken.current === way) put(null);
    },
    [put],
  );
  const leave = useCallback(
    (way: string): void => {
      cancel.current = schedule(() => {
        free(way);
      }, LEAVING_MS);
    },
    [schedule, free],
  );
  useEffect(() => {
    // Shown again out of the history, as the browser kept it: whatever left from here is over.
    const back = (event: PageTransitionEvent): void => {
      if (event.persisted) put(null);
    };
    window.addEventListener('pageshow', back);
    return (): void => {
      window.removeEventListener('pageshow', back);
      cancel.current?.();
    };
  }, [put]);
  const card = useMemo(() => ({ holder, take, free, leave }), [holder, take, free, leave]);
  return <CardContext value={card}>{children}</CardContext>;
};

export interface Way {
  /** Another way has the card: a press of this one does nothing. */
  readonly held: boolean;
  /** Takes the card for this way; `false` where it is taken already, by this one too. */
  readonly take: () => boolean;
  readonly free: () => void;
  /** This way is leaving the page with the card taken. */
  readonly leave: () => void;
}

/** One way of signing in, as the card knows it. It frees the card when it goes from the card. */
export const useWay = (): Way => {
  const id = useId();
  const card = useContext(CardContext);
  const { holder, free } = card;
  useEffect(
    () => (): void => {
      free(id);
    },
    [free, id],
  );
  return {
    held: holder !== null && holder !== id,
    take: (): boolean => card.take(id),
    free: (): void => {
      free(id);
    },
    leave: (): void => {
      card.leave(id);
    },
  };
};

/** Whether a way may send now: with no connection the card's one sentence is pointed at, and another way may have the card. */
export const takenToSend = (way: Way, onOffline: () => void): boolean => {
  if (!isOnline()) {
    onOffline();
    return false;
  }
  return way.take();
};
