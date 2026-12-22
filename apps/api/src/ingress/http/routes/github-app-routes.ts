/**
 * The GitHub App's connection over HTTP (D-246, D-461, `API.md` §7): a workspace's installation, a person's own
 * authorization, GitHub's callback and the repositories the caller and the App both reach. The core's, as the App's
 * settings are, so they answer whichever modules run. Each route validates, calls one function of `modules/github/`,
 * and answers; the App is the settings' as this request pinned them, and none is `404 ROUTE_NOT_FOUND`.
 */
import { Elysia, type AnyElysia } from 'elysia';
import {
  GitHubAuthorizationRequest,
  type GitHubAppRedirect,
  type GitHubAppStatus,
  type GitHubRepositoryList,
} from '@purlay/types';
import { allowedRepositories } from '../../../modules/github/access';
import {
  completeCallback,
  disconnectInstallation,
  forgetAuthorization,
  gitHubAppStatus,
  startAuthorization,
  startInstallation,
  type GitHubAppDependencies,
} from '../../../modules/github/app';
import type { GitHubAppSettings } from '../../../modules/setup/settings';
import type { CredentialCipher } from '../../../platform/crypto';
import { AppError } from '../../../platform/errors';
import type { GitHubAppApi, GitHubAppUrls } from '../../../platform/github-app-api';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import type { LeasedDependencies } from '../dependencies';
import type { RouteContext } from '../route-context';
import { requireSession } from '../session';
import { validated } from '../validate';

/** What the application holds of the App, made once in `createApp`: the settings as each request reads them. */
export interface GitHubAppWiring {
  readonly cipher: CredentialCipher;
  readonly settings: () => GitHubAppSettings | undefined;
  readonly api: GitHubAppApi;
  readonly urls: GitHubAppUrls;
}

interface GitHubAppRouteDependencies extends GitHubAppDependencies {
  readonly auth: LeasedDependencies['auth'];
}

/** `GET /api/workspaces/:workspaceId/github-app` — any member. */
const readGitHubAppStatus = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
  workspaceId: string,
): Promise<GitHubAppStatus> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(dependencies.database, userId, workspaceId);
  return await gitHubAppStatus(dependencies, context);
};

/** `POST /api/workspaces/:workspaceId/github-app/installation` — an owner, to GitHub's installation screen. */
const beginInstallation = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
  workspaceId: string,
): Promise<GitHubAppRedirect> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(dependencies.database, userId, workspaceId);
  return await startInstallation(dependencies, context);
};

/** `DELETE /api/workspaces/:workspaceId/github-app/installation` — an owner lets it go; `204`. */
const endInstallation = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
  workspaceId: string,
): Promise<void> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(dependencies.database, userId, workspaceId);
  await disconnectInstallation(dependencies, context);
};

/** `POST /api/github-app/authorization` — the person, to GitHub's authorization screen. */
const beginAuthorization = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
  body: unknown,
): Promise<GitHubAppRedirect> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const { returnTo } = validated(GitHubAuthorizationRequest, body);
  return await startAuthorization(dependencies, userId, returnTo);
};

/** `DELETE /api/github-app/authorization` — the person's own tokens forgotten; `204`. */
const endAuthorization = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
): Promise<void> => {
  const { userId } = await requireSession(dependencies.auth, request);
  await forgetAuthorization(dependencies, userId);
};

/**
 * `GET /api/github-app/callback` — a browser GitHub sent back: answered with where to go on, never JSON. A
 * browser signed out, or owing two-step verification, is somebody the trip cannot be finished for.
 */
const githubAppCallback = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
): Promise<string> => {
  let userId: string | null = null;
  try {
    ({ userId } = await requireSession(dependencies.auth, request));
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
  }
  const query = new URL(request.url).searchParams;
  return await completeCallback(dependencies, userId, {
    state: query.get('state'),
    code: query.get('code'),
    installationId: query.get('installation_id'),
    error: query.get('error'),
  });
};

/** `GET /api/workspaces/:workspaceId/github-repositories` — any member: what they may choose, never more. */
const readGitHubRepositories = async (
  dependencies: GitHubAppRouteDependencies,
  request: Request,
  workspaceId: string,
): Promise<GitHubRepositoryList> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(dependencies.database, userId, workspaceId);
  return {
    repositories: [...(await allowedRepositories(dependencies, context.workspaceId, userId))],
  };
};

export const githubAppRoutes = (
  { dependencies }: RouteContext,
  github: GitHubAppWiring,
): AnyElysia => {
  const connection = (): GitHubAppRouteDependencies => ({
    auth: dependencies.auth,
    database: dependencies.database,
    clock: dependencies.clock,
    log: dependencies.log,
    cipher: github.cipher,
    app: github.settings(),
    api: github.api,
    urls: github.urls,
    appUrl: dependencies.config.APP_URL,
  });
  return new Elysia()
    .get(
      '/api/workspaces/:workspaceId/github-app',
      async ({ request, params }) =>
        await readGitHubAppStatus(connection(), request, params.workspaceId),
    )
    .post(
      '/api/workspaces/:workspaceId/github-app/installation',
      async ({ request, params }) =>
        await beginInstallation(connection(), request, params.workspaceId),
    )
    .delete(
      '/api/workspaces/:workspaceId/github-app/installation',
      async ({ request, params, set }) => {
        await endInstallation(connection(), request, params.workspaceId);
        set.status = 204;
        return null;
      },
    )
    .get(
      '/api/workspaces/:workspaceId/github-repositories',
      async ({ request, params }) =>
        await readGitHubRepositories(connection(), request, params.workspaceId),
    )
    .post(
      '/api/github-app/authorization',
      async ({ request, body }) => await beginAuthorization(connection(), request, body),
    )
    .delete('/api/github-app/authorization', async ({ request, set }) => {
      await endAuthorization(connection(), request);
      set.status = 204;
      return null;
    })
    .get('/api/github-app/callback', async ({ request, set }) => {
      set.status = 302;
      set.headers.location = await githubAppCallback(connection(), request);
      set.headers['cache-control'] = 'no-store';
      return '';
    });
};
