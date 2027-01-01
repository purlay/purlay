/** A private snapshot for one OAuth round; current catalogue authority is read again under the workspace lock. */
import type { DB, Executor, SelectQueryBuilder } from '@purlay/db';
import {
  COMPANY_CONNECTIONS_MAX,
  type CompanyIdentityFlowState,
  type CompanySignInOptions,
} from '@purlay/types/workspace-identity';
import type { OidcCredentials } from '../../auth/oidc';
import {
  identityChanged,
  identityMissing,
  identityNotReady,
  type CompanyIdentityDependencies,
} from './authority';
import { isProvedDomain } from './domains';
import { existingWorkspace } from '../../../platform/workspace-standing';

export const COMPANY_PROVIDER_PREFIX = 'workspace-oidc:';
export const companyProviderId = (connectionId: string): string =>
  `${COMPANY_PROVIDER_PREFIX}${connectionId}`;

export interface CompanyConnectionSnapshot {
  readonly id: string;
  readonly workspaceId: string;
  readonly slug: string;
  readonly name: string;
  readonly revision: string;
  readonly authenticationRevision: string;
  readonly credentials: OidcCredentials;
  readonly directoryId: string | null;
  readonly directoryClaim: string | null;
}

/** The tables a query over the open connections stands on. */
type OpenConnectionTables = DB & {
  readonly connection: DB['workspace_identity_connections'];
  readonly domain: DB['workspace_identity_domains'];
  readonly workspace: DB['workspaces'];
};

/** The connections a person can sign in with now: enabled, tested as they stand, their domain still proved. */
const openConnections = (
  executor: Executor,
): SelectQueryBuilder<OpenConnectionTables, 'connection' | 'domain' | 'workspace', object> =>
  executor
    .selectFrom('workspace_identity_connections as connection')
    .innerJoin('workspace_identity_domains as domain', 'domain.id', 'connection.domain_id')
    .innerJoin('workspaces as workspace', 'workspace.id', 'connection.workspace_id')
    .whereRef('domain.workspace_id', '=', 'connection.workspace_id')
    .where(existingWorkspace('workspace'))
    .where('connection.deleted_at', 'is', null)
    .where('domain.revoked_at', 'is', null)
    .where('domain.verified_at', 'is not', null)
    .where('connection.client_secret_encrypted', 'is not', null)
    .where('connection.enabled', '=', true)
    .whereRef(
      'connection.tested_authentication_revision',
      '=',
      'connection.authentication_revision',
    );

/** Exact workspace address only: no public workspace directory, private issuer or credential inventory. */
export const companySignInOptions = async (
  executor: Executor,
  slug: string,
): Promise<CompanySignInOptions> => {
  const rows = await openConnections(executor)
    .select(['connection.id', 'connection.name'])
    .where('workspace.slug', '=', slug)
    .orderBy('connection.id')
    .limit(COMPANY_CONNECTIONS_MAX)
    .execute();
  return { workspace: slug, connections: rows };
};

/** Somebody in one workspace. */
export interface WorkspacePerson {
  readonly workspaceId: string;
  readonly userId: string;
}

/** One word for a person in a workspace, to look them up by. */
export const personKey = ({ workspaceId, userId }: WorkspacePerson): string =>
  `${workspaceId}:${userId}`;

/**
 * Those of these people a company's sign-in of that very workspace lets in (D-309): bound to one of its open
 * connections, or made by its directory and still to sign in for the first time.
 */
export const peopleACompanySignsIn = async (
  executor: Executor,
  people: readonly WorkspacePerson[],
): Promise<readonly WorkspacePerson[]> => {
  if (people.length === 0) return [];
  const workspaceIds = [...new Set(people.map((each) => each.workspaceId))];
  const userIds = [...new Set(people.map((each) => each.userId))];
  const bound = await openConnections(executor)
    .innerJoin('workspace_identity_bindings as binding', (join) =>
      join
        .onRef('binding.connection_id', '=', 'connection.id')
        .onRef('binding.workspace_id', '=', 'connection.workspace_id'),
    )
    .select(['binding.workspace_id', 'binding.user_id'])
    .where('connection.workspace_id', 'in', workspaceIds)
    .where('binding.user_id', 'in', userIds)
    .execute();
  const waiting = await openConnections(executor)
    .innerJoin('workspace_directory_identity_links as link', (join) =>
      join
        .onRef('link.directory_id', '=', 'connection.directory_id')
        .onRef('link.workspace_id', '=', 'connection.workspace_id'),
    )
    .select(['link.workspace_id', 'link.user_id'])
    .where('connection.workspace_id', 'in', workspaceIds)
    .where('link.user_id', 'in', userIds)
    .where('link.origin', '=', 'directory_created')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('workspace_directory_native_initializations as first')
            .select('first.link_reference')
            .whereRef('first.link_reference', '=', 'link.id'),
        ),
      ),
    )
    .execute();
  const found = new Set(
    [...bound, ...waiting].map((row) =>
      personKey({ workspaceId: row.workspace_id, userId: row.user_id }),
    ),
  );
  return people.filter((person) => found.has(personKey(person)));
};

export const companyConnectionSnapshot = async (
  executor: Executor,
  dependencies: Pick<CompanyIdentityDependencies, 'cipher'>,
  connectionId: string,
  scope: { readonly workspaceId: string } | { readonly slug: string },
  enabled: boolean,
): Promise<CompanyConnectionSnapshot> => {
  let query = executor
    .selectFrom('workspace_identity_connections as connection')
    .innerJoin('workspace_identity_domains as domain', (join) =>
      join
        .onRef('domain.id', '=', 'connection.domain_id')
        .onRef('domain.workspace_id', '=', 'connection.workspace_id'),
    )
    .innerJoin('workspaces as workspace', 'workspace.id', 'connection.workspace_id')
    .selectAll('connection')
    .select([
      'workspace.slug',
      'domain.verified_at as domain_verified_at',
      'domain.revoked_at as domain_revoked_at',
    ])
    .where('connection.id', '=', connectionId)
    .where('connection.deleted_at', 'is', null)
    .where(existingWorkspace('workspace'));
  query =
    'workspaceId' in scope
      ? query.where('connection.workspace_id', '=', scope.workspaceId)
      : query.where('workspace.slug', '=', scope.slug);
  const row = await query.executeTakeFirst();
  if (row === undefined) throw identityMissing();
  if (
    !isProvedDomain({ verified_at: row.domain_verified_at, revoked_at: row.domain_revoked_at }) ||
    row.client_secret_encrypted === null
  )
    throw identityNotReady('This company sign-in domain is not verified.');
  if (
    enabled &&
    (!row.enabled ||
      row.tested_authentication_revision === null ||
      row.tested_authentication_revision !== row.authentication_revision)
  )
    throw identityNotReady('This company sign-in connection is not enabled and tested.');
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    slug: row.slug,
    name: row.name,
    revision: row.revision,
    authenticationRevision: row.authentication_revision,
    directoryId: row.directory_id,
    directoryClaim: row.directory_claim,
    credentials: {
      issuer: row.issuer,
      clientId: row.client_id,
      clientSecret: await dependencies.cipher.open(row.client_secret_encrypted, row.id),
    },
  };
};

export const matchCompanyIdentityFlow = (
  snapshot: CompanyConnectionSnapshot,
  flow: CompanyIdentityFlowState,
): void => {
  if (
    snapshot.id !== flow.connectionId ||
    snapshot.workspaceId !== flow.workspaceId ||
    snapshot.revision !== flow.revision ||
    snapshot.authenticationRevision !== flow.authenticationRevision
  )
    throw identityChanged();
};
