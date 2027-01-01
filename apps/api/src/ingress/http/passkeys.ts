/**
 * The caller's own passkeys over HTTP (#2517, D-566): one asked for and added. Validated, handed to `modules/auth`, and
 * answered. `GET /api/me/sign-in` lists them (`my-sign-in.ts`).
 */
import { PasskeyOptionsRequest, type Passkey, type PasskeyCreationOptions } from '@purlay/types';
import { passkeyPartyOf, type PasskeyParty } from '../../modules/auth/passkey-party';
import { tellPasskeyAdded } from '../../modules/auth/passkey-letters';
import { addPasskey, askPasskeyAddition } from '../../modules/auth/passkeys';
import type { Network } from '../../platform/client-key';
import { AppError } from '../../platform/errors';
import type { AuthDependencies } from './auth';
import { requireIndependentSession } from './session';
import { signInServerOf } from './sign-in-server';
import { validated } from './validate';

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
  const { auth, database, clock, log, config } = dependencies;
  const caller = await requireIndependentSession(auth, request);
  return await addPasskey(
    {
      party,
      database,
      clock,
      server: signInServerOf(auth),
      tell: async (userId) => {
        const outbox = auth.passwordReset?.outbox;
        await tellPasskeyAdded({ database, log, appUrl: config.APP_URL, outbox }, userId);
      },
    },
    caller,
    body,
  );
};
