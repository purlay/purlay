/**
 * One value of a card changed by a move to another column of the Board (`lane-move.tsx`): shown at once, sent through the screen's
 * one change, as a List cell's save is (`cell-saves.ts`), and said with Undo once the server takes it, as a move of status or
 * assignee is. A refusal, and a conflict with someone's change since, are the screen's to say, as for those.
 */
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useUndoable } from '../parts/undoable';
import { usePutBack } from '../put-back';
import type { FieldSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';

export type SaidSave = (
  item: SnapshotItem,
  /** What it becomes; `null` where it is that already, or what it was to become is gone since. */
  save: FieldSave | null,
  /** Which value it is: a second change of it takes the first one's toast. */
  what: 'priority' | 'field' | 'label',
  then?: (end: ChangeEnd) => void,
  /** The item as the person saw it when the choices opened: the change is guarded against it. */
  seen?: SnapshotItem,
) => void;

export const useSaidSave = (work: ProjectWork, actions: WorkActions): SaidSave => {
  const undoable = useUndoable();
  const putBack = usePutBack(work.project, actions);
  return (item, save, what, then, seen) => {
    // Nothing to send: the card settles back.
    if (save === null) {
      then?.('refused');
      return;
    }
    const key = itemKeyOf(work.project.key, item.number);
    const said = (end: ChangeEnd): void => {
      then?.(end);
      if (end === 'refused') return;
      undoable.showTaken(
        end,
        { glyph: 'check', message: save.said(key), tag: `${what}:${item.id}` },
        () =>
          putBack({
            item,
            left: save.shown,
            back: { shown: save.back, request: save.sentBack },
          }),
      );
    };
    actions.change(item, save.shown, save.sent, said, undefined, seen);
  };
};
