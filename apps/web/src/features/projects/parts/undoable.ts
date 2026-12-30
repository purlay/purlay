/**
 * What a person changed, said with its Undo, one way for every Projects screen (D-530): the toast's button and Cmd/Ctrl+Z take
 * back the same change, whichever is first, and what was taken back is said. A change that has always been silent, as it is
 * seen where it was made, is kept for the key alone.
 */
import { useCallback, useMemo } from 'react';
import { NOT_SHOWN, useWhileHere, whilePersonHere } from '../../../lib/page-person';
import type { Translate } from '../../../i18n/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspaceIfAny } from '../../shell/workspace';
import type { Taken } from '../conflict';
import { offerUndo, type TakeBack } from './last-changes';
import {
  dismissOffering,
  requestDetail,
  useWorkToast,
  workToastDrawn,
  type WorkToast,
  type WorkToastInput,
} from './work-toast';

type Said = Omit<WorkToastInput, 'actionLabel' | 'onAction'>;

export interface Undoable {
  /** Says a change with its Undo; the toast's id. `what` names it once it is taken back, where the words said do not. */
  readonly show: (said: Said, takeBack: TakeBack, what?: string) => number;
  /** Says how a change that was taken ended: with its Undo, unless somebody else had made it so already. */
  readonly showTaken: (taken: Taken, said: Said, takeBack: TakeBack) => void;
  /**
   * Keeps a change for the key without a toast of its own; `words` say what it was, once it is taken back. Answers with what
   * another toast's Undo of it does; `gone` takes that toast away.
   */
  readonly keep: (words: string, takeBack: TakeBack, gone?: () => void) => () => void;
}

interface By {
  readonly t: Translate;
  readonly show: WorkToast['show'];
  readonly workspaceId: string | null;
}

/** Offers a change's way back; answers with what a press does. */
const offered = (by: By, what: string, takeBack: TakeBack, gone: () => void): (() => void) => {
  const here = whilePersonHere();
  return offerUndo(by.workspaceId, {
    by: takeBack,
    gone,
    run: async (): Promise<void> => {
      if ((await takeBack()) !== 'undone') return;
      // Pressed in another toast away from Projects' screens, which says itself what became of it.
      if (workToastDrawn())
        by.show({ glyph: 'check', tag: 'undone', message: by.t('projects.undone', { what }) });
    },
    // It broke off, and nobody was told: said, and offered again, as it asks first whether there is anything to take back.
    // Only to whoever made the change.
    failed: (failure): void => {
      if (!here()) return;
      const message = by.t('projects.undoFailed', { what });
      offeredInToast(
        by,
        { tone: 'error', message, ...requestDetail(by.t, failure) },
        what,
        takeBack,
      );
    },
  });
};

const offeredInToast = (by: By, said: Said, what: string, takeBack: TakeBack): number => {
  const press = (): void => {
    use();
  };
  const id = by.show({ ...said, actionLabel: by.t('common.undo'), onAction: press });
  const use = offered(by, what, takeBack, () => {
    dismissOffering(id, press);
  });
  return id;
};

const NOTHING = (): void => undefined;

export const useUndoable = (): Undoable => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const workspaceId = useWorkspaceIfAny()?.workspace.id ?? null;
  const by = useMemo(() => ({ t, show, workspaceId }), [t, show, workspaceId]);
  const say = useCallback<Undoable['show']>(
    (said, takeBack, what = said.message) => offeredInToast(by, said, what, takeBack),
    [by],
  );
  const keep = useCallback<Undoable['keep']>(
    (words, takeBack, gone = NOTHING) => offered(by, words, takeBack, gone),
    [by],
  );
  // What was begun by a person who has left is neither said nor kept.
  const sayHere = useWhileHere(say, NOT_SHOWN);
  const keepHere = useWhileHere(keep, NOTHING);
  const showTaken = useCallback<Undoable['showTaken']>(
    (taken, said, takeBack) => {
      if (taken === 'accepted') sayHere(said, takeBack);
      else show(said);
    },
    [sayHere, show],
  );
  return useMemo(
    () => ({ show: sayHere, showTaken, keep: keepHere }),
    [sayHere, showTaken, keepHere],
  );
};
