/**
 * How the Board hides and shows its columns in the view (D-464): what a column's menu, the hidden columns' menu and the board's
 * empty place write, said politely, and where the focus goes once the columns are drawn anew, the others sliding into place.
 *
 * - **Keys are written for the grouping on screen.** A hide or a show writes the hidden keys that name a column the grouping
 *   can draw (`groupingLaneKeys`), so a key of a status removed since or of the other grouping is pruned at the next write and
 *   the cap stays honest. At the cap a hide is refused with its reason, never a key dropped to make room.
 * - **The focus is put on purpose.** Hiding a column takes its menu's button away: the focus goes to the hidden columns'
 *   button, where the column now is. Showing one puts it on that column's menu (or its strip, folded); one that does not come
 *   back (empty, with empty ones hidden) leaves it on the hidden columns' button, or the first column.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { SAVED_VIEW_HIDDEN_LANES_MAX } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { groupingLaneKeys, type BoardGrouping, type BoardLane } from './board-lanes';
import type { ProjectWork, WorkActions } from './project-views';
import { lanesOf } from './view-state';

/** A change written, waiting for the view to say it: the boxes the columns stood in, and where the focus goes after. */
interface Pending {
  readonly boxes: Boxes;
  /** Whether the view now says what was written. */
  readonly done: () => boolean;
  /**
   * The column to focus (its menu, or its strip), else the hidden columns' button, else the first column, else, none left,
   * the board's empty place's button.
   */
  readonly focusLane: string | null;
}

export interface LanesChange {
  /** The columns hidden by key that the grouping draws, in its order: the hidden columns' menu. */
  readonly hidden: readonly BoardLane[];
  /** Why a column cannot be hidden now (the view hides as many as it may); `undefined` while it can. */
  readonly hideRefused: string | undefined;
  readonly hide: (lane: BoardLane) => void;
  readonly show: (lane: BoardLane) => void;
  /** Every column hidden by key shown again; the empty ones stay as the view says. */
  readonly showHidden: () => void;
  /** The whole clause cleared: every column, the empty ones too (the board's place with none left). */
  readonly showEverything: () => void;
  /** The hidden columns' button, where the focus goes when a column is hidden. */
  readonly control: React.RefObject<HTMLButtonElement | null>;
  /** The board's empty place's button, where the focus goes when the last column drawn is hidden. */
  readonly noLanes: React.RefObject<HTMLButtonElement | null>;
  /** A menu's choice runs once the menu has gone (`onCloseAutoFocus`), so the focus it puts is not taken back. */
  readonly asked: React.RefObject<(() => void) | null>;
  readonly onMenuClosed: (event: Event) => void;
}

/** What stands for a column to the keys: its strip, folded, else its menu's button. */
const focusTarget = (column: HTMLElement | undefined): HTMLElement | null =>
  column === undefined
    ? null
    : column.matches('[data-board-strip]')
      ? column
      : column.querySelector<HTMLElement>('[data-column-menu]');

export const useLanesChange = ({
  work,
  actions,
  grouping,
  allLanes,
  hiddenKeys,
  emptyHidden,
  columnElements,
  reduced,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly grouping: BoardGrouping;
  /** Every column of the grouping, before the view leaves any out. */
  readonly allLanes: readonly BoardLane[];
  readonly hiddenKeys: ReadonlySet<string>;
  readonly emptyHidden: boolean;
  /** The columns' outer elements by key, as drawn. */
  readonly columnElements: React.RefObject<Map<string, HTMLElement>>;
  readonly reduced: boolean;
}): LanesChange => {
  const { t } = useI18n();
  const keys = useMemo(
    () =>
      groupingLaneKeys({
        grouping,
        statuses: work.project.statuses,
        members: work.members,
        items: work.allItems ?? work.items,
      }),
    [grouping, work.project.statuses, work.members, work.allItems, work.items],
  );
  // The keys a write keeps: the grouping's own, so what it writes never passes the cap with keys that draw nothing.
  const kept = useMemo(() => [...hiddenKeys].filter((key) => keys.has(key)), [hiddenKeys, keys]);
  const hidden = useMemo(
    () => allLanes.filter((lane) => hiddenKeys.has(lane.id)),
    [allLanes, hiddenKeys],
  );
  const control = useRef<HTMLButtonElement | null>(null);
  const noLanes = useRef<HTMLButtonElement | null>(null);
  const asked = useRef<(() => void) | null>(null);
  const pending = useRef<Pending | null>(null);
  // The latest view, for a `done` asked after the render that wrote it.
  const latest = useRef({ hiddenKeys, emptyHidden });
  latest.current = { hiddenKeys, emptyHidden };

  useLayoutEffect(() => {
    const waiting = pending.current;
    if (waiting?.done() !== true) return;
    pending.current = null;
    playFlip(
      new Map([...waiting.boxes].filter(([element]) => element.isConnected)),
      layoutMotion(reduced),
    );
    const target =
      (waiting.focusLane === null
        ? null
        : focusTarget(columnElements.current.get(waiting.focusLane))) ??
      control.current ??
      focusTarget(columnElements.current.values().next().value) ??
      noLanes.current;
    focusOnArrival(target, { preventScroll: true });
    target?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduced ? 'instant' : 'smooth',
    });
  });

  const write = (
    next: readonly string[] | null,
    words: string,
    done: () => boolean,
    focusLane: string | null,
  ): void => {
    if (actions.lanesBy === undefined) return;
    pending.current = { boxes: captureBoxes(columnElements.current.values()), done, focusLane };
    actions.lanesBy(next === null ? undefined : lanesOf(next, emptyHidden).lanes, words);
  };

  return {
    hidden,
    hideRefused:
      kept.length < SAVED_VIEW_HIDDEN_LANES_MAX
        ? undefined
        : t('projects.board.hideFull', { count: SAVED_VIEW_HIDDEN_LANES_MAX }),
    hide: (lane): void => {
      if (kept.length >= SAVED_VIEW_HIDDEN_LANES_MAX) return;
      write(
        [...kept, lane.id],
        t('projects.board.hiddenSaid', { status: lane.name }),
        () => latest.current.hiddenKeys.has(lane.id),
        null,
      );
    },
    show: (lane): void => {
      write(
        kept.filter((key) => key !== lane.id),
        t('projects.board.shownSaid', { status: lane.name }),
        () => !latest.current.hiddenKeys.has(lane.id),
        lane.id,
      );
    },
    showHidden: (): void => {
      write(
        [],
        t('projects.board.allShownSaid'),
        () => latest.current.hiddenKeys.size === 0,
        hidden[0]?.id ?? null,
      );
    },
    showEverything: (): void => {
      write(
        null,
        t('projects.board.allShownSaid'),
        () => latest.current.hiddenKeys.size === 0 && !latest.current.emptyHidden,
        null,
      );
    },
    control,
    noLanes,
    asked,
    onMenuClosed: (event): void => {
      const run = asked.current;
      if (run === null) return;
      asked.current = null;
      event.preventDefault();
      run();
    },
  };
};
