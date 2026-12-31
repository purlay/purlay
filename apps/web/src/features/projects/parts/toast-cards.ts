/**
 * The cards a stack of Projects toasts draws (`work-toast.tsx`): one a toast, but on a narrow window those of one group share one,
 * with a way on to the next, so that three offered descriptions do not cover the field being chosen between (#2591). Each stays a
 * toast of its own, with its own action and Close; the card shows the first until Next is pressed, so one that arrives never takes
 * the place of the one being read.
 */
import { useState } from 'react';
import { waitsForPerson, type Toast } from '../../../ui/toast';

interface ToastCard {
  readonly toast: Toast;
  /** What keeps the card as the toast in it changes, so that the focus on Next stays. */
  readonly key: string | number;
  /** Where its toast stands in its group, and the way to the next; none for a toast alone. */
  readonly pager: { readonly at: number; readonly of: number; readonly next: () => void } | null;
}

const useToastCards = (toasts: readonly Toast[], gathers: boolean): readonly ToastCard[] => {
  const [picked, setPicked] = useState<ReadonlyMap<string, number>>(new Map());
  return toasts.flatMap((toast): readonly ToastCard[] => {
    const group = gathers ? toast.group : undefined;
    if (group === undefined) return [{ toast, key: toast.id, pager: null }];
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
    return [{ toast: members[at] ?? toast, key: group, pager }];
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
  live: readonly Toast[],
  leaving: readonly Toast[],
  gathers: boolean,
  nextLabel: (at: number, of: number) => string,
): readonly Drawn[] => {
  const cards = useToastCards(live, gathers);
  // One gone from a card that goes on does not sink away beside it.
  const sunk = leaving.filter(
    ({ group }) => !gathers || group === undefined || !live.some((each) => each.group === group),
  );
  const drawn: readonly Drawn[] = [
    ...sunk.map((toast) => ({ toast, key: toast.id, first: toast.firstAction, out: true })),
    ...cards.map(({ toast, key, pager }) => ({
      toast,
      key,
      first:
        pager === null
          ? toast.firstAction
          : { label: nextLabel(pager.at, pager.of), run: pager.next },
      out: false,
    })),
  ];
  return [
    ...drawn.filter(({ toast }) => !waitsForPerson(toast)),
    ...drawn.filter(({ toast }) => waitsForPerson(toast)),
  ];
};
