/**
 * An administrator's link to choose a password over HTTP (D-503): the console's four acts, guarded as every route of the
 * server's administrator is, and the two of the page the link opens, which anybody with the link may ask.
 */
import {
  PasswordLinkConsume,
  PasswordLinkToken,
  ServerPasswordLinkRequest,
  ServerPasswordLinksQuery,
  ServerPersonRequest,
  Uuid,
  type PasswordLinkMade,
  type PasswordLinkPreview,
  type ServerPasswordLinkPage,
} from '@purlay/types';
import {
  consumePasswordLink,
  previewPasswordLink,
  type PasswordLinkUseDependencies,
} from '../../modules/administration/password-link-use';
import {
  listPasswordLinks,
  makePasswordLink,
  makePersonLink,
  withdrawPasswordLink,
} from '../../modules/administration/password-links';
import { requireServerAdmin } from '../../modules/auth/server-administrator';
import type { Network } from '../../platform/client-key';
import type { Config } from '../../platform/config';
import { publication, publishAfterCommit, publishSessionsEnded } from '../../platform/events';
import { atomicallyOn } from '../../platform/transactions';
import type { AccountDependencies } from './accounts';
import type { Asker } from '../../modules/auth/password-turns';
import { IN_CHARACTERS, queryOf, validated } from './validate';

export interface PasswordLinkRouteDependencies extends AccountDependencies {
  readonly config: Pick<Config, 'APP_URL'>;
}

const linksOf = (deps: PasswordLinkRouteDependencies): PasswordLinkUseDependencies => ({
  database: deps.database,
  clock: deps.clock,
  log: deps.log,
  auth: deps.auth,
  appUrl: deps.config.APP_URL,
  passwordsOn: deps.auth.signInPolicy.passwordSignIn,
  outbox: deps.auth.passwordReset?.outbox,
  sessionsEnded: async (ended): Promise<void> => {
    await publishAfterCommit(deps.log, [
      [publication('SESSION_ENDED', () => publishSessionsEnded(deps.bus, deps.clock, ended))],
    ]);
  },
});

/** `POST /api/server/users/:userId/password-link` */
export const makeAccountPasswordLink = async (
  deps: PasswordLinkRouteDependencies,
  request: Request,
  userId: string,
  body: unknown,
): Promise<PasswordLinkMade> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, userId);
  return await makePasswordLink(
    linksOf(deps),
    admin,
    id,
    validated(ServerPasswordLinkRequest, body),
  );
};

/** `POST /api/server/people` */
export const addPerson = async (
  deps: PasswordLinkRouteDependencies,
  request: Request,
  body: unknown,
): Promise<PasswordLinkMade> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  return await makePersonLink(
    linksOf(deps),
    admin,
    validated(ServerPersonRequest, body, IN_CHARACTERS),
  );
};

/** `GET /api/server/password-links` */
export const readPasswordLinks = async (
  deps: PasswordLinkRouteDependencies,
  request: Request,
): Promise<ServerPasswordLinkPage> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const query = validated(
    ServerPasswordLinksQuery,
    queryOf(new URL(request.url), { numbers: ['limit'] }),
  );
  return await listPasswordLinks(linksOf(deps), admin, query);
};

/** `DELETE /api/server/password-links/:linkId` */
export const deletePasswordLink = async (
  deps: PasswordLinkRouteDependencies,
  request: Request,
  linkId: string,
): Promise<void> => {
  const admin = await requireServerAdmin(deps.auth, deps.database, request.headers);
  const id = validated(Uuid, linkId);
  await atomicallyOn(deps.database)(async (transaction) => {
    await withdrawPasswordLink(transaction, deps.clock, admin, id);
  });
};

/** `POST /auth/password-link/preview` — whose password it is, shown before one is chosen. */
export const previewLink = async (
  deps: PasswordLinkRouteDependencies,
  body: unknown,
  client: Network,
): Promise<PasswordLinkPreview> =>
  await previewPasswordLink(linksOf(deps), validated(PasswordLinkToken, body).token, client);

/** `POST /auth/password-link/consume` — the link spent with the password chosen. */
export const consumeLink = async (
  deps: PasswordLinkRouteDependencies,
  body: unknown,
  asker: Asker,
): Promise<void> => {
  await consumePasswordLink(
    linksOf(deps),
    validated(PasswordLinkConsume, body, IN_CHARACTERS),
    asker,
  );
};
