/**
 * An item just made taken back (D-530): put in the trash with what was made under it, from where it can still be restored. One
 * somebody has worked on since, or put an item under, is theirs as well by now: it stays, and the toast says why.
 */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type ProjectDetail, type SnapshotItem, type WorkItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { deleteOutcomeOf } from './delete-outcome';
import { NO_PROJECT_ID, noProjectServer } from './no-project';
import { projectServer } from './optimistic-change';
import type { UndoEnd } from './parts/last-changes';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { removeFromSnapshot } from './project-store';
import { branchOf } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { useReadItemsAgain } from './trash-acts';

/** How long the server is waited for before nothing is deleted. */
const ASKED_FOR_MS = 10_000;

/** What has become of an item made: gone, worked on by somebody else, commented on or put an item under, or as it was made. */
export const sinceMade = (
  now: readonly SnapshotItem[],
  topId: string,
  made: readonly WorkItem[],
  viewerId: string,
): 'gone' | 'touched' | 'as-made' => {
  const branchIds = branchOf(now, topId);
  const branch = now.filter((each) => branchIds.has(each.id));
  if (!branch.some((each) => each.id === topId)) return 'gone';
  // Its first instant, not the one the answer says: an answer asked for again may be of an item somebody has changed by then.
  const madeAt = new Map(made.map((each) => [each.id, each.createdAt] as const));
  const touched = branch.some(
    (each) =>
      !madeAt.has(each.id) ||
      each.commentCount > 0 ||
      (each.updatedAt !== madeAt.get(each.id) && each.updatedBy !== viewerId),
  );
  return touched ? 'touched' : 'as-made';
};

/**
 * A project's items as the server has them. Asked of it and not of the cache: a read it could not answer, or a project let go of
 * here, would pass for one nobody has touched, and what somebody did in it since would go with it.
 */
export const useItemsNow = (): ((projectId: string) => Promise<readonly SnapshotItem[]>) => {
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  return async (projectId) => {
    const server = projectId === NO_PROJECT_ID ? noProjectServer : projectServer;
    const signal = AbortSignal.timeout(ASKED_FOR_MS);
    return await server(api, workspace.id, projectId).readAll(signal);
  };
};

export const useUnmake = (
  project: ProjectDetail | undefined,
): ((top: WorkItem, made: readonly WorkItem[]) => Promise<UndoEnd>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const client = useQueryClient();
  const api = useProjectsApi();
  const itemsNow = useItemsNow();
  const describe = useDescribeWorkFailure();
  const readAgain = useReadItemsAgain();
  const { show } = useWorkToast();
  return async (top, made) => {
    const projectId = top.projectId ?? NO_PROJECT_ID;
    const notBack = (reason: string, failure?: unknown): UndoEnd => {
      show({
        tone: 'error',
        tag: `undo:${top.id}`,
        message: t('projects.work.notPutBack', {
          item:
            project === undefined || top.number === null
              ? top.title
              : itemKeyOf(project.key, top.number),
          reason,
        }),
        ...requestDetail(t, failure),
      });
      return 'said';
    };
    let now: readonly SnapshotItem[];
    try {
      now = await itemsNow(projectId);
    } catch (failure) {
      return notBack(describe(failure), failure);
    }
    const since = sinceMade(now, top.id, made, user.id);
    if (since === 'gone') return notBack(t('projects.bulk.gone'));
    if (since === 'touched') return notBack(t('projects.bulk.changedSince'));
    const outcome = await deleteOutcomeOf(api, workspace.id, top.id);
    if (outcome.state === 'refused' || outcome.state === 'unsure')
      return notBack(
        outcome.state === 'unsure' ? t('projects.panel.deleteUnknown') : describe(outcome.failure),
        outcome.failure,
      );
    for (const each of made) removeFromSnapshot(client, workspace.id, projectId, each.id);
    await readAgain();
    return 'undone';
  };
};
