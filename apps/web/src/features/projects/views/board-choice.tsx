/**
 * Choosing many cards on the Board (D-416), by the List's one rule for chosen rows (`parts/row-choice.ts`), with the List's bar:
 *
 * - **The pointer**: ⌘ or Ctrl with a click chooses a card or lets it go; Shift with a click chooses every card from the last one
 *   chosen to it, in its column (an anchor in another column chooses it alone). A plain click opens the card, as it always did. A
 *   card's box, drawn in its key line under the pointer and on every card while any is chosen, chooses it as a click does.
 * - **The keys**, on a focused card: Space chooses it (Shift+Space a range), Shift+↑/↓ grows the range down its column, Ctrl or
 *   ⌘ A chooses its column's cards, Escape lets them go.
 * - **A phone** holds a card to choose it (D-415's hold, `row-hold.ts`); while any is chosen a tap chooses another or lets it go.
 * - **What is chosen is what is drawn**: a card filtered away, moved out, or in a folded column is not acted on.
 * - **A drag of a chosen card carries every chosen card** (`carriedWith`); the Board sends them as the bar does.
 *
 * Only one who may change items chooses them: only they have the bar.
 */
import { useMemo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { movementClass } from '../../../ui/motion';
import { useRowChoice } from '../parts/row-choice';
import { WorkGlyph } from '../parts/work-glyph';
import type { BoardLane } from './board-lanes';
import { stepAcross, type Crossing } from './use-crossing';
import type { ChangeChosen } from './bulk-changes';
import { knownPeople } from '../projects-api';
import type { ProjectWork } from './project-views';
import { useRowHold, type RowHold } from './row-hold';
import { chooseBoxClasses } from './row-look';

const NO_CARDS: readonly SnapshotItem[] = [];
const NO_CHOICE: ReadonlySet<string> = new Set();

export interface BoardChoice {
  /** The chosen cards among those drawn. */
  readonly selected: ReadonlySet<string>;
  /** Cards are chosen and the person may change them: the bar is up, and a phone's tap chooses. */
  readonly choosing: boolean;
  /** One card chosen or let go; with `range`, every card from the anchor to it in its column. */
  readonly choose: (cardId: string, range?: boolean) => void;
  readonly clear: () => void;
  /** These cards let go, the rest kept: those a change was made to, where it could not be made to all. */
  readonly letGo: (cardIds: Iterable<string>) => void;
  /** The phone's hold, for the card's pointer handlers. */
  readonly hold: RowHold;
  /** A click on a card: whether it chose (or ended a hold), and so is not the card's opening. */
  readonly click: (event: React.MouseEvent, cardId: string) => boolean;
  /** A key on a focused card: whether it was a choosing key, taken. `focus` moves the focus to a card of the range. */
  readonly key: (
    event: React.KeyboardEvent,
    cardId: string,
    focus: (cardId: string) => void,
  ) => boolean;
  /** What a drag of `cardId` carries: every chosen card drawn, in the Board's order, when it is one of two or more; else none. */
  readonly carriedWith: (cardId: string) => readonly SnapshotItem[] | null;
}

/**
 * The Board's chosen cards. `drawn` is the cards of each open column, in its order; `edit` whether the person may change items;
 * `phone` whether the window is a phone's, where a hold chooses.
 */
export const useBoardChoice = ({
  drawn,
  edit,
  phone,
}: {
  readonly drawn: readonly (readonly SnapshotItem[])[];
  readonly edit: boolean;
  readonly phone: boolean;
}): BoardChoice => {
  // Each drawn card's column: what a range runs through and what Ctrl or ⌘ A chooses.
  const columnOf = useMemo(() => {
    const by = new Map<string, readonly SnapshotItem[]>();
    for (const column of drawn) for (const card of column) by.set(card.id, column);
    return by;
  }, [drawn]);
  const idsOf = (cardId: string): readonly string[] =>
    (columnOf.get(cardId) ?? NO_CARDS).map((card) => card.id);
  const { chosen, choose, extend, chooseOnly, clear, letGo } = useRowChoice(idsOf);
  // Only one who may change items has chosen cards: rights lost while choosing take the marks with the bar.
  const selected = useMemo(
    () =>
      chosen.size === 0 || !edit
        ? NO_CHOICE
        : new Set([...chosen].filter((id) => columnOf.has(id))),
    [chosen, columnOf, edit],
  );
  const choosing = edit && selected.size > 0;
  // A card that left the Board under the finger (moved or removed by someone else) is not chosen when the half second ends.
  const hold = useRowHold(phone && edit, (cardId) => {
    if (columnOf.has(cardId)) choose(cardId);
  });

  const click = (event: React.MouseEvent, cardId: string): boolean => {
    if (hold.consumeClick()) return true;
    if (!edit || event.altKey) return false;
    if (event.metaKey || event.ctrlKey) choose(cardId);
    else if (event.shiftKey) choose(cardId, true);
    else if (phone && choosing) choose(cardId);
    else return false;
    return true;
  };

  const key = (
    event: React.KeyboardEvent,
    cardId: string,
    focus: (cardId: string) => void,
  ): boolean => {
    if (!edit || event.altKey || event.nativeEvent.isComposing) return false;
    const modified = event.metaKey || event.ctrlKey;
    if (event.key === ' ' && !modified) choose(cardId, event.shiftKey);
    else if (modified && !event.shiftKey && event.key.toLowerCase() === 'a')
      chooseOnly(idsOf(cardId));
    else if (event.key === 'Escape' && !modified && !event.shiftKey && selected.size > 0) clear();
    else if (
      event.shiftKey &&
      !modified &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      const column = idsOf(cardId);
      const to = column[column.indexOf(cardId) + (event.key === 'ArrowUp' ? -1 : 1)];
      // At the column's end the range stays as it is, and the focus with it.
      if (to !== undefined) {
        extend(cardId, to);
        focus(to);
      }
    } else return false;
    event.preventDefault();
    return true;
  };

  const carriedWith = (cardId: string): readonly SnapshotItem[] | null =>
    selected.size < 2 || !selected.has(cardId)
      ? null
      : drawn.flatMap((column) => column.filter((card) => selected.has(card.id)));

  return { selected, choosing, choose, clear, letGo, hold, click, key, carriedWith };
};

/**
 * A card's box, over the glyph in its key line: ticked while the card is chosen, empty on every card while any is, and under the
 * pointer otherwise (at a desk; a phone holds a card instead). Out of sight at rest, a screen reader still reaches it.
 */
export const CardChooseBox = ({
  title,
  chosen,
  choosing,
  reduced,
  onChoose,
}: {
  readonly title: string;
  readonly chosen: boolean;
  readonly choosing: boolean;
  readonly reduced: boolean;
  readonly onChoose: (range: boolean) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const shown = chosen || choosing;
  return (
    <span
      data-card-choose={shown ? 'shown' : 'rest'}
      className={cn(
        'absolute inset-0 grid place-items-center transition-opacity duration-hover ease-standard',
        shown
          ? 'opacity-100'
          : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 max-phone:group-hover:pointer-events-none max-phone:group-hover:opacity-0',
      )}
    >
      <button
        type="button"
        role="checkbox"
        // Not a stop of its own: the card is the Board's one stop, and Space on it is the box's key.
        tabIndex={-1}
        aria-checked={chosen}
        aria-label={t('projects.list.select', { title })}
        onClick={(event) => {
          event.stopPropagation();
          onChoose(event.shiftKey);
        }}
        className={chooseBoxClasses(chosen)}
      >
        {chosen ? (
          <WorkGlyph name="check" size="xs" className={movementClass('mark-settle', reduced)} />
        ) : null}
      </button>
    </span>
  );
};

/** What is said of so many cards moved to a column. */
const movedWords = (t: Translate, to: BoardLane): ((count: number) => string) => {
  switch (to.kind) {
    case 'status':
      return (count) => t('projects.bulk.moved', { count, status: to.name });
    case 'priority':
      return (count) =>
        to.id === 'none'
          ? t('projects.bulk.unprioritized', { count })
          : t('projects.bulk.prioritized', { count, priority: to.name });
    case 'label':
      return (count) =>
        to.label === null
          ? t('projects.bulk.unlabelled', { count })
          : t('projects.bulk.labelled', { count, label: to.name });
    case 'option':
      return (count) =>
        to.option === null
          ? t('projects.bulk.fieldCleared', { count, field: to.field.name })
          : t('projects.bulk.fieldSet', { count, field: to.field.name, value: to.name });
    case 'person':
      return (count) =>
        to.assigneeId === null
          ? t('projects.bulk.unassigned', { count })
          : t('projects.bulk.assigned', { count, name: to.name });
  }
};

/** Where many cards are carried: a column, a band (D-542), or both. */
export type CarriedTo = Pick<Crossing, 'lane' | 'band'>;

/**
 * Chosen cards carried to a column together: each to its status, given to its person (nobody for Nobody's column), given its
 * priority, its label or its field's option, and what the band stands for on a Board cut across, as one change of many, sent at the
 * server's pace and said once with one Undo, as the bar's Status and Assignee are (`bulk-changes.ts`).
 */
export const useCarryMany = (
  work: ProjectWork,
  bulk: ChangeChosen,
): ((cards: readonly SnapshotItem[], to: CarriedTo) => void) => {
  const { t, locale } = useI18n();
  return (cards, { lane, band }) => {
    const people = knownPeople(work.members, work.project.people) ?? [];
    const words =
      band === null
        ? lane === null
          ? null
          : movedWords(t, lane)
        : (count: number): string =>
            lane === null
              ? t('projects.board.across.bulkMovedTo', { count, group: band.title })
              : t('projects.board.across.bulkMovedBoth', {
                  count,
                  column: lane.name,
                  group: band.title,
                });
    if (words !== null)
      void bulk(cards, stepAcross({ t, locale, work, people }, { lane, band }), words);
  };
};

/**
 * Behind the card under the pointer, while it carries others: two cards' edges stacked under it, and how many go on a badge at
 * its corner, so the drag says it moves more than one before it lands.
 */
export const CarriedStack = ({ count }: { readonly count: number }): React.JSX.Element => (
  <>
    <span
      aria-hidden="true"
      className="absolute inset-0 translate-x-2 translate-y-2 rounded-2 bg-table-surface shadow-work-card ring-1 ring-edge-container"
    />
    <span
      aria-hidden="true"
      className="absolute inset-0 translate-x-1 translate-y-1 rounded-2 bg-table-surface shadow-work-card ring-1 ring-edge-container"
    />
    <span
      aria-hidden="true"
      data-carried-count=""
      className="absolute -top-2 -right-2 z-raised inline-grid h-5 min-w-5 place-items-center rounded-pill bg-accent px-1 text-fine font-semibold text-on-accent tabular-nums"
    >
      {count}
    </span>
  </>
);
