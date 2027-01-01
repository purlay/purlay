/** A person's passkey as its row, for tests of what happens to it: no authenticator made it, so it signs nobody in. */
import type { Executor } from '@purlay/db';

export interface PasskeyRow {
  readonly credentialId: string;
  readonly publicKey: Buffer;
}

export const aPasskeyRow = async (
  executor: Executor,
  userId: string,
  { rpId = 'localhost', name = null }: { rpId?: string; name?: string | null } = {},
): Promise<PasskeyRow> => {
  const credentialId = Buffer.from(crypto.randomUUID()).toString('base64url');
  const publicKey = Buffer.from(`key-${crypto.randomUUID()}`);
  await executor
    .insertInto('passkeys')
    .values({
      user_id: userId,
      credential_id: credentialId,
      public_key: publicKey,
      counter: 0,
      backup_eligible: false,
      transports: ['internal'],
      rp_id: rpId,
      name,
      last_sign_in_at: null,
    })
    .execute();
  return { credentialId, publicKey };
};
