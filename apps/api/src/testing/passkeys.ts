/**
 * A person's passkey for a test: the bare row, for what happens to it, which no authenticator made and which signs nobody in
 * (`aPasskeyRow`); and one a software authenticator holds, added by the real check of a registration (`aHeldPasskey`).
 */
import type { Executor } from '@purlay/db';
import {
  checkedPasskeyAddition,
  passkeyAdditionOptions,
  type NewPasskey,
} from '../modules/auth/passkey-ceremony';
import { aSoftwareAuthenticator, type SoftwareAuthenticator } from './software-authenticator';

export interface PasskeyRow {
  readonly id: string;
  readonly credentialId: string;
  readonly publicKey: Buffer;
}

interface RowOptions {
  readonly rpId?: string;
  readonly name?: string | null;
}

const insertPasskey = async (
  executor: Executor,
  userId: string,
  key: NewPasskey,
  { rpId = 'localhost', name = null }: RowOptions,
): Promise<PasskeyRow> => {
  const { id } = await executor
    .insertInto('passkeys')
    .values({
      user_id: userId,
      credential_id: key.credentialId,
      public_key: key.publicKey,
      counter: key.counter,
      backup_eligible: key.backupEligible,
      transports: [...key.transports],
      rp_id: rpId,
      name,
      last_sign_in_at: null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id, credentialId: key.credentialId, publicKey: key.publicKey };
};

export const aPasskeyRow = async (
  executor: Executor,
  userId: string,
  options: RowOptions = {},
): Promise<PasskeyRow> =>
  await insertPasskey(
    executor,
    userId,
    {
      credentialId: Buffer.from(crypto.randomUUID()).toString('base64url'),
      publicKey: Buffer.from(`key-${crypto.randomUUID()}`),
      counter: 0,
      backupEligible: false,
      transports: ['internal'],
    },
    options,
  );

export interface HeldPasskey extends PasskeyRow {
  readonly device: SoftwareAuthenticator;
}

/** A key the person's device made for the server at `origin`. */
export const aHeldPasskey = async (
  executor: Executor,
  userId: string,
  origin: string,
  made: Omit<Parameters<typeof aSoftwareAuthenticator>[0], 'origin'> = {},
): Promise<HeldPasskey> => {
  const party = { host: new URL(origin).hostname, origin };
  const device = aSoftwareAuthenticator({ origin, ...made });
  const person = { userId, email: 'holder@example.test', displayName: 'Holder' };
  const asked = await passkeyAdditionOptions(party, person, []);
  const key = await checkedPasskeyAddition(party, asked.challenge, device.register(asked));
  if (key === undefined) throw new Error('the key was not taken');
  return { ...(await insertPasskey(executor, userId, key, { rpId: party.host })), device };
};
