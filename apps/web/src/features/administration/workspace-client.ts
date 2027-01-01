/** The console's calls about workspaces (D-278, D-292, D-567). */
import { Value } from '@sinclair/typebox/value';
import type { Static, TSchema } from '@sinclair/typebox';
import {
  ServerWorkspace,
  ServerWorkspaceCandidatePage,
  ServerWorkspacePage,
  type ServerWorkspaceCreateRequest,
  type ServerWorkspaceModuleRequest,
  type ServerWorkspacesQuery,
} from '@purlay/types';
import { malformed, type jsonCaller } from '../setup/client';
import { queryString } from './query-string';

export interface WorkspaceCalls {
  workspaces: (query: ServerWorkspacesQuery, signal?: AbortSignal) => Promise<ServerWorkspacePage>;
  workspace: (id: string, signal?: AbortSignal) => Promise<ServerWorkspace>;
  makeWorkspace: (input: ServerWorkspaceCreateRequest) => Promise<ServerWorkspace>;
  ownerCandidates: (
    id: string,
    after: string | undefined,
    signal?: AbortSignal,
  ) => Promise<ServerWorkspaceCandidatePage>;
  handOver: (id: string, userId: string) => Promise<void>;
  quota: (id: string, quotaBytes: number) => Promise<void>;
  workspaceModule: (id: string, body: ServerWorkspaceModuleRequest) => Promise<void>;
}

/** A read whose answer is held to its contract. */
type Read = <S extends TSchema>(
  path: string,
  schema: S,
  signal?: AbortSignal,
) => Promise<Static<S>>;

const at = (id: string): string => `/api/server/workspaces/${encodeURIComponent(id)}`;

export const workspaceCalls = (
  call: ReturnType<typeof jsonCaller>,
  read: Read,
): WorkspaceCalls => ({
  workspaces: async (query, signal) =>
    await read(`/api/server/workspaces?${queryString(query)}`, ServerWorkspacePage, signal),
  workspace: async (id, signal) => await read(at(id), ServerWorkspace, signal),
  makeWorkspace: async (input): Promise<ServerWorkspace> => {
    const { status, json } = await call('POST', '/api/server/workspaces', input);
    if (!Value.Check(ServerWorkspace, json)) throw malformed(status);
    return json;
  },
  ownerCandidates: async (id, after, signal) =>
    await read(
      `${at(id)}/owner-candidates?${queryString({ after })}`,
      ServerWorkspaceCandidatePage,
      signal,
    ),
  handOver: async (id, userId): Promise<void> => {
    await call('POST', `${at(id)}/owner`, { userId });
  },
  quota: async (id, quotaBytes): Promise<void> => {
    await call('POST', `${at(id)}/quota`, { quotaBytes });
  },
  workspaceModule: async (id, body): Promise<void> => {
    await call('POST', `${at(id)}/modules`, body);
  },
});
