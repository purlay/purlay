/**
 * Who a page of the policy's preview is about: the members of a workspace in the order of their ids, each with every session of
 * theirs that stands, or with none; or, of a delivery's cohort, the sessions it names and whose they are.
 *
 * Everything is found by its key, from the people or the sessions the page answers, whatever the statistics know of the tables
 * (#2848). Where nobody has counted them, as after a restore, the planner takes a workspace for a few dozen people, reads all of
 * them and every session for each: so the members are walked one at a time through their key, which no belief about their number
 * turns into a read of all of them.
 */
import { sql, type Executor, type RawBuilder } from '@purlay/db';
import { openWorkspace } from './workspace-standing';

export interface WorkspacePolicyPreviewCursor {
  readonly userId: string;
  readonly sessionId: string | null;
}
export interface WorkspacePolicyAnchorRead {
  readonly workspaceId: string;
  readonly now: Date;
  /** How many rows the page holds; one more is read to say whether another page follows. */
  readonly limit: number;
  readonly after?: WorkspacePolicyPreviewCursor;
  /** Exact durable native candidates for a delivery cohort; absent for administrative previews. */
  readonly sessionIds?: readonly string[];
}
interface WorkspacePolicyAnchor {
  readonly userId: string;
  readonly displayName: string;
  readonly accessKind: string;
  readonly guestSince: Date | null;
  readonly guestExpiresAt: Date | null;
  readonly epoch: string;
  readonly sessionId: string | null;
}

const NO_ID = '00000000-0000-0000-0000-000000000000';

/** The one row of the person `userId`, if they stand in the workspace now. */
const memberStanding = (
  { workspaceId, now }: WorkspacePolicyAnchorRead,
  userId: RawBuilder<string>,
): RawBuilder<unknown> => sql`
  select workspace_members.user_id, users.display_name, workspace_members.access_kind,
    workspace_members.guest_since, workspace_members.guest_expires_at
  from workspace_members cross join users
  where workspace_members.workspace_id = ${workspaceId}
    and workspace_members.user_id = ${userId}
    and users.id = ${userId}
    and users.deleted_at is null
    and (workspace_members.access_kind = 'member' or (
      workspace_members.access_kind = 'guest' and workspace_members.guest_since <= ${now}
      and (workspace_members.guest_expires_at is null or workspace_members.guest_expires_at > ${now})
    ))
  offset 0`;

/** Whether the session row `held` stands for this workspace now. */
const sessionStanding = ({
  workspaceId,
  now,
}: WorkspacePolicyAnchorRead): RawBuilder<boolean> => sql<boolean>`
  sessions.expires_at > ${now} and sessions.revoked_at is null
  and (sessions.company_workspace_id is null or sessions.company_workspace_id = ${workspaceId})`;

/** The first standing member past `userId`, by the key of the membership. */
const nextMember = (
  input: WorkspacePolicyAnchorRead,
  past: RawBuilder<boolean>,
): RawBuilder<unknown> => sql`
  select place.user_id from workspace_members as place
  cross join lateral (${memberStanding(input, sql.ref<string>('place.user_id'))}) as standing
  where place.workspace_id = ${input.workspaceId} and ${past}
  order by place.user_id limit 1`;

/**
 * As many members as the page can come to: each gives a row at least, but the one the cursor stands on, whose rows may all be
 * behind it.
 */
const membersOfPage = (input: WorkspacePolicyAnchorRead): RawBuilder<unknown> => {
  const first = sql<boolean>`place.user_id >= ${input.after?.userId ?? NO_ID}::uuid`;
  return sql`
    with recursive walked(user_id, step) as (
      (select found.user_id, 1 from (${nextMember(input, first)}) as found)
      union all
      select found.user_id, walked.step + 1 from walked
      cross join lateral (${nextMember(input, sql<boolean>`place.user_id > walked.user_id`)}) as found
      where walked.step < ${input.limit + 2}::int
    )`;
};

export const readWorkspacePolicyAnchors = async (
  executor: Executor,
  input: WorkspacePolicyAnchorRead,
): Promise<readonly WorkspacePolicyAnchor[]> => {
  const { workspaceId, after, sessionIds } = input;
  const behind =
    after === undefined
      ? sql<boolean>`true`
      : sql<boolean>`(member.user_id, coalesce(held.id, ${NO_ID}::uuid))
          > (${after.userId}::uuid, ${after.sessionId ?? NO_ID}::uuid)`;
  const of = (userId: string): RawBuilder<unknown> =>
    sql`cross join lateral (${memberStanding(input, sql.ref<string>(userId))}) as member`;
  // The rows are fetched by the key asked for and judged after: judged inside, an expiry index, which holds every session
  // there is, looks as cheap as the key.
  const standingAmong = (by: RawBuilder<boolean>): RawBuilder<unknown> => sql`
    select sessions.id, sessions.user_id
    from (select * from sessions as named where ${by} offset 0) as sessions
    where ${sessionStanding(input)}`;
  const source =
    sessionIds === undefined
      ? sql`walked ${of('walked.user_id')}
          left join lateral (${standingAmong(sql<boolean>`named.user_id = member.user_id`)}) as held on true`
      : sql`unnest(${[...new Set(sessionIds)]}::uuid[]) as asked(id)
          cross join lateral (${standingAmong(sql<boolean>`named.id = asked.id`)}) as held
          ${of('held.user_id')}`;
  const { rows } = await sql<WorkspacePolicyAnchor>`
    ${sessionIds === undefined ? membersOfPage(input) : sql``}
    select member.user_id as "userId", member.display_name as "displayName", member.access_kind as "accessKind",
      member.guest_since as "guestSince", member.guest_expires_at as "guestExpiresAt",
      workspaces.access_policy_epoch as "epoch", held.id as "sessionId"
    from ${source}
    cross join workspaces
    where workspaces.id = ${workspaceId} and ${openWorkspace('workspaces')} and ${behind}
    order by member.user_id, held.id
    limit ${input.limit + 1}`.execute(executor);
  return rows;
};
