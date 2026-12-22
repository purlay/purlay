/**
 * What acting on GitHub through the App takes, for any module that writes there (D-246 §2, D-461): the person's own
 * token, the workspace's installation in use, the repositories both reach, the installation's own token, and what
 * GitHub's ways of not helping are to the caller.
 *
 * - **As the person, and only as the person.** A write is made with their own App user token, which reaches what
 *   both they and the App can; that token is refreshed under its row's lock (a refresh token is spent by the
 *   refresh that uses it) and forgotten when GitHub stops taking it. Nothing shared is read with it.
 * - **Shared reads are the installation's**, minted as the App: what every member is shown survives the person.
 * - **The installation must be in use**: there is one, and GitHub has not suspended it.
 */
import type { Executor } from '@purlay/db';
import { GITHUB_REPOSITORIES_MAX, type GitHubRepository } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { appJwt } from '../../platform/github-app-key';
import { atomicallyOn } from '../../platform/transactions';
import {
  GitHubRateLimited,
  GitHubUnauthorized,
  GitHubUnavailable,
} from '../../platform/github-app-api';
import { keepAuthorization, requireApp, sealedIn, type GitHubAppDependencies } from './app';

/** A user token about to lapse is refreshed, so it does not lapse between the check and the call. */
const TOKEN_SKEW_MS = 60_000;
/** A page is a hundred repositories; five pages are `GITHUB_REPOSITORIES_MAX`. */
const REPOSITORY_PAGES_MAX = 5;

const unbase64 = (value: string): Uint8Array => Buffer.from(value, 'base64');

const authorizationRequired = (): AppError =>
  new AppError({
    code: 'GITHUB_AUTHORIZATION_REQUIRED',
    message: 'Let Purlay create issues as you first.',
  });

const notConnected = (): AppError =>
  new AppError({
    code: 'GITHUB_NOT_CONNECTED',
    message: 'This workspace has no GitHub installation in use.',
  });

/** What GitHub's three ways of not helping are to the caller: a wait, an authorization gone, or no answer. */
export const translated = async (
  dependencies: Pick<GitHubAppDependencies, 'database'>,
  userId: string,
  error: unknown,
): Promise<unknown> => {
  if (error instanceof GitHubRateLimited) {
    return new AppError(
      { code: 'RATE_LIMITED', message: 'GitHub asks to slow down. Try again shortly.' },
      { retryAfterSeconds: error.retryAfterSeconds },
    );
  }
  if (error instanceof GitHubUnauthorized) {
    // GitHub does not take the token any more: revoked, or the App removed. It is forgotten here too.
    await dependencies.database
      .deleteFrom('github_user_authorizations')
      .where('user_id', '=', userId)
      .execute();
    return authorizationRequired();
  }
  if (error instanceof GitHubUnavailable) {
    return new AppError({ code: 'GITHUB_UNAVAILABLE', message: 'GitHub did not answer.' });
  }
  return error;
};

/** Runs `work`, and says what became of it as the caller's own errors. */
export const asCaller = async <T>(
  dependencies: Pick<GitHubAppDependencies, 'database'>,
  userId: string,
  work: () => Promise<T>,
): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw await translated(dependencies, userId, error);
  }
};

export interface Person {
  readonly token: string;
}

/** The person's own token, refreshed under its row's lock when it is about to lapse. */
export const personOf = async (
  dependencies: GitHubAppDependencies,
  userId: string,
): Promise<Person> => {
  const app = requireApp(dependencies.app);
  const { database, clock, cipher, api } = dependencies;
  const current = (row: { readonly access_expires_at: Date | null }): boolean =>
    row.access_expires_at === null ||
    new Date(row.access_expires_at).getTime() > clock.now().getTime() + TOKEN_SKEW_MS;
  const open = async (row: {
    readonly id: string;
    readonly access_token_encrypted: string;
  }): Promise<Person> => ({
    token: await cipher.open(unbase64(row.access_token_encrypted), sealedIn('access', row.id)),
  });
  const row = await database
    .selectFrom('github_user_authorizations')
    .selectAll()
    .where('user_id', '=', userId)
    .executeTakeFirst();
  if (row === undefined) throw authorizationRequired();
  if (current(row)) return await open(row);
  const refreshed = await atomicallyOn(database)(async (transaction) => {
    const locked = await transaction
      .selectFrom('github_user_authorizations')
      .selectAll()
      .where('user_id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
    if (locked === undefined) return 'gone' as const;
    // Somebody else refreshed while this waited for the lock: their token is the one.
    if (current(locked)) return await open(locked);
    const expired =
      locked.refresh_expires_at !== null &&
      new Date(locked.refresh_expires_at).getTime() <= clock.now().getTime();
    if (locked.refresh_token_encrypted === null || expired) return 'gone' as const;
    const spent = await cipher.open(
      unbase64(locked.refresh_token_encrypted),
      sealedIn('refresh', locked.id),
    );
    const tokens = await api.refresh(app, spent);
    if (tokens === 'refused') return 'gone' as const;
    await keepAuthorization(
      transaction,
      dependencies,
      userId,
      { id: Number(locked.github_user_id), login: locked.github_login },
      tokens,
    );
    return { token: tokens.accessToken };
  });
  if (refreshed === 'gone') {
    await database.deleteFrom('github_user_authorizations').where('user_id', '=', userId).execute();
    throw authorizationRequired();
  }
  return refreshed;
};

/** The workspace's installation, in use: there is one, and GitHub has not suspended it. */
export const installationOf = async (
  database: Executor,
  workspaceId: string,
): Promise<{ readonly installationId: number }> => {
  const row = await database
    .selectFrom('github_app_installations')
    .select(['installation_id', 'suspended_at'])
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
  if (row === undefined) throw notConnected();
  if (row.suspended_at !== null) throw notConnected();
  return { installationId: Number(row.installation_id) };
};

/** What the person may choose: the repositories both they and the App reach, as GitHub lists them now. */
export const repositoriesOf = async (
  dependencies: Pick<GitHubAppDependencies, 'api'>,
  installationId: number,
  person: Person,
): Promise<readonly GitHubRepository[]> => {
  const found: GitHubRepository[] = [];
  for (let page = 1; page <= REPOSITORY_PAGES_MAX; page++) {
    const batch = await dependencies.api.userRepositories(person.token, installationId, page);
    // An installation the person cannot reach on GitHub offers them nothing.
    if (batch === null) return [];
    found.push(
      ...batch.map((item) => ({ id: item.id, fullName: item.fullName, private: item.private })),
    );
    if (batch.length < 100) break;
  }
  return found.slice(0, GITHUB_REPOSITORIES_MAX);
};

/** `GET /api/workspaces/:workspaceId/github-repositories` — what this caller may choose. */
export const allowedRepositories = async (
  dependencies: GitHubAppDependencies,
  workspaceId: string,
  userId: string,
): Promise<readonly GitHubRepository[]> => {
  requireApp(dependencies.app);
  const installation = await installationOf(dependencies.database, workspaceId);
  return await asCaller(dependencies, userId, async () => {
    const person = await personOf(dependencies, userId);
    return await repositoriesOf(dependencies, installation.installationId, person);
  });
};

/**
 * The installation's own token, minted as the App. GitHub refusing it is the App's trouble — its key, or the
 * installation — and never the person's token, which stays: so it is said as GitHub not answering.
 */
export const installationTokenOf = async (
  dependencies: Pick<GitHubAppDependencies, 'app' | 'api' | 'clock'>,
  installationId: number,
): Promise<string> => {
  const app = requireApp(dependencies.app);
  try {
    return await dependencies.api.installationToken(
      appJwt(app.clientId, app.privateKey, dependencies.clock.now()),
      installationId,
    );
  } catch (error) {
    if (error instanceof GitHubUnauthorized) {
      throw new GitHubUnavailable('GitHub did not take the App’s own token');
    }
    throw error;
  }
};
