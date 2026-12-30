/**
 * Items made together taken back together (D-535), by the rule of one (`unmake-item.ts`): each goes to the trash, unless somebody has
 * worked on it since, or it is not where it was made. Those stay, and are named with why.
 */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type ProjectDetail, type SnapshotItem, type WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { whilePersonHere } from '../../lib/page-person';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { sendMany } from './many-items';
import { NO_PROJECT_ID } from './no-project';
import type { UndoEnd } from './parts/last-changes';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { removeFromSnapshot } from './project-store';
import { useProjectsApi } from './projects-api';
import { useReadItemsAgain } from './trash-acts';
import { sinceMade, useItemsNow } from './unmake-item';
import { noneWords, useDescribeRunFailure, useNotDone, type LeftOut } from './views/many-said';

export const useUnmakeList = (): ((made: readonly WorkItem[]) => Promise<UndoEnd>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const client = useQueryClient();
  const api = useProjectsApi();
  const itemsNow = useItemsNow();
  const describe = useDescribeRunFailure();
  const readAgain = useReadItemsAgain();
  const notDoneWords = useNotDone();
  const { show } = useWorkToast();
  return async (made) => {
    const [first] = made;
    if (first === undefined) return 'undone';
    const projectId = first.projectId ?? NO_PROJECT_ID;
    const project = client.getQueryData<ProjectDetail>(keys.project(workspace.id, projectId));
    const nameOf = ({ number, title }: WorkItem): string =>
      project === undefined || number === null ? `“${title}”` : itemKeyOf(project.key, number);
    const tag = `undo:${first.id}`;
    let now: readonly SnapshotItem[];
    try {
      now = await itemsNow(projectId);
    } catch (failure) {
      show({
        tone: 'error',
        tag,
        message: `${t('projects.bulk.noneUndone')}. ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
      return 'said';
    }
    const going: WorkItem[] = [];
    const refused: LeftOut[] = [];
    for (const item of made) {
      const since = sinceMade(now, item.id, made, user.id);
      if (since === 'as-made') going.push(item);
      else {
        const reason = t(since === 'gone' ? 'projects.bulk.gone' : 'projects.bulk.changedSince');
        refused.push({ key: nameOf(item), reason });
      }
    }
    const ends = await sendMany(going, {
      here: whilePersonHere(),
      send: (part) => api.deleteWorkItems(workspace.id, { itemIds: part.map((item) => item.id) }),
    });
    const left: string[] = [];
    const unsure: string[] = [];
    let back = 0;
    let stoppedBy: unknown = null;
    for (const [at, item] of going.entries()) {
      const end = ends[at];
      if (end === undefined) continue;
      if (end.kind === 'done') {
        back += 1;
        removeFromSnapshot(client, workspace.id, projectId, item.id);
      } else if (end.kind === 'refused')
        refused.push({ key: nameOf(item), reason: describe(end.failure) });
      else {
        (end.asked ? unsure : left).push(nameOf(item));
        stoppedBy = end.failure;
      }
    }
    if (back > 0) await readAgain();
    if (back === made.length) return 'undone';
    show({
      tag,
      tone: 'error',
      message:
        back === 0
          ? t(noneWords('undo', { isUnsure: unsure.length > 0, failure: stoppedBy }))
          : t('projects.lines.takenBack', { count: back }),
      ...notDoneWords('undo', {
        refused,
        left,
        unsure,
        stopped: describe(stoppedBy),
        ledBy: back === 0 ? stoppedBy : null,
      }),
    });
    return 'said';
  };
};
