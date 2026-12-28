/**
 * A status's hard work-in-progress limit (D-396): no write puts one card more into a status that holds as many as its limit,
 * or more. A card is an item whose type holds no others, as the Board draws them: a stage is neither counted nor refused.
 * Asked by every write that gives an item a status it did not have — a make, a change of status or of state, a move from
 * another project — once its place is decided, last before the write itself (`lock-order.ts`).
 */
import { AppError } from '../../platform/errors';
import type { Place } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

export const wipLimitReached = (
  statusId: string,
  limit: number,
  count: number,
  adding: number,
): AppError =>
  new AppError({
    code: 'WIP_LIMIT_REACHED',
    message:
      adding === 1
        ? `This status holds ${String(count)} of its limit of ${String(limit)} items: move one out first, or raise the limit.`
        : `This status holds ${String(count)} of its limit of ${String(limit)} items, and ${String(adding)} would come to it: move some out first, or raise the limit.`,
    details: { statusId, limit, count },
  });

/**
 * Refuses the write when `place` puts a card into a status it was not in (`before`, `null` for a make) whose hard limit is
 * reached. The status's row is held for no key update before it is counted, in a statement of its own so the count sees every
 * write that held it before: two writes into its last free place take turns, and the second finds it full. A soft limit, or
 * none, takes no lock. The limit is read under the key-share lock the place's read of the project's statuses holds
 * (`requireShape`), which a change of the statuses waits for, so it is the limit until this write commits.
 */
export const requireWipRoom = async (
  transaction: ProjectsTx,
  before: Pick<Place, 'status_id'> | null,
  place: Pick<Place, 'status_id' | 'type_id'>,
): Promise<void> => {
  const { status_id: statusId, type_id: typeId } = place;
  if (statusId === null || typeId === null || statusId === before?.status_id) return;
  const type = await transaction
    .selectFrom('project_types')
    .select('contains')
    .where('id', '=', typeId)
    .executeTakeFirst();
  if (type?.contains !== false) return;
  await requireStatusRoom(transaction, statusId, 1);
};

/**
 * The same for `adding` cards that come to one status together (`trash-restore.ts`): all of them fit, or none comes. Its caller
 * holds the statuses against a change as `requireWipRoom`'s does, or the project's row, which a change of them takes first.
 */
export const requireStatusRoom = async (
  transaction: ProjectsTx,
  statusId: string,
  adding: number,
): Promise<void> => {
  const status = await transaction
    .selectFrom('project_statuses')
    .select(['wip_limit', 'wip_mode'])
    .where('id', '=', statusId)
    .executeTakeFirstOrThrow();
  if (status.wip_limit === null || status.wip_mode !== 'hard') return;
  await transaction
    .selectFrom('project_statuses')
    .select('id')
    .where('id', '=', statusId)
    .forNoKeyUpdate()
    .executeTakeFirstOrThrow();
  const held = await transaction
    .selectFrom(liveItems())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('work_items.status_id', '=', statusId)
    .where('project_types.contains', '=', false)
    .executeTakeFirstOrThrow();
  const count = Number(held.count);
  if (count + adding > status.wip_limit)
    throw wipLimitReached(statusId, status.wip_limit, count, adding);
};
