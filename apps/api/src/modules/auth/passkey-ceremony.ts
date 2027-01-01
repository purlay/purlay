/**
 * Both ceremonies of a passkey (#2517, D-566): what a device is asked for, and whether its answer stands. The cryptography is
 * `@simplewebauthn/server`'s. Nothing is read or written here: whoever calls keeps the challenge, spends it before it asks
 * for a check, and judges what only the key's own row can say, its counter and its backup flag, with that row held.
 *
 * An answer that does not stand is `undefined` and nothing more: the library's words quote what was sent.
 */
import { Type, type Static, type TString } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { FromClient } from '@purlay/types';
import type * as WebAuthn from '@simplewebauthn/server';
import type {
  AuthenticatorTransport,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import type { PasskeyParty } from './passkey-party';

/**
 * The library, read at the first ceremony and not as the server starts: with its certificates' parsers it holds some 8 MiB, and a
 * server whose people have no passkey would keep them for nothing (PRD.md §5).
 */
const library = async (): Promise<typeof WebAuthn> => await import('@simplewebauthn/server');

/** EdDSA, ES256 and RS256. Named here, since the library's own default follows what the runtime can do. */
const ALGORITHMS = [-8, -7, -257];

/** How long a challenge waits for its answer, and how long the browser is told to ask for one. */
export const PASSKEY_CHALLENGE_MS = 5 * 60 * 1000;

/** The name the device files the key under, beside the host. */
const PARTY_NAME = 'Purlay';

/** As `passkeys` bounds them (0147). */
const CREDENTIAL_ID_MAX_LENGTH = 1364;
const PUBLIC_KEY_MAX_BYTES = 2048;

const TRANSPORTS: ReadonlySet<string> = new Set<AuthenticatorTransport>([
  'ble',
  'hybrid',
  'internal',
  'nfc',
  'usb',
]);

const base64url = (maxLength: number): TString =>
  Type.String({ pattern: '^[A-Za-z0-9_-]+$', minLength: 1, maxLength });

const CredentialId = base64url(CREDENTIAL_ID_MAX_LENGTH);

/** A device's answer to a sign-in, as `PasskeySignInRequest` declares it: a field it does not name is refused (D-57). */
const SentAnswer = FromClient({
  id: CredentialId,
  rawId: CredentialId,
  type: Type.Literal('public-key'),
  response: FromClient({
    clientDataJSON: base64url(4096),
    authenticatorData: base64url(4096),
    signature: base64url(2048),
    userHandle: Type.Optional(Type.Union([base64url(128), Type.Null()])),
  }),
});

/** A device's answer to an addition, the same way. */
const SentAddition = Type.Object({
  id: CredentialId,
  rawId: CredentialId,
  type: Type.Literal('public-key'),
  response: Type.Object({
    clientDataJSON: base64url(4096),
    attestationObject: base64url(32_768),
    transports: Type.Optional(Type.Array(Type.String({ maxLength: 32 }), { maxItems: 16 })),
  }),
});

export interface PasskeyAnswer {
  readonly id: string;
  readonly response: Omit<Static<typeof SentAnswer>['response'], 'userHandle'> & {
    readonly userHandle: string | undefined;
  };
}

/** What `passkeys` keeps of a key a device made. */
export interface NewPasskey {
  readonly credentialId: string;
  readonly publicKey: Buffer;
  readonly counter: number;
  readonly backupEligible: boolean;
  readonly transports: readonly string[];
}

/** What a device said as it signed, for whoever holds the key's row. */
export interface SignedPasskeyAnswer {
  readonly counter: number;
  readonly backupEligible: boolean;
}

/** The person as their keys know them: the 16 bytes of their id, which say nothing of them. */
const handleOf = (userId: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(Buffer.from(userId.replaceAll('-', ''), 'hex'));

/**
 * Whether the handle a key answered with is this person's. It has to be there: nobody was named before the key was asked, so
 * the device's word on whom the key is for is compared with the server's (WebAuthn, "Verifying an Authentication Assertion").
 */
export const namesPerson = (userHandle: string | undefined, userId: string): boolean =>
  userHandle !== undefined && Buffer.from(userHandle, 'base64url').equals(handleOf(userId));

/**
 * What `check` found, where the library is satisfied with the answer and the browser says that the page stood in no frame of
 * another origin. The library asks for that only where the browser names the outer page too, which not every one does; here
 * both ceremonies are for the product's own page alone. What the library throws is what it found wrong.
 */
const unlessRefused = async <T>(
  clientDataJSON: string,
  check: () => Promise<T | undefined>,
): Promise<T | undefined> => {
  try {
    const found = await check();
    const { decodeClientDataJSON } = await import('@simplewebauthn/server/helpers');
    const { crossOrigin } = decodeClientDataJSON(clientDataJSON);
    return (crossOrigin ?? false) ? undefined : found;
  } catch {
    return undefined;
  }
};

/** Asks a device for a key of the person's own, and not where it holds one of `held` already. */
export const passkeyAdditionOptions = async (
  party: PasskeyParty,
  person: { readonly userId: string; readonly email: string; readonly displayName: string },
  held: readonly { readonly credentialId: string; readonly transports: readonly string[] }[],
): Promise<PublicKeyCredentialCreationOptionsJSON> => {
  const { generateRegistrationOptions } = await library();
  return await generateRegistrationOptions({
    rpName: PARTY_NAME,
    rpID: party.host,
    userID: handleOf(person.userId),
    userName: person.email,
    userDisplayName: person.displayName,
    timeout: PASSKEY_CHALLENGE_MS,
    attestationType: 'none',
    supportedAlgorithmIDs: ALGORITHMS,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    excludeCredentials: held.map(({ credentialId, transports }) => ({
      id: credentialId,
      transports: knownTransports(transports),
    })),
  });
};

/** The ways of reaching a device that WebAuthn names, each once. */
const knownTransports = (said: readonly string[]): AuthenticatorTransport[] =>
  [...new Set(said)].filter((each): each is AuthenticatorTransport => TRANSPORTS.has(each));

/** The key a device made in answer to `challenge`; nothing where the answer does not stand. */
export const checkedPasskeyAddition = async (
  party: PasskeyParty,
  challenge: string,
  body: unknown,
): Promise<NewPasskey | undefined> => {
  if (!Value.Check(SentAddition, body)) return undefined;
  const { id, rawId, type, response } = body;
  return await unlessRefused(response.clientDataJSON, async () => {
    const { verifyRegistrationResponse } = await library();
    const { verified, registrationInfo: made } = await verifyRegistrationResponse({
      response: {
        id,
        rawId,
        type,
        clientExtensionResults: {},
        response: {
          clientDataJSON: response.clientDataJSON,
          attestationObject: response.attestationObject,
        },
      },
      expectedChallenge: challenge,
      expectedOrigin: party.origin,
      expectedRPID: party.host,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    // The name the device signed is the one that is kept; the one beside it is only what the page said.
    if (!verified || made.credential.id !== id) return undefined;
    if (made.credential.publicKey.length > PUBLIC_KEY_MAX_BYTES) return undefined;
    return {
      credentialId: made.credential.id,
      publicKey: Buffer.from(made.credential.publicKey),
      counter: made.credential.counter,
      backupEligible: made.credentialDeviceType === 'multiDevice',
      transports: knownTransports(response.transports ?? []),
    };
  });
};

/** Asks for any key of this host. It names none and nobody, so it says nothing of who has an account. */
export const passkeySignInOptions = async (
  party: PasskeyParty,
): Promise<PublicKeyCredentialRequestOptionsJSON> => {
  const { generateAuthenticationOptions } = await library();
  return await generateAuthenticationOptions({
    rpID: party.host,
    timeout: PASSKEY_CHALLENGE_MS,
    userVerification: 'required',
  });
};

/** What was sent, read as an answer; nothing where it is none. */
export const passkeyAnswerOf = (body: unknown): PasskeyAnswer | undefined => {
  if (!Value.Check(SentAnswer, body) || body.id !== body.rawId) return undefined;
  const { clientDataJSON, authenticatorData, signature, userHandle } = body.response;
  return {
    id: body.id,
    response: { clientDataJSON, authenticatorData, signature, userHandle: userHandle ?? undefined },
  };
};

/**
 * What the device said, where `key` signed it in answer to `challenge`, on this server's page, for its host, and after the
 * device had verified its user. Its counter is not judged here: another sign-in may be writing the one that is kept.
 */
export const checkedPasskeyAnswer = async (
  party: PasskeyParty,
  challenge: string,
  answer: PasskeyAnswer,
  key: Pick<NewPasskey, 'credentialId' | 'publicKey'>,
): Promise<SignedPasskeyAnswer | undefined> =>
  await unlessRefused(answer.response.clientDataJSON, async () => {
    const { clientDataJSON, authenticatorData, signature } = answer.response;
    const { verifyAuthenticationResponse } = await library();
    const { verified, authenticationInfo: said } = await verifyAuthenticationResponse({
      response: {
        id: answer.id,
        rawId: answer.id,
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON, authenticatorData, signature },
      },
      expectedChallenge: challenge,
      expectedOrigin: party.origin,
      expectedRPID: party.host,
      requireUserVerification: true,
      credential: {
        id: key.credentialId,
        publicKey: new Uint8Array(key.publicKey),
        // Below every counter, so the library leaves the comparison to the caller.
        counter: 0,
      },
    });
    return verified
      ? { counter: said.newCounter, backupEligible: said.credentialDeviceType === 'multiDevice' }
      : undefined;
  });
