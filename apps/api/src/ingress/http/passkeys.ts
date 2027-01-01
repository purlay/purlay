/**
 * The caller's own passkeys over HTTP (#2517, D-566): one asked for, added, named and removed. Validated, handed to `modules/auth`,
 * and answered. `GET /api/me/sign-in` lists them (`my-sign-in.ts`).
 */
import { Value } from '@sinclair/typebox/value';
import {
  PasskeyAdditionRequest,
  PasskeyOptionsRequest,
  PasskeyRemovalRequest,
  PasskeyRename,
  Uuid,
  type Passkey,
  type PasskeyCreationOptions,
  type RemovedPasskey,
} from '@purlay/types';
import { recordServerAudit } from '../../modules/audit/server-audit';
import { passkeyPartyOf, type PasskeyParty } from '../../modules/auth/passkey-party';
import {
  addPasskey,
  askPasskeyAddition,
  passkeyNotFound,
  renamePasskey,
} from '../../modules/auth/passkeys';
import { removePasskey } from '../../modules/auth/remove-passkey';
import type { Network } from '../../platform/client-key';
import { AppError } from '../../platform/errors';
import type { AuthDependencies, SignOutDependencies } from './auth';
import { requireIndependentSession } from './session';
import { signInServerOf } from './sign-in-server';
import { IN_CHARACTERS, validated } from './validate';

type PasskeyRoute = Pick<AuthDependencies, 'auth' | 'database' | 'clock' | 'config' | 'log'>;

/** The party of this server's passkeys; where it takes none there is no such route, as `GET /api/auth/methods` says. */
const partyOf = ({ auth, config }: PasskeyRoute): PasskeyParty => {
  const party = passkeyPartyOf(config.APP_URL);
  if (auth.providers.passkeyHost === null || party === null)
    throw new AppError({ code: 'ROUTE_NOT_FOUND', message: 'No such route.' });
  return party;
};

/** `POST /api/me/passkeys/options` — the proof, for what the device is asked. */
export const askMyPasskeyOptions = async (
  dependencies: PasskeyRoute,
  request: Request,
  body: unknown,
  network: Network,
): Promise<PasskeyCreationOptions> => {
  const party = partyOf(dependencies);
  const { auth, database, clock, log } = dependencies;
  const { userId, sessionId } = await requireIndependentSession(auth, request);
  return await askPasskeyAddition(
    { party, database, clock, log, secret: auth.librarySecret, turns: auth.passwordTurns },
    { userId, sessionId, network, signal: request.signal },
    validated(PasskeyOptionsRequest, body),
  );
};

/** `POST /api/me/passkeys` — the device's answer, read by the ceremony, which takes only what stands. */
export const addMyPasskey = async (
  dependencies: PasskeyRoute,
  request: Request,
  body: unknown,
): Promise<Passkey> => {
  const party = partyOf(dependencies);
  const { auth, database, clock } = dependencies;
  const caller = await requireIndependentSession(auth, request);
  // Before the challenge is spent: a request the contract does not describe is no answer.
  const answer = validated(PasskeyAdditionRequest, body);
  return await addPasskey(
    {
      party,
      database,
      clock,
      server: signInServerOf(auth),
      trail: async (transaction, userId) => {
        await recordServerAudit(transaction, clock, {
          actorUserId: userId,
          action: 'account.passkey_added',
          targetUserId: userId,
        });
      },
      tell: async (userId) => {
        await auth.tellPasskey(userId, 'added');
      },
    },
    caller,
    answer,
  );
};

/** `PATCH /api/me/passkeys/:passkeyId` — what the caller calls a key of their own. */
export const renameMyPasskey = async (
  dependencies: PasskeyRoute,
  request: Request,
  passkeyId: string,
  body: unknown,
): Promise<void> => {
  partyOf(dependencies);
  const { userId } = await requireIndependentSession(dependencies.auth, request);
  const { name } = validated(PasskeyRename, body, IN_CHARACTERS);
  if (!Value.Check(Uuid, passkeyId)) throw passkeyNotFound();
  await renamePasskey(dependencies.database, userId, passkeyId, name.trim());
};

/**
 * `POST /api/me/passkeys/:passkeyId/remove` — a key of the caller's own stops signing in. Not asked whether the server takes
 * passkeys: one it takes no more is still the caller's to remove.
 */
export const removeMyPasskey = async (
  { auth, database, clock, log, bus }: SignOutDependencies,
  request: Request,
  passkeyId: string,
  body: unknown,
  network: Network,
): Promise<RemovedPasskey> => {
  const { userId, sessionId } = await requireIndependentSession(auth, request);
  const sent = validated(PasskeyRemovalRequest, body);
  if (!Value.Check(Uuid, passkeyId)) throw passkeyNotFound();
  return await removePasskey(
    {
      database,
      clock,
      log,
      bus,
      server: signInServerOf(auth),
      secret: auth.librarySecret,
      turns: auth.passwordTurns,
      trail: async (transaction, actor) => {
        await recordServerAudit(transaction, clock, {
          actorUserId: actor,
          action: 'account.passkey_removed',
          targetUserId: actor,
        });
      },
      tell: async (userId) => {
        await auth.tellPasskey(userId, 'removed');
      },
    },
    { userId, sessionId, network, signal: request.signal },
    passkeyId,
    sent,
  );
};
