/**
 * An item's status changed, said one way wherever it was changed (design §6.34, G1.9): from the List's pill or a number key on
 * its row, a card's drag, menu or key, the panel's pill. Once the server has taken it a toast says "Moved *key* to *status*" with
 * Undo, which puts back the status it left; a refused change is said only as the refusal (G0 M3). One toast an item: a later
 * move takes the earlier one's place, so no Undo says one move and takes back two (G0a B3).
 */
import { useRef } from 'react';
import { itemKeyOf, type ProjectStatus, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useUndoable } from './parts/undoable';
import { useWorkToast } from './parts/work-toast';
import { usePutBack } from './put-back';
import { useDoneMoment, type DoneMomentPlace } from './views/use-done-moment';
import type {
  ChangeEnd,
  ItemChange,
  ProjectWork,
  SaidByView,
  WorkActions,
} from './views/project-views';

export type StatusMove = (
  item: SnapshotItem,
  to: ProjectStatus,
  then?: (end: ChangeEnd) => void,
  /** The item as it was when the person opened the menu (a List cell's, #1980): the move is guarded against it. */
  seen?: SnapshotItem,
  /** What the view that asked says itself: the List's conflict under the cell (spec §7.4). */
  byView?: SaidByView,
) => void;

/**
 * `change` is how the asking place sends its changes, where it is not the screen's (the panel says a refusal in itself); the Undo
 * always goes through the screen's.
 */
export const useStatusMove = (
  /** `null` until the project is read: no status is set before. */
  work: ProjectWork | null,
  actions: WorkActions,
  change: ItemChange = actions.change,
  /** Where the asking place draws an item, for the moment that marks work made done there (D-468); none plays without it. */
  placeOf?: DoneMomentPlace,
): StatusMove => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const putBack = usePutBack(work?.project, actions);
  const latest = useRef(work);
  latest.current = work;
  const done = useDoneMoment(work, placeOf);
  return (item, to, then, seen, byView) => {
    const now = latest.current;
    if (now === null) return;
    const was = now.project.statuses.find((status) => status.id === item.statusId);
    const key = itemKeyOf(now.project.key, item.number);
    const said = (end: ChangeEnd): void => {
      then?.(end);
      if (end === 'refused') {
        done.forget(item.id);
        return;
      }
      const moved = {
        glyph: 'check',
        message: t('projects.board.movedTo', { key, status: to.name }),
        tag: `move:${item.id}`,
      } as const;
      if (was === undefined) {
        show(moved);
        return;
      }
      undoable.showTaken(end, moved, () =>
        putBack({
          item,
          left: { statusId: to.id },
          back: { shown: { statusId: was.id, state: was.category }, request: { status: was.id } },
        }),
      );
    };
    done.ask(item, to);
    change(item, { statusId: to.id, state: to.category }, { status: to.id }, said, byView, seen);
  };
};
