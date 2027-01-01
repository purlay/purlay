/**
 * The cards a stack of Projects toasts draws (`work-toast.tsx`): one a toast, but on a narrow window those of one group share one,
 * with a way on to the next, so that three offered descriptions do not cover the field being chosen between (#2591). Each stays a
 * toast of its own, with its own action and Close; the card shows the first until Next is pressed, so one that arrives never takes
 * the place of the one being read.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { waitsForPerson, type Toast } from '../../../ui/toast';

/** How long a toast takes to sink away (`duration-opening`). */
const LEAVE_MS = 150;

/** What was drawn with what is live now: one gone from the store keeps its place, what is new comes last. */
const withLive = (was: readonly Toast[], live: readonly Toast[]): readonly Toast[] => {
  const now = new Map(live.map((toast) => [toast.id, toast]));
  const before = new Set(was.map(({ id }) => id));
  return [
    ...was.map((toast) => now.get(toast.id) ?? toast),
    ...live.filter(({ id }) => !before.has(id)),
  ];
};

interface StandingToasts {
  /** In the order they came: the live ones, and those gone from the store while they sink away. */
  readonly standing: readonly Toast[];
  readonly leaving: readonly Toast[];
}

/**
 * The toasts a stack draws. One that goes is told apart as the stack is drawn, not in an effect after: that drew the stack once
 * without it, so it was out of the page for a moment, then back in, said again and over what had just been free to press (#3167).
 */
export const useStandingToasts = (live: readonly Toast[]): StandingToasts => {
  const [stack, setStack] = useState({ live, standing: live });
  if (stack.live !== live) setStack({ live, standing: withLive(stack.standing, live) });
  const { standing } = stack;
  const leaving = useMemo(
    () => standing.filter((toast) => !live.includes(toast)),
    [standing, live],
  );
  // Each sinking toast's own timer, kept past the next change of the stack: one shown just after another was dismissed (a view
  // renamed as it is made) does not keep that one drawn for good. Cleared only as the stack goes.
  const sinking = useRef(new Map<Toast, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = sinking.current;
    for (const toast of leaving) {
      if (timers.has(toast)) continue;
      const sunk = setTimeout(() => {
        timers.delete(toast);
        setStack((was) => ({ ...was, standing: was.standing.filter((each) => each !== toast) }));
      }, LEAVE_MS);
      timers.set(toast, sunk);
    }
  }, [leaving]);
  useEffect(() => {
    const timers = sinking.current;
    return (): void => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);
  return { standing, leaving };
};

interface ToastCard {
  readonly toast: Toast;
  /** The first of its group, where the card stands. */
  readonly place: Toast;
  /** What keeps the card as the toast in it changes, so that the focus on Next stays. */
  readonly key: string | number;
  /** Where its toast stands in its group, and the way to the next; none for a toast alone. */
  readonly pager: { readonly at: number; readonly of: number; readonly next: () => void } | null;
}

const useToastCards = (toasts: readonly Toast[], gathers: boolean): readonly ToastCard[] => {
  const [picked, setPicked] = useState<ReadonlyMap<string, number>>(new Map());
  return toasts.flatMap((toast): readonly ToastCard[] => {
    const group = gathers ? toast.group : undefined;
    if (group === undefined) return [{ toast, place: toast, key: toast.id, pager: null }];
    const members = toasts.filter((each) => each.group === group);
    if (members[0] !== toast) return [];
    const at = Math.max(
      0,
      members.findIndex((each) => each.id === picked.get(group)),
    );
    const next = members[(at + 1) % members.length] ?? toast;
    const pager =
      members.length === 1
        ? null
        : {
            at: at + 1,
            of: members.length,
            next: (): void => {
              setPicked((was) => new Map(was).set(group, next.id));
            },
          };
    return [{ toast: members[at] ?? toast, place: toast, key: group, pager }];
  });
};

interface Drawn {
  readonly toast: Toast;
  readonly key: string | number;
  /** The way before its action: the card's Next, or the toast's own. */
  readonly first: { readonly label: string; readonly run: () => void } | null;
  /** Gone from the store, sinking away. */
  readonly out: boolean;
}

/**
 * What the stack draws. As they came, those that wait for the person last, at the foot: what comes and goes over them moves
 * none of them, and in a window too low for all it is they that go under its foot until the others have gone, never an Undo or
 * an error.
 */
export const useDrawnToasts = (
  standing: readonly Toast[],
  live: readonly Toast[],
  gathers: boolean,
  nextLabel: (at: number, of: number) => string,
): readonly Drawn[] => {
  const cards = useToastCards(live, gathers);
  const drawn = standing.flatMap((each): readonly Drawn[] => {
    const card = cards.find(({ place }) => place === each);
    if (card === undefined) {
      // Shown by its group's card; one gone from a card that goes on does not sink away beside it.
      const isInCard =
        gathers && each.group !== undefined && live.some((t) => t.group === each.group);
      return isInCard ? [] : [{ toast: each, key: each.id, first: each.firstAction, out: true }];
    }
    const { toast, key, pager } = card;
    const first =
      pager === null
        ? toast.firstAction
        : { label: nextLabel(pager.at, pager.of), run: pager.next };
    return [{ toast, key, first, out: false }];
  });
  return [
    ...drawn.filter(({ toast }) => !waitsForPerson(toast)),
    ...drawn.filter(({ toast }) => waitsForPerson(toast)),
  ];
};
