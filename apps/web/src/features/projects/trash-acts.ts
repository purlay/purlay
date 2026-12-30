/**
 * What is done to a deletion in the trash (D-508), said one way wherever it was asked: the Trash page, the Undo of a delete's toast,
 * an item opened by its address. They hold ids alone, so an Undo pressed after the person has left the screen is done and said
 * all the same. One that is no longer in the trash is somebody else's doing meanwhile, and is said as that.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { RestoredWorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { NO_PROJECT_ID, projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { useUndoable } from './parts/undoable';
import { requestDetail, useWorkToast } from './parts/work-toast';
import type { DeleteOutcome } from './delete-outcome';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import {
  purgeOutcomeOf,
  restoreOutcomeOf,
  type Deletion,
  type TrashOutcome,
} from './trash-outcome';

/**
 * Reads again everything that shows the items, once some of them went to the trash, came back or ended: the project, the trash, My
 * work, the counts.
 */
export const useReadItemsAgain = (): (() => Promise<void>) => {
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  return async () => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };
};

/** How an act on a deletion ended, said over the item's name; whether it was done. */
const useEndTrashAct = (): (<Answer>(
  title: string,
  outcome: TrashOutcome<Answer>,
  said: {
    readonly refused: string;
    readonly unsure: string;
    readonly done: (answer: Answer) => void;
  },
) => Promise<boolean>) => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  const readAgain = useReadItemsAgain();
  const { show } = useWorkToast();
  return async (title, outcome, { refused, unsure, done }) => {
    if (outcome.state === 'done') done(outcome.answer);
    else if (outcome.state === 'notThere')
      show({ title, tone: 'error', message: `${refused} ${t('projects.trash.notThere')}` });
    else
      show({
        title,
        tone: 'error',
        message: outcome.state === 'unsure' ? unsure : `${refused} ${describe(outcome.failure)}`,
        ...requestDetail(t, outcome.failure),
      });
    await readAgain();
    return outcome.state === 'done';
  };
};

/** Puts a deletion back whole, and says what is not as it was: its place, and the links that would have closed a circle. */
export const useRestoreDeletion = (): ((deletion: Deletion) => Promise<boolean>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useProjectsApi();
  const { show } = useWorkToast();
  const end = useEndTrashAct();
  const say = ({ item, restored, movedToTop, linksDropped }: RestoredWorkItem): void => {
    const notes = [
      movedToTop ? t('projects.trash.toTop') : null,
      linksDropped === 0 ? null : t('projects.trash.linksDropped', { count: linksDropped }),
    ].filter((note) => note !== null);
    show({
      title: item.title,
      glyph: 'check',
      message:
        restored === 1
          ? t('projects.trash.restored')
          : t('projects.trash.restoredUnder', { count: restored - 1 }),
      ...(notes.length === 0 ? {} : { detail: notes.join(' ') }),
      actionLabel: t('projects.newProject.open'),
      onAction: () => {
        navigate(projectItemHref(workspace.slug, item.projectId ?? NO_PROJECT_ID, item.id));
      },
    });
  };
  return async (deletion) =>
    await end(deletion.title, await restoreOutcomeOf(api, workspace.id, deletion), {
      refused: t('projects.trash.restoreFailed'),
      unsure: t('projects.trash.restoreUnknown'),
      done: say,
    });
};

/**
 * Says what became of a delete (`delete-outcome.ts`), one way wherever it was asked. In the trash: with how many went with it, and
 * Undo, `onBack` running once it is back; a server older than the trash answers nothing to put it back by, and nothing is said.
 * `refusal` is why it was refused, in the words of the place. Asked again, the last answer takes the place of the one before.
 */
export const useSayDeleteOutcome = (): ((
  outcome: DeleteOutcome,
  item: { readonly id: string; readonly title: string },
  refusal: (failure: unknown) => string,
  onBack?: () => void,
) => void) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const restore = useRestoreDeletion();
  return (outcome, { id, title }, refusal, onBack) => {
    const about = { title, tag: `delete:${id}` };
    if (outcome.state === 'already') {
      show({ ...about, glyph: 'trash', message: t('projects.panel.alreadyGone') });
      return;
    }
    if (outcome.state !== 'moved') {
      const { failure } = outcome;
      show({
        ...about,
        tone: 'error',
        message:
          outcome.state === 'unsure'
            ? t('projects.panel.deleteUnknown')
            : `${t('projects.items.deleteFailed')} ${refusal(failure)}`,
        ...requestDetail(t, failure),
      });
      return;
    }
    const { deleted } = outcome;
    if (deleted === null) return;
    undoable.show(
      {
        ...about,
        glyph: 'trash',
        message:
          deleted.subItems === 0
            ? t('projects.trash.moved')
            : t('projects.trash.movedUnder', { count: deleted.subItems }),
      },
      async () => {
        if (await restore({ ...deleted, itemId: id, title })) onBack?.();
        return 'said';
      },
    );
  };
};

/** Deletes a deletion for good, once the person has said so. */
export const usePurgeDeletion = (): ((deletion: Deletion) => Promise<boolean>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const { show } = useWorkToast();
  const end = useEndTrashAct();
  return async (deletion) =>
    await end(deletion.title, await purgeOutcomeOf(api, workspace.id, deletion), {
      refused: t('projects.trash.purgeFailed'),
      unsure: t('projects.trash.purgeUnknown'),
      done: () => {
        show({ title: deletion.title, glyph: 'trash', message: t('projects.trash.purged') });
      },
    });
};
