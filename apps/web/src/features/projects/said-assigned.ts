/**
 * An item given to somebody else, said with its Undo (r3 S4, D-530), whichever way it was given. Taken from someone no longer in the
 * workspace it has none: the server gives work to no former member, so an Undo would only be refused, and the toast says why.
 */
import { useRef } from 'react';
import type { SnapshotItem, WorkspaceMember } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { Taken } from './conflict';
import { useUndoable } from './parts/undoable';
import { useWorkToast } from './parts/work-toast';
import { usePutBack } from './put-back';
import type { ProjectWork, WorkActions } from './views/project-views';

/** Whether an item can be given back to whom it had: nobody, or somebody who is still a member. */
export const mayGiveBack = (was: string | null, members: readonly WorkspaceMember[]): boolean =>
  was === null || members.some((member) => member.user.id === was);

export const useSaidAssigned = (
  work: ProjectWork | null,
  actions: WorkActions,
): ((taken: Taken, item: SnapshotItem, assigneeId: string | null, message: string) => void) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const putBack = usePutBack(work?.project, actions);
  // The members as they are when the server has taken it.
  const latest = useRef(work);
  latest.current = work;
  return (taken, item, assigneeId, message) => {
    const was = item.assigneeId;
    const said = { glyph: 'check', message, tag: `assign:${item.id}` } as const;
    if (taken === 'accepted' && !mayGiveBack(was, latest.current?.members ?? [])) {
      show({ ...said, detail: t('projects.board.noUndoFormer') });
      return;
    }
    const back = { assigneeId: was };
    undoable.showTaken(taken, said, () =>
      putBack({ item, left: { assigneeId }, back: { shown: back, request: back } }),
    );
  };
};
