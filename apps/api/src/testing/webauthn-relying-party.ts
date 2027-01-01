/**
 * The server's half of a WebAuthn ceremony, as a program the browser test runs under Bun (`docs/spikes/webauthn.md`, #2517).
 *
 *   bun --no-env-file run apps/api/src/testing/webauthn-relying-party.ts '<request as JSON>'
 *
 * Playwright's tests run in Node, and what has to be shown is that the library verifies on the runtime this product runs on.
 * So the test drives the browser and this process does the cryptography. It answers with one JSON line: what the library made,
 * or `refused` with its words. It holds no state; the caller keeps the challenge and the credential.
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';

/** EdDSA, ES256, RS256: named here because the library's default follows what the runtime can do. */
const ALGORITHMS = [-8, -7, -257];

interface Party {
  readonly rpID: string;
  readonly origin: string;
}

interface StoredCredential {
  readonly id: string;
  /** base64url of the COSE key the registration gave. */
  readonly publicKey: string;
  readonly counter: number;
}

type UserVerification = 'required' | 'discouraged';

export type RelyingPartyRequest =
  | {
      readonly op: 'registration-options';
      readonly party: Party;
      readonly userId: string;
      readonly userName: string;
      readonly userVerification: UserVerification;
      readonly exclude: readonly string[];
    }
  | {
      readonly op: 'verify-registration';
      readonly party: Party;
      readonly challenge: string;
      readonly response: RegistrationResponseJSON;
    }
  | {
      readonly op: 'authentication-options';
      readonly party: Party;
      readonly userVerification: UserVerification;
    }
  | {
      readonly op: 'verify-authentication';
      readonly party: Party;
      readonly challenge: string;
      readonly response: AuthenticationResponseJSON;
      readonly credential: StoredCredential;
    };

const answer = async (request: RelyingPartyRequest): Promise<object> => {
  const { rpID, origin } = request.party;
  switch (request.op) {
    case 'registration-options':
      return {
        options: await generateRegistrationOptions({
          rpName: 'Purlay',
          rpID,
          userName: request.userName,
          userID: new Uint8Array(Buffer.from(request.userId.replaceAll('-', ''), 'hex')),
          attestationType: 'none',
          supportedAlgorithmIDs: ALGORITHMS,
          excludeCredentials: request.exclude.map((id) => ({ id })),
          authenticatorSelection: {
            residentKey: 'required',
            userVerification: request.userVerification,
          },
        }),
      };
    case 'verify-registration': {
      const { verified, registrationInfo } = await verifyRegistrationResponse({
        response: request.response,
        expectedChallenge: request.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        supportedAlgorithmIDs: ALGORITHMS,
      });
      if (!verified) return { verified };
      const { credential, userVerified, credentialDeviceType, credentialBackedUp } =
        registrationInfo;
      return {
        verified,
        userVerified,
        credentialDeviceType,
        credentialBackedUp,
        credential: {
          id: credential.id,
          publicKey: Buffer.from(credential.publicKey).toString('base64url'),
          counter: credential.counter,
        },
      };
    }
    case 'authentication-options':
      return {
        options: await generateAuthenticationOptions({
          rpID,
          userVerification: request.userVerification,
        }),
      };
    case 'verify-authentication': {
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response: request.response,
        expectedChallenge: request.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: request.credential.id,
          publicKey: new Uint8Array(Buffer.from(request.credential.publicKey, 'base64url')),
          counter: request.credential.counter,
        },
      });
      return {
        verified,
        newCounter: authenticationInfo.newCounter,
        userVerified: authenticationInfo.userVerified,
        credentialDeviceType: authenticationInfo.credentialDeviceType,
        credentialBackedUp: authenticationInfo.credentialBackedUp,
      };
    }
  }
};

if (import.meta.main) {
  const request = JSON.parse(process.argv[2] ?? '') as RelyingPartyRequest;
  // A refusal of the library is an answer; the test asserts its words, so a fault of another kind cannot pass for one.
  const said = await answer(request).catch((error: unknown) => ({
    refused: error instanceof Error ? error.message : String(error),
  }));
  process.stdout.write(`${JSON.stringify({ bun: Bun.version, ...said })}\n`);
}
