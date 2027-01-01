/**
 * Passkeys before anything is built on them (#2517, `docs/spikes/webauthn.md`): a registration and a sign-in signed by
 * Playwright's virtual authenticator, through the browser library in the page, verified by the server library under Bun
 * (`apps/api/src/testing/webauthn-relying-party.ts`). No screen and no route of the product is used: the page is a blank
 * one of the server's origin.
 *
 * What is asserted about the authenticator itself (its flags, its counter, what it cannot refuse) is what the tests of the
 * feature will have to work around, so a newer Playwright that changes it is told here first.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { expect, test, type Page } from '@playwright/test';

const ROOT = join(import.meta.dirname, '../../..');
/** The library's own bundle for a page with no build step: it defines `SimpleWebAuthnBrowser`. */
const LIBRARY = fileURLToPath(
  new URL('../dist/bundle/index.umd.min.js', import.meta.resolve('@simplewebauthn/browser')),
);
const PINNED_BUN = (
  JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { packageManager: string }
).packageManager.replace(/^bun@/, '');

const USER = { userId: '01997d2e-8a4c-7c31-9f2a-1b6f0e4d5a77', userName: 'ayse@example.test' };
/** The same sixteen bytes, as the authenticator hands them back. */
const USER_HANDLE = Buffer.from(USER.userId.replaceAll('-', ''), 'hex').toString('base64url');

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const BACKUP_ELIGIBLE = 0x08;
const ATTESTED_CREDENTIAL = 0x40;

interface Party {
  readonly rpID: string;
  readonly origin: string;
}

interface Credential {
  readonly id: string;
  readonly publicKey: string;
  readonly counter: number;
}

/** One answer of the relying party, each operation filling its own part. */
interface Said {
  readonly bun: string;
  readonly refused?: string;
  readonly options?: unknown;
  readonly verified?: boolean;
  readonly userVerified?: boolean;
  readonly credentialDeviceType?: string;
  readonly credentialBackedUp?: boolean;
  readonly credential?: Credential;
  readonly newCounter?: number;
}

const relyingParty = (request: Readonly<Record<string, unknown>>): Said => {
  const said = JSON.parse(
    execFileSync(
      'bun',
      [
        '--no-env-file',
        'run',
        'apps/api/src/testing/webauthn-relying-party.ts',
        JSON.stringify(request),
      ],
      { cwd: ROOT, encoding: 'utf8', timeout: 20_000 },
    ),
  ) as Said;
  // What the pipeline proves is proved on the pinned runtime, or not at all.
  if (process.env['CI'] !== undefined) expect(said.bun).toBe(PINNED_BUN);
  return said;
};

const openBlankPage = async (page: Page): Promise<Party> => {
  await page.route('**/passkey-spike', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Passkeys</title>' }),
  );
  await page.goto('/passkey-spike');
  await page.addScriptTag({ path: LIBRARY });
  const { origin, hostname } = new URL(page.url());
  return { origin, rpID: hostname };
};

type Ceremony<Response> = { readonly response: Response } | { readonly failed: string };

/** `startRegistration` or `startAuthentication` in the page; a failure comes back as its name. */
const ceremony = <Response>(
  page: Page,
  start: 'startRegistration' | 'startAuthentication',
  optionsJSON: unknown,
): Promise<Ceremony<Response>> =>
  page.evaluate(
    async ([name, options]) => {
      const library = (
        window as unknown as {
          SimpleWebAuthnBrowser: Record<
            string,
            (input: { optionsJSON: unknown }) => Promise<unknown>
          >;
        }
      ).SimpleWebAuthnBrowser;
      try {
        return { response: await library[name as string]?.({ optionsJSON: options }) };
      } catch (error) {
        return { failed: (error as Error).name };
      }
    },
    [start, optionsJSON] as const,
  ) as Promise<Ceremony<Response>>;

const responseOf = <Response>(result: Ceremony<Response>): Response => {
  if ('failed' in result) throw new Error(`the ceremony failed with ${result.failed}`);
  return result.response;
};

/** A ceremony that was run: what was asked, what the page answered and what the relying party is sent. */
interface Run<Options, Response> {
  readonly options: Options;
  readonly response: Response;
  readonly request: Readonly<Record<string, unknown>>;
}

const register = async (
  page: Page,
  party: Party,
  userVerification = 'required',
): Promise<Run<PublicKeyCredentialCreationOptionsJSON, RegistrationResponseJSON>> => {
  const options = relyingParty({
    op: 'registration-options',
    party,
    ...USER,
    userVerification,
    exclude: [],
  }).options as PublicKeyCredentialCreationOptionsJSON;
  const response = responseOf(
    await ceremony<RegistrationResponseJSON>(page, 'startRegistration', options),
  );
  const request = { op: 'verify-registration', party, challenge: options.challenge, response };
  return { options, response, request };
};

const signInOptions = (
  party: Party,
  userVerification = 'required',
): PublicKeyCredentialRequestOptionsJSON =>
  relyingParty({ op: 'authentication-options', party, userVerification })
    .options as PublicKeyCredentialRequestOptionsJSON;

const signIn = async (
  page: Page,
  party: Party,
  credential: Credential,
  userVerification = 'required',
): Promise<Run<PublicKeyCredentialRequestOptionsJSON, AuthenticationResponseJSON>> => {
  const options = signInOptions(party, userVerification);
  const response = responseOf(
    await ceremony<AuthenticationResponseJSON>(page, 'startAuthentication', options),
  );
  const request = {
    op: 'verify-authentication',
    party,
    challenge: options.challenge,
    response,
    credential,
  };
  return { options, response, request };
};

/** The flags and the counter of authenticator data: the byte and the four after the 32 of the relying party's hash. */
const flagsAndCounter = (
  authenticatorData: string | undefined,
): { readonly flags: number; readonly counter: number } => {
  const bytes = Buffer.from(authenticatorData ?? '', 'base64url');
  return { flags: bytes.readUInt8(32), counter: bytes.readUInt32BE(33) };
};

test('a registration and two sign-ins of the virtual authenticator verify in the library', async ({
  page,
  context,
}) => {
  await context.credentials.install();
  const party = await openBlankPage(page);

  const added = await register(page, party);
  // Neither backup flag: to the library this is a key of one device.
  expect(flagsAndCounter(added.response.response.authenticatorData)).toEqual({
    flags: USER_PRESENT | USER_VERIFIED | ATTESTED_CREDENTIAL,
    counter: 0,
  });
  expect(added.response.response.publicKeyAlgorithm).toBe(-7);
  const registered = relyingParty(added.request);
  expect(registered).toMatchObject({
    verified: true,
    userVerified: true,
    credentialDeviceType: 'singleDevice',
    credentialBackedUp: false,
    credential: { id: added.response.id, counter: 0 },
  });
  const key = registered.credential;
  if (key === undefined) throw new Error('the registration gave no credential');

  const first = await signIn(page, party, key);
  expect(first.options.allowCredentials ?? []).toEqual([]);
  expect(first.response.response.userHandle).toBe(USER_HANDLE);
  expect(flagsAndCounter(first.response.response.authenticatorData)).toEqual({
    flags: USER_PRESENT | USER_VERIFIED,
    counter: 1,
  });
  expect(flagsAndCounter(first.response.response.authenticatorData).flags & BACKUP_ELIGIBLE).toBe(
    0,
  );
  expect(relyingParty(first.request)).toMatchObject({
    verified: true,
    newCounter: 1,
    userVerified: true,
  });

  const second = await signIn(page, party, { ...key, counter: 1 });
  expect(relyingParty(second.request)).toMatchObject({ verified: true, newCounter: 2 });

  // The same answer again, against the counter it left behind.
  expect(relyingParty({ ...second.request, credential: { ...key, counter: 2 } }).refused).toMatch(
    /counter value 2 was lower than expected 2/,
  );
  expect(
    relyingParty({ ...second.request, party: { ...party, origin: 'https://evil.example' } })
      .refused,
  ).toMatch(/Unexpected .*response origin/);
  expect(
    relyingParty({ ...added.request, party: { ...party, origin: 'https://evil.example' } }).refused,
  ).toMatch(/Unexpected .*response origin/);
  expect(
    relyingParty({ ...second.request, party: { ...party, rpID: 'other.example' } }).refused,
  ).toMatch(/Unexpected RP ID hash/);
  expect(relyingParty({ ...second.request, challenge: 'b3RoZXI' }).refused).toMatch(
    /Unexpected authentication response challenge/,
  );

  // A signature over other bytes than these: the same key, another answer's.
  const forged = {
    ...second.response,
    response: { ...second.response.response, signature: first.response.response.signature },
  };
  expect(relyingParty({ ...second.request, response: forged })).toMatchObject({ verified: false });
});

test('what the virtual authenticator refuses, and what it cannot', async ({ page, context }) => {
  await context.credentials.install();
  const party = await openBlankPage(page);

  // With nothing to sign with it refuses by the name a cancelled prompt has.
  expect(await ceremony(page, 'startAuthentication', signInOptions(party))).toEqual({
    failed: 'NotAllowedError',
  });

  const added = await register(page, party);
  const again = relyingParty({
    op: 'registration-options',
    party,
    ...USER,
    userVerification: 'required',
    exclude: [added.response.id],
  }).options;
  expect(await ceremony(page, 'startRegistration', again)).toEqual({ failed: 'InvalidStateError' });

  // It ignores the abort signal: a prompt called off still answers, so a test of cancelling cannot rest on it.
  const calledOff = await page.evaluate(async (optionsJSON) => {
    const library = (
      window as unknown as {
        SimpleWebAuthnBrowser: {
          startAuthentication: (input: { optionsJSON: unknown }) => Promise<{ id: string }>;
          WebAuthnAbortService: { cancelCeremony: () => void };
        };
      }
    ).SimpleWebAuthnBrowser;
    const pending = library.startAuthentication({ optionsJSON });
    library.WebAuthnAbortService.cancelCeremony();
    return (await pending).id;
  }, signInOptions(party));
  expect(calledOff).toBe(added.response.id);
});

test('an authenticator that cannot verify its user is refused', async ({
  page,
  context,
  browserName,
}) => {
  // The DevTools protocol is Chromium's, and `context.credentials` always says the user was verified.
  test.skip(browserName !== 'chromium', 'only Chromium has an authenticator without verification');
  const devtools = await context.newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: false,
      isUserVerified: false,
      automaticPresenceSimulation: true,
    },
  });
  const party = await openBlankPage(page);

  // Asked not to insist, the browser lets it through, and the library is what refuses.
  const added = await register(page, party, 'discouraged');
  expect(flagsAndCounter(added.response.response.authenticatorData).flags & USER_VERIFIED).toBe(0);
  expect(relyingParty(added.request).refused).toMatch(/User verification was required/);

  // Asked to insist, as the product will, the browser refuses before the server hears of it.
  const required = relyingParty({
    op: 'registration-options',
    party,
    ...USER,
    userVerification: 'required',
    exclude: [],
  }).options as PublicKeyCredentialCreationOptionsJSON;
  expect(await ceremony(page, 'startRegistration', { ...required, timeout: 2_000 })).toEqual({
    failed: 'NotAllowedError',
  });
});
