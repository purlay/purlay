/**
 * An authenticator in software, for tests of passkeys (#2517, D-566): it makes a key and signs with it as a device does, and
 * lets a test say what a browser's own virtual one cannot (`docs/spikes/webauthn.md`): a counter of zero, a flag unset, a
 * backup flag that changed, another origin. What it answers is what `@simplewebauthn/browser` sends.
 */
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';

/** The algorithms it can sign with, by COSE's number; the last is one the product does not take. */
const ALGORITHMS = { EdDSA: -8, ES256: -7, RS256: -257, ES384: -35 } as const;
type Algorithm = keyof typeof ALGORITHMS;

const FLAG = {
  present: 0x01,
  verified: 0x04,
  backupEligible: 0x08,
  backedUp: 0x10,
  keyInside: 0x40,
};

const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
const sha256 = (bytes: Uint8Array | string): Buffer => createHash('sha256').update(bytes).digest();

type Cbor = number | string | Uint8Array | ReadonlyMap<number | string, Cbor>;

/** As much of CBOR as an attestation and a key take. */
const cbor = (value: Cbor): Buffer => {
  const headed = (major: number, size: number): Buffer => {
    if (size < 24) return Buffer.from([(major << 5) | size]);
    if (size < 256) return Buffer.from([(major << 5) | 24, size]);
    return Buffer.from([(major << 5) | 25, size >> 8, size & 0xff]);
  };
  if (typeof value === 'number') return value < 0 ? headed(1, -1 - value) : headed(0, value);
  if (typeof value === 'string')
    return Buffer.concat([headed(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (value instanceof Uint8Array) return Buffer.concat([headed(2, value.length), value]);
  const pairs = [...value].flatMap(([key, held]) => [cbor(key), cbor(held)]);
  return Buffer.concat([headed(5, value.size), ...pairs]);
};

const pairOf = (algorithm: Algorithm): { publicKey: KeyObject; privateKey: KeyObject } => {
  if (algorithm === 'EdDSA') return generateKeyPairSync('ed25519');
  if (algorithm === 'RS256') return generateKeyPairSync('rsa', { modulusLength: 2048 });
  return generateKeyPairSync('ec', { namedCurve: algorithm === 'ES256' ? 'P-256' : 'P-384' });
};

/** The public key as COSE writes it. */
const coseKey = (algorithm: Algorithm, key: KeyObject): Buffer => {
  const jwk = key.export({ format: 'jwk' });
  const part = (name: 'x' | 'y' | 'n' | 'e'): Buffer => Buffer.from(jwk[name] ?? '', 'base64url');
  const alg: [number, Cbor] = [3, ALGORITHMS[algorithm]];
  if (algorithm === 'EdDSA')
    return cbor(new Map<number, Cbor>([[1, 1], alg, [-1, 6], [-2, part('x')]]));
  if (algorithm === 'RS256')
    return cbor(new Map<number, Cbor>([[1, 3], alg, [-1, part('n')], [-2, part('e')]]));
  const curve = algorithm === 'ES256' ? 1 : 2;
  return cbor(new Map<number, Cbor>([[1, 2], alg, [-1, curve], [-2, part('x')], [-3, part('y')]]));
};

/** What a test may have the device, or the browser before it, say otherwise. */
export interface Said {
  readonly challenge?: string;
  readonly origin?: string;
  /** Whether the page stood in a frame of another origin, as the browser says it. */
  readonly crossOrigin?: boolean;
  readonly rpId?: string;
  readonly type?: string;
  readonly counter?: number;
  readonly userVerified?: boolean;
  readonly backupEligible?: boolean;
  /** base64url; `null` is none. */
  readonly userHandle?: string | null;
}

interface Made {
  readonly origin: string;
  readonly algorithm?: Algorithm;
  readonly backupEligible?: boolean;
  /** One that keeps no counter says 0 for ever, as every synced key does. */
  readonly counts?: boolean;
}

export interface SoftwareAuthenticator {
  readonly credentialId: string;
  /** Answers a registration's options, and keeps whom the key is for. */
  readonly register: (
    options: {
      readonly challenge: string;
      readonly rp: { readonly id?: string };
      readonly user: { readonly id: string };
    },
    said?: Said,
  ) => RegistrationResponseJSON;
  /** Answers a sign-in's options; its counter rises by one each time. */
  readonly answer: (
    options: { readonly challenge: string; readonly rpId?: string },
    said?: Said,
  ) => AuthenticationResponseJSON;
}

export const aSoftwareAuthenticator = ({
  origin,
  algorithm = 'ES256',
  backupEligible = false,
  counts = true,
}: Made): SoftwareAuthenticator => {
  const { publicKey, privateKey } = pairOf(algorithm);
  const id = crypto.getRandomValues(new Uint8Array(32));
  const credentialId = base64url(id);
  let counter = 0;
  let heldFor: string | undefined;

  const clientData = (type: string, challenge: string, said: Said): Buffer =>
    Buffer.from(
      JSON.stringify({
        type: said.type ?? type,
        challenge: said.challenge ?? challenge,
        origin: said.origin ?? origin,
        crossOrigin: said.crossOrigin ?? false,
      }),
    );

  const authenticatorData = (
    rpId: string,
    said: Said,
    key: Uint8Array = Buffer.alloc(0),
  ): Buffer => {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(said.counter ?? counter);
    const flags =
      FLAG.present |
      (said.userVerified === false ? 0 : FLAG.verified) |
      ((said.backupEligible ?? backupEligible) ? FLAG.backupEligible | FLAG.backedUp : 0) |
      (key.length === 0 ? 0 : FLAG.keyInside);
    return Buffer.concat([sha256(said.rpId ?? rpId), Buffer.from([flags]), count, key]);
  };

  return {
    credentialId,
    register: (options, said = {}): RegistrationResponseJSON => {
      heldFor = options.user.id;
      const size = Buffer.alloc(2);
      size.writeUInt16BE(id.length);
      const key = Buffer.concat([Buffer.alloc(16), size, id, coseKey(algorithm, publicKey)]);
      const attestation = new Map<string, Cbor>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, Cbor>()],
        ['authData', authenticatorData(options.rp.id ?? '', said, key)],
      ]);
      return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: base64url(clientData('webauthn.create', options.challenge, said)),
          attestationObject: base64url(cbor(attestation)),
          transports: ['internal', 'hybrid'],
        },
      };
    },
    answer: (options, said = {}): AuthenticationResponseJSON => {
      if (counts) counter += 1;
      const data = authenticatorData(options.rpId ?? '', said);
      const client = clientData('webauthn.get', options.challenge, said);
      const digest = algorithm === 'EdDSA' ? null : algorithm === 'ES384' ? 'sha384' : 'sha256';
      const userHandle = said.userHandle === undefined ? heldFor : said.userHandle;
      return {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: base64url(client),
          authenticatorData: base64url(data),
          signature: base64url(sign(digest, Buffer.concat([data, sha256(client)]), privateKey)),
          ...(userHandle === undefined || userHandle === null ? {} : { userHandle }),
        },
      };
    },
  };
};
