/**
 * Hands the API to every screen, and nothing else does.
 *
 * A screen asks for `useApi()` and never imports `fetch`, so a component test mounts
 * the real tree with an `Api` it wrote by hand and a screen cannot reach the network
 * by another door. The default is the browser's `fetch` on the same origin — one
 * origin in development as in production (D-61).
 *
 * A module's client is not built here: the module builds it from `useApiSource()` when its chunk loads, so its endpoints
 * and their schemas stay out of the first page (`useProjectsApi`). A test's hand-written `Api` serves both.
 */
import { createContext, useContext, useMemo, useRef, useCallback } from 'react';
import { createApi, type Api, type ShellApi } from './api';
import { createHttp, type Http } from './http';
import { QueryClientContext } from '@tanstack/react-query';
import { workspaceAccessRequired } from './access-change';
import { useRoute } from '../router/router-provider';
import { contentWorkspaceSlug } from '../router/routes';
import { keys } from './keys';
import { askWhoIsSignedIn, usePagePerson } from './person';
import type { MeResponse } from '@purlay/types';

/**
 * Where the clients come from: the `Http` the shell made, from which a module builds its own; or the `Api` a test wrote,
 * which already holds every module's methods.
 */
export type ApiSource =
  | { readonly kind: 'http'; readonly api: ShellApi; readonly http: Http }
  | { readonly kind: 'given'; readonly api: Api };

const ApiContext = createContext<ApiSource | null>(null);

export const ApiProvider = ({
  api,
  children,
  activeWorkspace,
}: {
  readonly activeWorkspace?: () => string | null;
  readonly api?: Api;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const client = useContext(QueryClientContext);
  // A client is one person's for life; the next person on the page gets another (D-82).
  const person = usePagePerson();
  const value = useMemo((): ApiSource => {
    if (api !== undefined) return { kind: 'given', api };
    const http = createHttp(
      (input, init) => fetch(input, init),
      undefined,
      undefined,
      (error) => {
        if (
          client !== undefined &&
          error.code === 'WORKSPACE_ACCESS_REQUIRED' &&
          error.workspaceId !== null
        )
          workspaceAccessRequired(client, error.workspaceId);
        if (error.code === 'UNAUTHENTICATED') askWhoIsSignedIn(client, person);
      },
      activeWorkspace,
      person,
    );
    return { kind: 'http', api: createApi(http), http };
  }, [api, client, activeWorkspace, person]);
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
};

/** Where the clients come from, for a module that builds its own (`useProjectsApi`). */
export const useApiSource = (): ApiSource => {
  const source = useContext(ApiContext);
  if (source === null) throw new Error('useApiSource was called outside an ApiProvider');
  return source;
};

export const useApi = (): ShellApi => {
  const source = useContext(ApiContext);
  if (source === null) throw new Error('useApi was called outside an ApiProvider');
  return source.api;
};

/** Browser-only assembly seam. Navigation changes the reader, never the API's or the engine's identity. */
export const BrowserApiProvider = ({
  api,
  children,
}: {
  readonly api?: Api;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const client = useContext(QueryClientContext);
  const { match } = useRoute();
  const route = useRef(match);
  route.current = match;
  const activeWorkspace = useCallback((): string | null => {
    if (
      typeof document === 'undefined' ||
      document.visibilityState !== 'visible' ||
      !document.hasFocus()
    )
      return null;
    const slug = contentWorkspaceSlug(route.current);
    if (slug === null) return null;
    return (
      client
        ?.getQueryData<MeResponse>(keys.me)
        ?.memberships.find((member) => member.workspace.slug === slug)?.workspace.id ?? null
    );
  }, [client]);
  return (
    <ApiProvider {...(api === undefined ? {} : { api })} activeWorkspace={activeWorkspace}>
      {children}
    </ApiProvider>
  );
};
