import { Value } from '@sinclair/typebox/value';
import type { Static, TSchema } from '@sinclair/typebox';
import {
  PasswordLinkMade,
  ServerBackupStatus,
  ServerBatchApprovalResponse,
  ServerPreferences,
  type ServerPreferencesRequest,
  ServerMailStatus,
  ServerPushSettings,
  ServerMailTest,
  ServerModules,
  ServerModuleSuspensionResult,
  type ServerModuleSuspensionRequest,
  ServerAuditPage,
  ServerOperations,
  ServerOverview,
  ServerPasswordLinkPage,
  type ServerPersonRequest,
  ServerUserDetail,
  ServerUserPage,
  ServerWaitingLetters,
  ServerWorkspacePage,
  type ServerWorkspaceModuleRequest,
  type ServerAuditQuery,
  type ServerUsersQuery,
  type ServerWorkspacesQuery,
} from '@purlay/types';
import { jsonCaller, malformed, type SetupFetch } from '../setup/client';

/** Above the accounts, which are what the page is for: a few at a time. */
const PASSWORD_LINKS_SHOWN = 5;

const queryString = (values: Readonly<Record<string, string | number | undefined>>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== '') search.set(key, String(value));
  return search.toString();
};
export const createAdministrationClient = (
  fetchFn: SetupFetch,
): {
  backups: (signal?: AbortSignal) => Promise<ServerBackupStatus>;
  preferences: (signal?: AbortSignal) => Promise<ServerPreferences>;
  savePreferences: (input: ServerPreferencesRequest) => Promise<void>;
  admission: (id: string, decision: 'approved' | 'denied') => Promise<void>;
  /** The administrator's own letters that accounts wait (D-559). */
  waitingLetters: (signal?: AbortSignal) => Promise<ServerWaitingLetters>;
  setWaitingLetters: (on: boolean) => Promise<ServerWaitingLetters>;
  approveAccounts: (
    userIds: readonly string[],
    signal?: AbortSignal,
  ) => Promise<ServerBatchApprovalResponse>;
  pushSettings: (signal?: AbortSignal) => Promise<ServerPushSettings>;
  savePushSettings: (enabled: boolean) => Promise<ServerPushSettings>;
  mailStatus: (signal?: AbortSignal) => Promise<ServerMailStatus>;
  testMail: () => Promise<ServerMailTest>;
  overview: (signal?: AbortSignal) => Promise<ServerOverview>;
  operations: (signal?: AbortSignal) => Promise<ServerOperations>;
  users: (query: ServerUsersQuery, signal?: AbortSignal) => Promise<ServerUserPage>;
  user: (id: string, after?: string, signal?: AbortSignal) => Promise<ServerUserDetail>;
  workspaces: (query: ServerWorkspacesQuery, signal?: AbortSignal) => Promise<ServerWorkspacePage>;
  audit: (query: ServerAuditQuery, signal?: AbortSignal) => Promise<ServerAuditPage>;
  role: (id: string, isServerAdmin: boolean) => Promise<void>;
  revokeSessions: (id: string) => Promise<void>;
  /** The link itself comes with this answer alone, where the server sends no mail (D-503): it is kept nowhere. */
  addPerson: (input: ServerPersonRequest) => Promise<PasswordLinkMade>;
  makePasswordLink: (
    userId: string,
    locale: ServerPersonRequest['locale'],
  ) => Promise<PasswordLinkMade>;
  passwordLinks: (after?: string, signal?: AbortSignal) => Promise<ServerPasswordLinkPage>;
  withdrawPasswordLink: (linkId: string) => Promise<void>;
  /** For a person who lost their app and their backup codes (D-504). */
  turnOffTwoFactor: (id: string) => Promise<void>;
  quota: (id: string, quotaBytes: number) => Promise<void>;
  workspaceModule: (id: string, body: ServerWorkspaceModuleRequest) => Promise<void>;
  modules: (signal?: AbortSignal) => Promise<ServerModules>;
  moduleSuspension: (
    id: string,
    body: ServerModuleSuspensionRequest,
  ) => Promise<ServerModuleSuspensionResult>;
} => {
  const call = jsonCaller(fetchFn);
  const read = async <S extends TSchema>(
    path: string,
    schema: S,
    signal?: AbortSignal,
  ): Promise<Static<S>> => {
    const { status, json } = await call('GET', path, undefined, signal);
    if (!Value.Check(schema, json)) throw malformed(status);
    return json;
  };
  const write = async (path: string, body: unknown): Promise<void> => {
    await call('POST', path, body);
  };
  const madeLink = async (path: string, body: unknown): Promise<PasswordLinkMade> => {
    const { status, json } = await call('POST', path, body);
    if (!Value.Check(PasswordLinkMade, json)) throw malformed(status);
    return json;
  };
  return {
    addPerson: async (input) => await madeLink('/api/server/people', input),
    makePasswordLink: async (userId, locale) =>
      await madeLink(`/api/server/users/${encodeURIComponent(userId)}/password-link`, { locale }),
    passwordLinks: async (after, signal) =>
      await read(
        `/api/server/password-links?${queryString({ after, limit: PASSWORD_LINKS_SHOWN })}`,
        ServerPasswordLinkPage,
        signal,
      ),
    withdrawPasswordLink: async (linkId): Promise<void> => {
      await call('DELETE', `/api/server/password-links/${encodeURIComponent(linkId)}`);
    },
    backups: async (signal) => await read('/api/server/backups', ServerBackupStatus, signal),
    preferences: async (signal) => await read('/api/server/preferences', ServerPreferences, signal),
    savePreferences: async (input): Promise<void> => {
      await write('/api/server/preferences', input);
    },
    admission: async (id, decision): Promise<void> => {
      await write(`/api/server/users/${encodeURIComponent(id)}/admission`, { decision });
    },
    waitingLetters: async (signal) =>
      await read('/api/server/waiting-letters', ServerWaitingLetters, signal),
    setWaitingLetters: async (on): Promise<ServerWaitingLetters> => {
      const { status, json } = await call('PUT', '/api/server/waiting-letters', { on });
      if (!Value.Check(ServerWaitingLetters, json)) throw malformed(status);
      return json;
    },
    approveAccounts: async (userIds, signal): Promise<ServerBatchApprovalResponse> => {
      const { status, json } = await call('POST', '/api/server/users/approve', { userIds }, signal);
      if (!Value.Check(ServerBatchApprovalResponse, json)) throw malformed(status);
      return json;
    },
    pushSettings: async (signal) => await read('/api/server/push', ServerPushSettings, signal),
    savePushSettings: async (enabled): Promise<ServerPushSettings> => {
      const { status, json } = await call('PUT', '/api/server/push', { enabled });
      if (!Value.Check(ServerPushSettings, json)) throw malformed(status);
      return json;
    },
    mailStatus: async (signal) => await read('/api/server/mail-test', ServerMailStatus, signal),
    testMail: async (): Promise<ServerMailTest> => {
      const { status, json } = await call('POST', '/api/server/mail-test', {});
      if (!Value.Check(ServerMailTest, json)) throw malformed(status);
      return json;
    },
    overview: async (signal) => await read('/api/server/overview', ServerOverview, signal),
    operations: async (signal) => await read('/api/server/operations', ServerOperations, signal),
    users: async (query, signal) =>
      await read(`/api/server/users?${queryString(query)}`, ServerUserPage, signal),
    user: async (id, after, signal) =>
      await read(
        `/api/server/users/${encodeURIComponent(id)}?${queryString({ after })}`,
        ServerUserDetail,
        signal,
      ),
    workspaces: async (query, signal) =>
      await read(`/api/server/workspaces?${queryString(query)}`, ServerWorkspacePage, signal),
    audit: async (query, signal) =>
      await read(`/api/server/audit?${queryString(query)}`, ServerAuditPage, signal),
    role: async (id, isServerAdmin): Promise<void> => {
      await write(`/api/server/users/${encodeURIComponent(id)}/admin`, { isServerAdmin });
    },
    revokeSessions: async (id): Promise<void> => {
      await write(`/api/server/users/${encodeURIComponent(id)}/revoke-sessions`, {});
    },
    turnOffTwoFactor: async (id): Promise<void> => {
      await write(`/api/server/users/${encodeURIComponent(id)}/two-factor/off`, {});
    },
    quota: async (id, quotaBytes): Promise<void> => {
      await write(`/api/server/workspaces/${encodeURIComponent(id)}/quota`, { quotaBytes });
    },
    workspaceModule: async (id, body): Promise<void> => {
      await write(`/api/server/workspaces/${encodeURIComponent(id)}/modules`, body);
    },
    modules: async (signal) => await read('/api/server/modules', ServerModules, signal),
    moduleSuspension: async (id, body): Promise<ServerModuleSuspensionResult> => {
      const { status, json } = await call(
        'POST',
        `/api/server/modules/${encodeURIComponent(id)}/suspension`,
        body,
      );
      if (!Value.Check(ServerModuleSuspensionResult, json)) throw malformed(status);
      return json;
    },
  };
};
