/**
 * The last owner stays (I-2): one rule, for everything that takes an owner out of a workspace — leaving, being removed,
 * a role changed, access withdrawn or offboarded, an account erased.
 *
 * - **An owner counts when they can sign in** (`accountMaySignIn`). A suspended one cannot invite, change a role or
 *   hand the workspace over, so the last who can does not go while only such owners are left (#2527).
 * - **Suspending an account is not refused by it**: it is the server administrator's, for somebody who has left. The
 *   console says beforehand which workspaces it leaves without an owner, and marks them after (`administration/inventory.ts`).
 * - **Where nobody who can sign in owns the workspace already**, a change is not refused for that: it takes nothing
 *   away. It still keeps one owner who is not erased.
 *
 * The caller holds the workspace's row. The owners are then held by id, as `auth/person-locks.ts` orders them, against
 * a suspension or an erasure at that moment: whoever comes second sees what the first did.
 */
import type { Executor } from '@purlay/db';
import { AppError } from '../../platform/errors';
import { accountMaySignIn } from '../../platform/may-sign-in';

interface OwnerChange {
  readonly leaving: readonly string[];
  /** Who becomes an owner, or stays one, by the same change. */
  readonly joining?: readonly string[];
}

/** Whether the change takes away the last owner who counts. Inside the caller's transaction. */
export const losesItsLastOwner = async (
  executor: Executor,
  workspaceId: string,
  { leaving, joining = [] }: OwnerChange,
): Promise<boolean> => {
  const members = await executor
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .where('role', '=', 'owner')
    .execute();
  const owners = new Set(members.map((member) => member.user_id));
  const gone = new Set(leaving.filter((userId) => !joining.includes(userId)));
  if (![...owners].some((userId) => gone.has(userId))) return false;
  const live = await executor
    .selectFrom('users')
    .select(['id', accountMaySignIn().as('may_sign_in')])
    .where('id', 'in', [...owners, ...joining])
    .where('deleted_at', 'is', null)
    .orderBy('id')
    .forKeyShare()
    .execute();
  const usable = live.filter((person) => person.may_sign_in);
  const counted = usable.some((person) => owners.has(person.id)) ? usable : live;
  return counted.length > 0 && counted.every((person) => gone.has(person.id));
};

/** The refusal of a change that `losesItsLastOwner`; `workspaceIds` where one act touches several. */
export const lastOwner = (workspaceIds?: readonly string[]): AppError =>
  new AppError({
    code: 'LAST_OWNER',
    message:
      'A workspace keeps at least one owner who can sign in: make somebody else an owner first.',
    ...(workspaceIds === undefined ? {} : { details: { workspaceIds: [...workspaceIds] } }),
  });

/** Refuses a change that takes away the last owner who counts. */
export const keepAnOwner = async (
  executor: Executor,
  workspaceId: string,
  change: OwnerChange,
): Promise<void> => {
  if (await losesItsLastOwner(executor, workspaceId, change)) throw lastOwner();
};
