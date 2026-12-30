/**
 * Who may be given work of a workspace's projects: an item, a project's lead, a person field (D-457). The check takes the
 * first locks of a write (`lock-order.ts`, level 1).
 */
import { membershipReachesModule, type WorkspaceContext } from '../../platform/tenancy';
import { invalid } from './item-row';
import type { ProjectsDb, ProjectsTx } from './schema';

/** This module's id, as a guest's access names the modules it lets them into. */
export const PROJECTS_MODULE = 'projects';

/**
 * Whether the person may be given an item of the workspace now: a member whose account is not erased, or a guest whose access is
 * live and lets them into projects — whoever the guard would let open it (`membershipReachesModule`), so nobody is told of an item they
 * cannot see (D-300).
 */
export const isAssignable = async (
  transaction: ProjectsTx,
  workspaceId: string,
  userId: string,
): Promise<boolean> => (await assignableAmong(transaction, workspaceId, [userId])).has(userId);

/**
 * Whether somebody who is suspended counts. A person who gives an item sees whom they choose, and may choose one who will be back; what
 * nobody looks at as it is made, as an item that repeats is, gives nothing to somebody who cannot sign in (D-521).
 */
type Suspended = 'suspended too' | 'not suspended';

/** Those of these people who may be given an item now, their memberships held for key share or only read. */
const whoMayBeGiven = async (
  executor: ProjectsDb,
  workspaceId: string,
  userIds: readonly string[],
  held: boolean,
  suspended: Suspended,
): Promise<ReadonlySet<string>> => {
  const members = executor
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .select(['workspace_members.user_id', 'users.suspended_at'])
    .where('workspace_members.workspace_id', '=', workspaceId)
    .where('workspace_members.user_id', 'in', userIds)
    // The same people once more: a table never analysed is then read by its key too, and not whole.
    .where('users.id', 'in', userIds)
    .where('users.deleted_at', 'is', null)
    .where(membershipReachesModule(PROJECTS_MODULE))
    .orderBy('workspace_members.user_id');
  const rows = await (held ? members.forKeyShare() : members).execute();
  return new Set(
    rows
      .filter((member) => suspended === 'suspended too' || member.suspended_at === null)
      .map((member) => member.user_id),
  );
};

/**
 * Those of these people who may be given an item (`isAssignable`), in the same two statements however many they are. Serialize the
 * check with assignments and departure cleanup for the same person and workspace: each one's lock is taken in the order of their
 * ids, which PostgreSQL sorts before it evaluates a volatile function. The membership rows' share lock also prevents a removal
 * from racing an assignment.
 */
export const assignableAmong = async (
  transaction: ProjectsTx,
  workspaceId: string,
  userIds: readonly string[],
  suspended: Suspended = 'suspended too',
): Promise<ReadonlySet<string>> => {
  if (userIds.length === 0) return new Set();
  await transaction
    .selectFrom('users')
    .select((builder) =>
      builder
        .fn('pg_advisory_xact_lock', [
          builder.fn('hashtextextended', [
            builder.fn('concat', [
              builder.cast(builder.val(`projects:assignee:${workspaceId}:`), 'text'),
              builder.ref('users.id'),
            ]),
            builder.lit(0),
          ]),
        ])
        .as('lock'),
    )
    .where('users.id', 'in', userIds)
    .orderBy('users.id')
    .execute();
  return await whoMayBeGiven(transaction, workspaceId, userIds, true, suspended);
};

/**
 * Those of these people who get into projects now and may sign in, their memberships and accounts held for key share: who may be told
 * of something of their own, as a reminder (D-522). Without the assignment lock, which is for what gives them something.
 */
export const whoGetsIn = async (
  transaction: ProjectsTx,
  workspaceId: string,
  userIds: readonly string[],
): Promise<ReadonlySet<string>> =>
  await whoMayBeGiven(transaction, workspaceId, userIds, true, 'not suspended');

/**
 * Those of these people who may be given an item as this is read, with no lock: for what names somebody and gives them nothing
 * yet, as a template does (`item-templates.ts`).
 */
export const assignableNow = async (
  executor: ProjectsDb,
  workspaceId: string,
  userIds: readonly string[],
  suspended: Suspended = 'suspended too',
): Promise<ReadonlySet<string>> =>
  userIds.length === 0
    ? new Set()
    : await whoMayBeGiven(executor, workspaceId, userIds, false, suspended);

/** Refuses an assignee who is not among those who may be given an item (`assignableAmong`); nobody is anyone's to give. */
export const requireAssigneeAmong = (
  people: ReadonlySet<string>,
  assigneeId: string | null,
): void => {
  if (assigneeId !== null && !people.has(assigneeId))
    throw invalid('assigneeId', 'Choose a current member of this workspace.');
};

/**
 * A change's assignee and the people its person fields name (D-457), each checked once at level 1 (`lock-order.ts`), in the
 * order of their ids, so two changes naming the same two people take their locks in one order. A refusal names the assignee
 * where it is one, else `fieldValues`. Answers the people checked.
 */
export const requirePeople = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  assigneeId: string | null | undefined,
  named: readonly string[],
): Promise<ReadonlySet<string>> => {
  // An assignee cleared (`null`) is nobody to check.
  const assignee = assigneeId !== undefined && assigneeId !== null ? [assigneeId] : [];
  const people = [...new Set([...assignee, ...named])].toSorted();
  for (const person of people)
    if (!(await isAssignable(transaction, context.workspaceId, person)))
      throw invalid(
        person === assigneeId ? 'assigneeId' : 'fieldValues',
        'Choose a current member of this workspace.',
      );
  return new Set(named);
};
