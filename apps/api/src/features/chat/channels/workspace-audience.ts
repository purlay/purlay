/**
 * Who may have a live frame that is of no channel: a workspace's, or one that says who is online. Asked for everyone waiting at
 * once; whether a session is admitted is judged by the rule of a single one (`readAdmittedSessions`, D-514).
 */
import { sql } from '@purlay/db';
import type { Clock } from '../../../platform/clock';
import {
  readAdmittedSessions,
  type AskingSession,
  type WorkspaceAccessLifetime,
} from '../../../platform/tenancy';
import type { ChatDb } from '../schema';

/** Whether each session is admitted to `module` of the workspace. */
export const readWorkspaceAudience = async (
  database: ChatDb,
  clock: Clock,
  lifetime: () => WorkspaceAccessLifetime,
  workspaceId: string,
  module: string,
  sessions: readonly AskingSession[],
): Promise<readonly boolean[]> => {
  const admitted = await readAdmittedSessions(database, {
    workspaceId,
    module,
    sessions,
    clock,
    lifetime,
  });
  return sessions.map((one) => admitted.has(one.sessionId));
};

/** One listener of a frame that says who is online, and whom it tells of. */
export interface PeersQuestion {
  readonly userId: string;
  readonly about: readonly string[];
}

/** Of the people each is told of, who is with them in which workspace. Whether the workspace admits them is asked apart. */
export const readPeers = async (
  database: ChatDb,
  questions: readonly PeersQuestion[],
): Promise<readonly ReadonlyMap<string, ReadonlySet<string>>[]> => {
  const people = [...new Set(questions.flatMap((one) => [one.userId, ...one.about]))];
  const rows = await database
    .selectFrom('workspace_members')
    .select(['workspace_id', 'user_id'])
    .where(sql<boolean>`user_id = any(${people}::uuid[])`)
    .execute();
  const here = new Map<string, Set<string>>();
  const workspacesOf = new Map<string, string[]>();
  for (const row of rows) {
    here.set(row.workspace_id, (here.get(row.workspace_id) ?? new Set()).add(row.user_id));
    workspacesOf.set(row.user_id, [...(workspacesOf.get(row.user_id) ?? []), row.workspace_id]);
  }
  return questions.map(
    ({ userId, about }) =>
      new Map(
        (workspacesOf.get(userId) ?? []).flatMap((workspaceId) => {
          const peers = about.filter((id) => here.get(workspaceId)?.has(id) === true);
          return peers.length === 0 ? [] : [[workspaceId, new Set(peers)] as const];
        }),
      ),
  );
};
