/** The words of a move to another project refused (`item-move-to-project.tsx`). */
import type { ProjectDetail, SnapshotItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import type { Translate } from '../../i18n/types';
import { blockingOf } from './blocking';
import { blockingLeadWords, isContainer, type LinksContext } from './project-work';

/** Whether an open item of the links the screen holds blocks `item`, itself open. */
const isBlocked = (
  project: ProjectDetail,
  item: SnapshotItem,
  context: LinksContext | undefined,
): boolean =>
  context !== undefined &&
  blockingOf(null, context.items, context.links, context.linkedItems, project.key).blockedBy.has(
    item.id,
  );

/**
 * Why a move of `item` to another project was refused. A member is refused the move of an item that holds nothing and is open
 * with something open blocking it (D-378: the say stays where it is), so a `403` on such a one says who may there: its project's
 * lead, an owner or an admin, and with no lead (in no project too) the latter alone. The server's `403` names no reason, so
 * only the links tell which it may be; a `403` on an item nothing blocks, a container's (its gates') and every other refusal
 * are described as any is.
 */
export const moveRefusalWords = (
  t: Translate,
  describe: (failure: unknown) => string,
  failure: unknown,
  project: ProjectDetail,
  item: SnapshotItem,
  context?: LinksContext,
): string =>
  (context === undefined ? null : blockingLeadWords(t, failure, project, item, context)) ??
  (isApiError(failure) &&
  failure.code === 'FORBIDDEN' &&
  !isContainer(project, item) &&
  isBlocked(project, item, context)
    ? t(
        project.leadId === null
          ? 'projects.work.refused.blockedMoveNoLead'
          : 'projects.work.refused.blockedMove',
      )
    : describe(failure));
