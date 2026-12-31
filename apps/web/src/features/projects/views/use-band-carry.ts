/**
 * A card carried by the keys on a Board cut across (D-542), as the pointer carries one: M picks it up, the arrows hold it over the
 * next column or band, a place that takes no such card says why, Enter lets it go and Escape puts it back. Nothing is changed
 * before Enter. The keys are the window's while it is carried, so a change by somebody else that draws the card anew does not end it;
 * the focus or a press anywhere else does.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { BoardElements } from './board-elements';
import type { ProjectWork, WorkActions } from './project-views';
import type { BoardBands } from './use-board-bands';
import type { BoardColumns } from './use-board-columns';
import type { Crossing, Crossings } from './use-crossing';

export interface KeyCarry {
  readonly itemId: string;
  /** The column and the band it is held over. */
  readonly laneId: string;
  readonly fold: string;
  /** The card's height, as tall as its place is shown. */
  readonly height: number;
  /** The chosen cards that go with it, it among them; none when it goes alone. */
  readonly together: readonly SnapshotItem[] | null;
}

export interface BandCarry {
  readonly carry: KeyCarry | null;
  /** The place it is held over; none over its own. */
  readonly crossing: Crossing | null;
  /** Picks a card up; whether there is anywhere to carry it. */
  readonly begin: (item: SnapshotItem) => boolean;
}

export interface BandCarryInput {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly columns: Pick<BoardColumns, 'lanes' | 'laneOf'>;
  readonly bands: BoardBands | null;
  readonly elements: BoardElements;
  readonly crossings: Crossings;
  readonly carriedWith: (itemId: string) => readonly SnapshotItem[] | null;
  readonly onDrop: (item: SnapshotItem, crossing: Crossing, together: KeyCarry['together']) => void;
}

/** The neighbour of `now` in `keys`, or itself at an end. */
const beside = (keys: readonly string[], now: string, by: 1 | -1): string =>
  keys[keys.indexOf(now) + by] ?? now;

const STEPS: Readonly<Record<string, { readonly way: 'lane' | 'band'; readonly by: 1 | -1 }>> = {
  ArrowLeft: { way: 'lane', by: -1 },
  ArrowRight: { way: 'lane', by: 1 },
  ArrowUp: { way: 'band', by: -1 },
  ArrowDown: { way: 'band', by: 1 },
};

/** A key the carrying leaves alone: a chord is the browser's or the app's own, and Tab goes on, the card put back as the focus leaves it. */
const notCarrying = ({ key, metaKey, ctrlKey }: KeyboardEvent): boolean =>
  metaKey || ctrlKey || key === 'Tab';

/**
 * A key left to the browser, the system or a screen reader, but kept from the card, which answers to some of them itself: Alt ↑ ↓
 * would put it in another place, F2 open its title's field and Shift F10 its menu while it is carried.
 */
const keptFromCard = ({ key, altKey }: KeyboardEvent): boolean => altKey || /^F\d+$/.test(key);

/** The window's keys and the end of the carrying, for as long as a card is carried. */
const useWhileCarrying = (
  carrying: boolean,
  cardOf: () => HTMLElement | undefined,
  onKey: (event: KeyboardEvent) => void,
  onLeft: () => void,
): void => {
  const latest = useRef({ cardOf, onKey, onLeft });
  latest.current = { cardOf, onKey, onLeft };
  useEffect(() => {
    if (!carrying) return;
    const keyDown = (event: KeyboardEvent): void => {
      latest.current.onKey(event);
    };
    const elsewhere = (event: Event): void => {
      const card = latest.current.cardOf();
      if (event.type === 'focusin' && event.target instanceof Node && card?.contains(event.target))
        return;
      latest.current.onLeft();
    };
    window.addEventListener('keydown', keyDown, true);
    window.addEventListener('focusin', elsewhere);
    window.addEventListener('pointerdown', elsewhere, true);
    return (): void => {
      window.removeEventListener('keydown', keyDown, true);
      window.removeEventListener('focusin', elsewhere);
      window.removeEventListener('pointerdown', elsewhere, true);
    };
  }, [carrying]);
};

export const useBandCarry = ({
  work,
  actions,
  columns: { lanes, laneOf },
  bands,
  elements: { board, cards, heads },
  crossings: { crossingOf },
  carriedWith,
  onDrop,
}: BandCarryInput): BandCarry => {
  const { t } = useI18n();
  const [held, setHeld] = useState<KeyCarry | null>(null);
  const item = held === null ? undefined : work.items.find((each) => each.id === held.itemId);
  const own = item === undefined ? undefined : bands?.bandOf(item.id)?.line.fold;
  const shown = <Key>(keys: readonly Key[], key: Key, else_: Key): Key =>
    keys.includes(key) ? key : else_;
  const laneIds = lanes.map((lane) => lane.id);
  const folds = bands?.bands.map((band) => band.line.fold) ?? [];
  // Its card gone, or the Board no more cut across, it is carried no longer; a column or a band gone since, it is over its own.
  const carry =
    held === null || item === undefined || own === undefined
      ? null
      : {
          ...held,
          laneId: shown(laneIds, held.laneId, laneOf(item)),
          fold: shown(folds, held.fold, own),
        };
  const over = (at: KeyCarry): Crossing | null =>
    item === undefined ? null : crossingOf(item, at);
  const crossing = carry === null ? null : over(carry);
  const lost = held !== null && carry === null;
  useEffect(() => {
    if (lost) setHeld(null);
  }, [lost]);

  const say = (words: string): void => {
    actions.say?.(words);
  };
  const placeWords = (laneId: string, fold: string): { column: string; group: string } => ({
    column: lanes.find((lane) => lane.id === laneId)?.name ?? '',
    group: bands?.bands.find((band) => band.line.fold === fold)?.line.title ?? '',
  });
  const keyOf = (each: SnapshotItem): string => itemKeyOf(work.project.key, each.number);
  const putBack = (): void => {
    setHeld(null);
    if (item !== undefined) say(t('projects.board.across.putBack', { key: keyOf(item) }));
  };
  const letGo = (): void => {
    if (carry === null || item === undefined) return;
    if (crossing === null) {
      putBack();
      return;
    }
    if (crossing.refusal !== null) {
      say(crossing.refusal.said);
      return;
    }
    setHeld(null);
    onDrop(item, crossing, carry.together);
  };
  const step = (key: string): boolean => {
    const asked = STEPS[key];
    if (asked === undefined || carry === null) return false;
    const next =
      asked.way === 'lane'
        ? { ...carry, laneId: beside(laneIds, carry.laneId, asked.by) }
        : { ...carry, fold: beside(folds, carry.fold, asked.by) };
    setHeld(next);
    const words = placeWords(next.laneId, next.fold);
    const folded =
      bands?.bands.find((band) => band.line.fold === next.fold)?.line.expanded === false;
    say(
      over(next)?.refusal?.said ?? (folded ? words.group : t('projects.board.across.over', words)),
    );
    return true;
  };
  useWhileCarrying(
    carry !== null,
    () => (carry === null ? undefined : cards.current.get(carry.itemId)),
    (event) => {
      if (notCarrying(event)) return;
      event.stopPropagation();
      if (keptFromCard(event)) return;
      event.preventDefault();
      if (step(event.key)) return;
      if (event.repeat) return;
      if (event.key === 'Enter' || event.key === ' ') letGo();
      else if (event.key === 'Escape') {
        putBack();
        if (item !== undefined) actions.view.current?.focusItem(item.id);
      }
    },
    putBack,
  );

  // The place it is held over is brought into sight, a folded band by its head.
  const at = carry === null ? null : `${carry.laneId} ${carry.fold}`;
  const target = useRef(carry);
  target.current = carry;
  useLayoutEffect(() => {
    const now = target.current;
    if (at === null || now === null) return;
    const place =
      board.current?.querySelector('[data-board-landing]') ??
      (now.fold === own ? cards.current.get(now.itemId) : heads.current.get(now.fold));
    place?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [at, own, board, cards, heads]);

  return {
    carry,
    crossing,
    begin: (picked): boolean => {
      const fold = bands?.bandOf(picked.id)?.line.fold;
      if (fold === undefined || !work.rights.edit) return false;
      const laneId = laneOf(picked);
      setHeld({
        itemId: picked.id,
        laneId,
        fold,
        height: cards.current.get(picked.id)?.offsetHeight ?? 0,
        together: carriedWith(picked.id),
      });
      say(t('projects.board.across.carrying', { key: keyOf(picked), ...placeWords(laneId, fold) }));
      return true;
    },
  };
};
