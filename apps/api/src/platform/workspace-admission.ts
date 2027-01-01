/**
 * Which of many sessions may have what a workspace tells its people of one module, asked for all of them at once (D-266,
 * D-514): the membership is read by the rule a request is let in by (`membershipReachesModule`), a session that came through
 * a company has to stand, and where the workspace asks how its people sign in, each session is read and decided as one is
 * alone (`admittedSessions`).
 */
import { sql, type Executor, type RawBuilder } from '@purlay/db';
import type { Clock } from './clock';
import { liveCompanySessionProof } from './company-session';
import { reachesModuleOf } from './membership-access';
import type { WorkspaceAccessLifetime } from './workspace-access-facts';
import { admittedSessions, type StandingSessions } from './workspace-content-fence';
import { openWorkspace } from './workspace-standing';

export interface AskingSession {
  readonly sessionId: string;
  readonly userId: string;
  /** The one workspace a session that came through a company may speak of. */
  readonly companyWorkspaceId?: string;
}

export interface AdmissionQuestion {
  readonly sessions: readonly AskingSession[];
  readonly clock: Clock;
  /** Read only where the workspace asks how its people sign in. */
  readonly lifetime: () => WorkspaceAccessLifetime;
}

/** What a statement about many sessions answers of each, by its place among them; one that has no answer is not there. */
type Rows<Row> = ReadonlyMap<number, Row>;
interface OfAWorkspace {
  readonly workspaceId: string;
  readonly policyEpoch: string;
}

/** The sessions that came through a company and still stand by it. */
const companySessions = (sessions: readonly AskingSession[]): StandingSessions =>
  sql`(select company_session.id, company_session.user_id
    from sessions as company_session
    where company_session.id = any(${sessions.map((one) => one.sessionId)}::uuid[])
      and company_session.expires_at > statement_timestamp()
      and ${liveCompanySessionProof(
        sql.ref<string>('company_session.id'),
        sql.ref<string>('company_session.company_workspace_id'),
        sql.ref<string>('company_session.user_id'),
      )})`;

/**
 * Asks `ask` of many sessions, and answers what its last statement read, so that nothing in the answer is older than that
 * statement. `ask` is one statement that names its sessions `asked(session_id, user_id, company_workspace_id)` and reads
 * `stands` of each beside whatever else it asks. Where the workspace has never asked how its people sign in, once is all;
 * where it has, what admits them is read then, and all of it is asked again with that held to stand in the same statement.
 */
export const askedOfStanding = async <Row extends OfAWorkspace>(
  executor: Executor,
  { sessions, clock, lifetime }: AdmissionQuestion,
  ask: (stands: RawBuilder<boolean>) => Promise<Rows<Row>>,
): Promise<Rows<Row>> => {
  const among = (standing: StandingSessions): RawBuilder<boolean> =>
    sql<boolean>`((asked.session_id, asked.user_id) in ${standing})`;
  const company = sessions.filter((one) => one.companyWorkspaceId !== undefined);
  const rows = await ask(
    company.length === 0
      ? sql<boolean>`true`
      : sql<boolean>`(asked.company_workspace_id is null or ${among(companySessions(company))})`,
  );
  const workspace = rows.values().next().value;
  if (workspace === undefined || workspace.policyEpoch === '0') return rows;
  const standing = await admittedSessions(executor, {
    workspaceId: workspace.workspaceId,
    sessionIds: sessions.map((one) => one.sessionId),
    clock,
    lifetime: lifetime(),
  });
  return await ask(among(standing));
};

/** The ids of the sessions among `sessions` that are admitted to `module` of the workspace. */
export const readAdmittedSessions = async (
  executor: Executor,
  input: AdmissionQuestion & { readonly workspaceId: string; readonly module: string },
): Promise<ReadonlySet<string>> => {
  const { workspaceId } = input;
  // A second safeguard: who asks is expected to have left these out.
  const sessions = input.sessions.filter(
    (one) => one.companyWorkspaceId === undefined || one.companyWorkspaceId === workspaceId,
  );
  if (sessions.length === 0) return new Set();
  const rows = await askedOfStanding(executor, { ...input, sessions }, async (stands) => {
    const found = await executor
      .selectFrom('workspaces')
      .innerJoin(
        sql<{ place: string }>`unnest(${sessions.map((one) => one.sessionId)}::uuid[],
          ${sessions.map((one) => one.userId)}::uuid[],
          ${sessions.map((one) => one.companyWorkspaceId ?? null)}::uuid[]
        ) with ordinality`.as<'asked'>(
          sql`asked(session_id, user_id, company_workspace_id, place)`,
        ),
        (join) => join.onTrue(),
      )
      .where('workspaces.id', '=', workspaceId)
      .where(openWorkspace('workspaces'))
      .select((eb) => [
        sql<string>`asked.place`.as('place'),
        'workspaces.id as workspaceId',
        'workspaces.access_policy_epoch as policyEpoch',
        eb
          .and([
            reachesModuleOf(input.module, sql.ref('asked.user_id'), sql.ref('workspaces.id')),
            stands,
          ])
          .$castTo<boolean>()
          .as('admitted'),
      ])
      .execute();
    return new Map(found.map(({ place, ...row }) => [Number(place) - 1, row]));
  });
  return new Set(
    sessions.flatMap((one, at) => (rows.get(at)?.admitted === true ? [one.sessionId] : [])),
  );
};
