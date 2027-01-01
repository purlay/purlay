/** Current company authority, shared by session resolution and canonical resource guards (D-309). */
import { sql, type RawBuilder } from '@purlay/db';
import { accountMaySignIn } from './may-sign-in';
import { existingWorkspace } from './workspace-standing';

interface CompanyProofCompanions {
  readonly member: string;
  readonly person: string;
  readonly workspace: string;
}

/** The alias is chosen by the query owner; no source-bearing session can stand for another workspace. */
export const companySessionAllowsWorkspace = (
  alias: string,
  workspaceId: string | RawBuilder<string>,
  companions?: CompanyProofCompanions,
  capturedDirectoryId?: string | null,
): RawBuilder<boolean> => sql<boolean>`(
  ${sql.ref(`${alias}.company_workspace_id`)} is null or (
    ${sql.ref(`${alias}.company_workspace_id`)} = ${workspaceId}
    and ${capturedDirectoryId === null ? sql<boolean>`${sql.ref(`${alias}.directory_id`)} is null` : sql<boolean>`true`}
    and ${liveCompanySessionProof(sql.ref<string>(`${alias}.id`), workspaceId, sql.ref<string>(`${alias}.user_id`), undefined, companions, capturedDirectoryId === null ? sql<string | null>`null` : sql.ref<string | null>(`${alias}.directory_id`), capturedDirectoryId)}
  )
)`;

/**
 * A retained origin is authority only while its exact provider, binding and native membership remain live.
 *
 * Read in two steps, each closed by `offset 0`: first the proof with its connection, domain and binding, then the person and
 * their place. PostgreSQL plans the statement anew each time, and seven joins open to the statement around them cost it a search
 * for their order thirty times as long as the read, for tables it finds by their keys in any order (#2796). The fence says
 * nothing of the answer: a condition is as good in either step.
 *
 * The person, their membership and the workspace are found by whom the caller asks about, to whom the first step is held too,
 * and not by what that step gives: where the statistics know of nobody, as after a restore, the planner takes it for many rows
 * and reads every person to match them.
 */
const canonicalLiveCompanySessionProof = (
  sessionId: string | RawBuilder<string>,
  workspaceId: string | RawBuilder<string>,
  userId: string | RawBuilder<string>,
  connectionId?: string | RawBuilder<string>,
  companions?: CompanyProofCompanions,
  directoryId?: RawBuilder<string | null>,
  capturedDirectoryId?: string | null,
  reuseOuterProof = false,
): RawBuilder<boolean> => {
  const member = companions?.member ?? 'company_member';
  const person = companions?.person ?? 'company_person';
  const workspace = companions?.workspace ?? 'company_workspace';
  const connectionKey = sql<boolean>`company_connection.workspace_id = company_proof.workspace_id
      and company_connection.id = company_proof.connection_id`;
  const manualSource = sql<boolean>`(company_origin.connection_directory_id is null and company_origin.directory_id is null
    and not exists (
      select 1 from workspace_admission_controls as manual_control
      where manual_control.workspace_id = company_origin.workspace_id
        and manual_control.user_id = company_origin.user_id
        and (manual_control.blocked_at is not null or not exists (
          select 1 from workspace_access_sources as manual_source
          where manual_source.workspace_id = manual_control.workspace_id
            and manual_source.user_id = manual_control.user_id
            and manual_source.kind = 'manual' and manual_source.state = 'active'
        ))
    ))`;
  const directorySource = sql<boolean>`(company_origin.connection_directory_id = company_origin.directory_id and exists (
      select 1 from workspace_directories as issuing_directory
      join workspace_access_sources as issuing_source
        on issuing_source.workspace_id = issuing_directory.workspace_id
        and issuing_source.directory_id = issuing_directory.id
        and issuing_source.id = company_origin.source_id
        and issuing_source.directory_link_reference = company_origin.directory_link_reference
        and issuing_source.authorization_revision = company_origin.source_authorization_revision
        and issuing_source.kind = 'directory' and issuing_source.state = 'active'
        and issuing_source.user_id = company_origin.user_id
      join workspace_admission_controls as issuing_control
        on issuing_control.workspace_id = issuing_source.workspace_id
        and issuing_control.user_id = issuing_source.user_id and issuing_control.blocked_at is null
      join workspace_directory_scim_users as issuing_resource
        on issuing_resource.id = company_origin.directory_link_reference
        and issuing_resource.connection_id = issuing_directory.id::text
        and issuing_resource.provisioning_domain_id = issuing_directory.workspace_id::text
        and issuing_resource.user_id = company_origin.user_id and issuing_resource.active
      join workspace_directory_identity_links as issuing_link
        on issuing_link.directory_id = issuing_directory.id
        and issuing_link.workspace_id = issuing_directory.workspace_id
        and issuing_link.user_id = company_origin.user_id
        and issuing_link.external_id = issuing_resource.external_id
      where issuing_directory.workspace_id = company_origin.workspace_id
        and issuing_directory.id = company_origin.directory_id
        and issuing_directory.connection_id = company_origin.connection_id
        and issuing_directory.claim = company_origin.directory_claim
        and issuing_directory.authorization_revision = company_origin.directory_authorization_revision
        and issuing_directory.enabled and issuing_directory.deleted_at is null
    ))`;
  // A captured native NULL cannot gain directory authority, and a directory once set is retained by the database: the exact live
  // origin is still compared below, so only the way in that it leaves is written.
  const source =
    capturedDirectoryId === null
      ? manualSource
      : capturedDirectoryId === undefined
        ? sql<boolean>`(${manualSource} or ${directorySource})`
        : directorySource;
  return sql<boolean>`exists (
  select 1
  from (
    select company_proof.workspace_id, company_proof.connection_id, company_proof.directory_id, company_proof.source_id,
      company_proof.directory_link_reference, company_proof.source_authorization_revision,
      company_proof.directory_authorization_revision, company_binding.user_id,
      company_connection.directory_id as connection_directory_id, company_connection.directory_claim
    from ${
      reuseOuterProof
        ? sql`workspace_identity_connections as company_connection`
        : sql`workspace_identity_sessions as company_proof
    join workspace_identity_connections as company_connection
      on ${connectionKey}`
    }
    join workspace_identity_domains as company_domain
      on company_domain.workspace_id = company_connection.workspace_id
      and company_domain.id = company_connection.domain_id
    join workspace_identity_bindings as company_binding
      on company_binding.workspace_id = company_proof.workspace_id
      and company_binding.connection_id = company_proof.connection_id
      and company_binding.id = company_proof.binding_reference
      and company_binding.issuer = company_connection.issuer
    where ${reuseOuterProof ? sql`${connectionKey} and` : sql``} company_proof.session_id = ${sessionId}
      and company_proof.workspace_id = ${workspaceId}
      and ${connectionId === undefined ? sql<boolean>`true` : sql<boolean>`company_proof.connection_id = ${connectionId}`}
      and company_binding.user_id = ${userId}
      and company_proof.directory_id is not distinct from ${directoryId ?? sql<string | null>`(select origin.directory_id from sessions as origin where origin.id = ${sessionId} and origin.user_id = ${userId})`}
      and company_proof.revoked_at is null
      and company_connection.enabled
      and company_connection.deleted_at is null
      and company_connection.authentication_revision = company_proof.authentication_revision
      and company_connection.tested_authentication_revision = company_connection.authentication_revision
      and company_domain.verified_at is not null
      and company_domain.revoked_at is null
    offset 0
  ) as company_origin
  ${
    companions === undefined
      ? sql`cross join workspace_members as company_member
  cross join users as company_person
  cross join workspaces as company_workspace`
      : sql``
  }
  where ${sql.ref(`${member}.workspace_id`)} = ${workspaceId}
    and ${sql.ref(`${member}.user_id`)} = ${userId}
    and ${sql.ref(`${person}.id`)} = ${userId}
    and ${sql.ref(`${workspace}.id`)} = ${workspaceId}
    and ${source}
    and ${sql.ref(`${member}.access_kind`)} = 'member'
    and ${accountMaySignIn(person)}
    and ${existingWorkspace(workspace)}
  offset 0
)`;
};

/** The caller has already joined the exact native proof as company_proof; retain every live origin check. */
export const liveJoinedCompanySessionProof = (
  workspaceId: string,
  userId: RawBuilder<string>,
  directoryId: RawBuilder<string | null>,
  capturedDirectoryId?: string | null,
): RawBuilder<boolean> =>
  canonicalLiveCompanySessionProof(
    sql.ref<string>('company_proof.session_id'),
    workspaceId,
    userId,
    undefined,
    undefined,
    directoryId,
    capturedDirectoryId,
    true,
  );

/** The proof of whichever session, workspace and person a statement asks about. */
export const liveCompanySessionProof = (
  sessionId: string | RawBuilder<string>,
  workspaceId: string | RawBuilder<string>,
  userId: string | RawBuilder<string>,
  connectionId?: string | RawBuilder<string>,
  companions?: CompanyProofCompanions,
  directoryId?: RawBuilder<string | null>,
  capturedDirectoryId?: string | null,
): RawBuilder<boolean> =>
  canonicalLiveCompanySessionProof(
    sessionId,
    workspaceId,
    userId,
    connectionId,
    companions,
    directoryId,
    capturedDirectoryId,
  );

/** The full proof of a session whose own row was read: `directoryId` is that row's, and says which way in is to be proved. */
export const capturedCompanySessionProof = (
  sessionId: string | RawBuilder<string>,
  workspaceId: string | RawBuilder<string>,
  userId: string | RawBuilder<string>,
  directoryId: string | null | undefined,
): RawBuilder<boolean> =>
  liveCompanySessionProof(
    sessionId,
    workspaceId,
    userId,
    undefined,
    undefined,
    undefined,
    directoryId,
  );
