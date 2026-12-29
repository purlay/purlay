/** What a company's session stands on, for the tests that break its proof fact by fact and that plan it over many people. */
import { sql, type DatabasePool } from '@purlay/db';

/** One company session, and what its proof is made of. */
export interface Origin {
  readonly session: string;
  readonly person: string;
  readonly connection: string;
  readonly domain: string;
  readonly binding: string;
}
/** One that came through a directory, and the rows it stands on besides. */
export interface DirectoryOrigin extends Origin {
  readonly id: string;
  readonly source: string;
  readonly resource: string;
}

/** What a session signed in through a company stands on. */
export const originOf = async (db: DatabasePool, session: string): Promise<Origin> => {
  const row = await db
    .selectFrom('workspace_identity_sessions as proof')
    .innerJoin(
      'workspace_identity_connections as connection',
      'connection.id',
      'proof.connection_id',
    )
    .innerJoin('sessions', 'sessions.id', 'proof.session_id')
    .select([
      'sessions.user_id as person',
      'proof.connection_id as connection',
      'connection.domain_id as domain',
      'proof.binding_reference as binding',
    ])
    .where('proof.session_id', '=', session)
    .executeTakeFirstOrThrow();
  return { session, ...row };
};

/** Turns a session's sign-in into one that came through a directory, as the directory's own sign-in stores it. */
export const throughADirectory = async (
  db: DatabasePool,
  workspace: string,
  origin: Origin,
): Promise<DirectoryOrigin> => {
  const [id, source, resource, revision, authorization] = Array.from({ length: 5 }, () =>
    crypto.randomUUID(),
  ) as [string, string, string, string, string];
  const { person, connection, session } = origin;
  await db.transaction().execute(async (transaction) => {
    for (const statement of [
      sql`set local session_replication_role = replica`,
      sql`insert into workspace_directories (id, workspace_id, connection_id, claim, name, enabled, authorization_revision)
        values (${id}, ${workspace}, ${connection}, 'sub', 'Directory', true, ${revision})`,
      sql`update workspace_identity_connections set directory_id = ${id}, directory_claim = 'sub' where id = ${connection}`,
      sql`insert into workspace_admission_controls
        (workspace_id, user_id, initialized_at, last_builtin_role, last_access_kind, updated_at)
        values (${workspace}, ${person}, now(), 'member', 'member', now())`,
      sql`insert into workspace_access_sources (id, workspace_id, user_id, kind, directory_id, directory_link_reference,
          authorization_revision, state, access_kind, admitted_at, created_at, updated_at)
        values (${source}, ${workspace}, ${person}, 'directory', ${id}, ${resource}, ${authorization}, 'active', 'member',
          now(), now(), now())`,
      sql`insert into workspace_directory_scim_users (id, connection_id, provisioning_domain_id, user_id, connection_user_key,
          user_name, user_name_key, primary_email, work_email_value_index, email_value_index, display_name, formatted_name,
          serialized_emails, external_id, active, order_key, created_at, updated_at)
        values (${resource}, ${id}, ${workspace}, ${person}, 'k', 'u', 'k', 'e', 'e', 'e', 'n', 'n', '[]', 'external', true, 'k',
          now(), now())`,
      sql`insert into workspace_directory_identity_links (workspace_id, directory_id, user_id, external_id, origin)
        values (${workspace}, ${id}, ${person}, 'external', 'directory_created')`,
      sql`update sessions set directory_id = ${id} where id = ${session}`,
      sql`update workspace_identity_sessions set directory_id = ${id}, directory_link_reference = ${resource},
          directory_authorization_revision = ${revision}, source_id = ${source},
          source_authorization_revision = ${authorization}, admission_revision = gen_random_uuid()
        where session_id = ${session}`,
    ])
      await statement.execute(transaction);
  });
  return { ...origin, id, source, resource };
};
