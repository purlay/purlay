/**
 * Both ceremonies of a passkey (#2517, D-566), answered by an authenticator in software: what the options ask a device for,
 * and that an answer is believed only whole. No database: what is read and written round them is `passkey-sign-in.ts`'s.
 */
import { describe, expect, test } from 'bun:test';
import { aSoftwareAuthenticator, type Said } from '../../testing/software-authenticator';
import {
  checkedPasskeyAddition,
  checkedPasskeyAnswer,
  namesPerson,
  passkeyAdditionOptions,
  passkeyAnswerOf,
  passkeySignInOptions,
  type NewPasskey,
  type PasskeyAnswer,
} from './passkey-ceremony';

const PARTY = { host: 'purlay.test', origin: 'https://purlay.test' };
const PERSON = {
  userId: '0190a0b0-c0d0-7000-8000-00000000abcd',
  email: 'ada@example.test',
  displayName: 'Ada Öztürk',
};

const added = async (
  device = aSoftwareAuthenticator({ origin: PARTY.origin }),
  said: Said = {},
): Promise<NewPasskey | undefined> => {
  const options = await passkeyAdditionOptions(PARTY, PERSON, []);
  return await checkedPasskeyAddition(PARTY, options.challenge, device.register(options, said));
};

const readAnswer = (body: unknown): PasskeyAnswer => {
  const answer = passkeyAnswerOf(body);
  if (answer === undefined) throw new Error('no answer');
  return answer;
};

describe('adding a passkey', () => {
  test('the options ask for a key that is found without a name, verifies its user, and is of an algorithm named here', async () => {
    const options = await passkeyAdditionOptions(PARTY, PERSON, [
      { credentialId: 'aGVsZA', transports: ['internal'] },
    ]);
    expect(options).toMatchObject({
      rp: { id: 'purlay.test', name: 'Purlay' },
      user: {
        id: Buffer.from(PERSON.userId.replaceAll('-', ''), 'hex').toString('base64url'),
        name: 'ada@example.test',
        displayName: 'Ada Öztürk',
      },
      timeout: 300_000,
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      excludeCredentials: [{ id: 'aGVsZA', type: 'public-key', transports: ['internal'] }],
    });
    expect(options.pubKeyCredParams.map(({ alg }) => alg)).toEqual([-8, -7, -257]);
    expect(Buffer.from(options.challenge, 'base64url').length).toBe(32);
  });

  test.each(['ES256', 'EdDSA', 'RS256'] as const)(
    'a key of %s is taken and then signs in',
    async (algorithm) => {
      const device = aSoftwareAuthenticator({ origin: PARTY.origin, algorithm });
      const key = await added(device);
      expect(key).toMatchObject({
        credentialId: device.credentialId,
        counter: 0,
        backupEligible: false,
        transports: ['internal', 'hybrid'],
      });
      if (key === undefined) throw new Error('no key');
      const options = await passkeySignInOptions(PARTY);
      const answer = readAnswer(device.answer(options));
      expect(await checkedPasskeyAnswer(PARTY, options.challenge, answer, key)).toEqual({
        counter: 1,
        backupEligible: false,
      });
    },
  );

  test('a key that can be backed up is said to be', async () => {
    const device = aSoftwareAuthenticator({ origin: PARTY.origin, backupEligible: true });
    expect((await added(device))?.backupEligible).toBe(true);
  });

  test.each<[string, Said]>([
    ['of another challenge', { challenge: 'YW5vdGhlcg' }],
    ['of another origin', { origin: 'https://evil.example' }],
    ['of a page in a frame of another origin', { crossOrigin: true }],
    ['of another host', { rpId: 'evil.example' }],
    ['of a sign-in', { type: 'webauthn.get' }],
    ['of a device that did not verify its user', { userVerified: false }],
  ])('an answer %s is refused', async (_which, said) => {
    expect(await added(undefined, said)).toBeUndefined();
  });

  test('a key of an algorithm that was not offered is refused', async () => {
    const device = aSoftwareAuthenticator({ origin: PARTY.origin, algorithm: 'ES384' });
    expect(await added(device)).toBeUndefined();
  });

  test.each([
    ['nothing', undefined],
    ['no object', 'key'],
    ['a field missing', { id: 'a', rawId: 'a', type: 'public-key', response: {} }],
  ])('%s is refused', async (_which, body) => {
    expect(await checkedPasskeyAddition(PARTY, 'Y2hhbGxlbmdl', body)).toBeUndefined();
  });

  test('of the ways a key is reached only the known are kept, each once', async () => {
    const device = aSoftwareAuthenticator({ origin: PARTY.origin });
    const options = await passkeyAdditionOptions(PARTY, PERSON, []);
    const sent = device.register(options);
    const body = {
      ...sent,
      response: { ...sent.response, transports: ['usb', 'x', 'usb', 'nfc'] },
    };
    const key = await checkedPasskeyAddition(PARTY, options.challenge, body);
    expect(key?.transports).toEqual(['usb', 'nfc']);
  });
});

describe('signing in with a passkey', () => {
  test('the options name no key and nobody', async () => {
    const options = await passkeySignInOptions(PARTY);
    expect(JSON.parse(JSON.stringify(options))).toEqual({
      rpId: 'purlay.test',
      challenge: options.challenge,
      timeout: 300_000,
      userVerification: 'required',
    });
    expect((await passkeySignInOptions(PARTY)).challenge).not.toBe(options.challenge);
  });

  const answered = async (said: Said): Promise<unknown> => {
    const device = aSoftwareAuthenticator({ origin: PARTY.origin });
    const key = await added(device);
    if (key === undefined) throw new Error('no key');
    const options = await passkeySignInOptions(PARTY);
    const answer = readAnswer(device.answer(options, said));
    return await checkedPasskeyAnswer(PARTY, options.challenge, answer, key);
  };

  test.each<[string, Said]>([
    ['of another challenge', { challenge: 'YW5vdGhlcg' }],
    ['of another origin', { origin: 'https://evil.example' }],
    ['of a page of the host at another port', { origin: 'https://purlay.test:8443' }],
    ['of a page in a frame of another origin', { crossOrigin: true }],
    ['of another host', { rpId: 'evil.example' }],
    ['of an addition', { type: 'webauthn.create' }],
    ['of a device that did not verify its user', { userVerified: false }],
  ])('an answer %s is refused', async (_which, said) => {
    expect(await answered(said)).toBeUndefined();
  });

  test('the counter and the backup flag are said as they came, for whoever holds the key’s row to judge', async () => {
    expect(await answered({ counter: 0, backupEligible: true })).toEqual({
      counter: 0,
      backupEligible: true,
    });
  });

  test('a signature of another key, or over another answer, is refused', async () => {
    const device = aSoftwareAuthenticator({ origin: PARTY.origin });
    const key = await added(device);
    const other = await added(aSoftwareAuthenticator({ origin: PARTY.origin }));
    if (key === undefined || other === undefined) throw new Error('no key');
    const options = await passkeySignInOptions(PARTY);
    const answer = readAnswer(device.answer(options));
    const swapped = { ...key, publicKey: other.publicKey };
    expect(await checkedPasskeyAnswer(PARTY, options.challenge, answer, swapped)).toBeUndefined();
    const { signature } = device.answer(options, { counter: 9 }).response;
    const mixed = { ...answer, response: { ...answer.response, signature } };
    expect(await checkedPasskeyAnswer(PARTY, options.challenge, mixed, key)).toBeUndefined();
    const unreadable = { ...key, publicKey: Buffer.from('no key') };
    expect(
      await checkedPasskeyAnswer(PARTY, options.challenge, answer, unreadable),
    ).toBeUndefined();
  });

  test('the handle is that of the key’s person, and has to be there', () => {
    const handle = Buffer.from(PERSON.userId.replaceAll('-', ''), 'hex').toString('base64url');
    expect(namesPerson(handle, PERSON.userId)).toBe(true);
    expect(namesPerson(handle, crypto.randomUUID())).toBe(false);
    expect(namesPerson(undefined, PERSON.userId)).toBe(false);
    expect(namesPerson('', PERSON.userId)).toBe(false);
  });
});

describe('an answer as it is sent', () => {
  const sent = (): ReturnType<ReturnType<typeof aSoftwareAuthenticator>['answer']> =>
    aSoftwareAuthenticator({ origin: PARTY.origin }).answer({ challenge: 'YQ', rpId: PARTY.host });

  test('only what is checked is read from it', () => {
    expect(Object.keys(readAnswer(sent())).sort()).toEqual(['id', 'response']);
  });

  test('a handle that is null is none', () => {
    const body = sent();
    const nulled = { ...body, response: { ...body.response, userHandle: null } };
    expect(readAnswer(nulled).response.userHandle).toBeUndefined();
  });

  test.each<[string, (body: ReturnType<typeof sent>) => unknown]>([
    ['nothing', (): unknown => undefined],
    ['a text', (): unknown => 'text'],
    ['another kind of credential', (body): unknown => ({ ...body, type: 'password' })],
    ['two names for one key', (body): unknown => ({ ...body, rawId: 'b3RoZXI' })],
    [
      'a name that is no base64url',
      (body): unknown => ({ ...body, id: 'a\u0000b', rawId: 'a\u0000b' }),
    ],
    [
      'a name longer than WebAuthn allows',
      (body): unknown => ({ ...body, id: 'a'.repeat(1365), rawId: 'a'.repeat(1365) }),
    ],
    ['no response', ({ id, rawId, type }): unknown => ({ id, rawId, type })],
    // Declared or refused (D-57): what a browser adds is picked away by the page, not passed over here.
    ['a field beside it that is not declared', (body): unknown => ({ ...body, more: 'x' })],
    [
      'what the browser adds beside it',
      (body): unknown => ({ ...body, clientExtensionResults: {} }),
    ],
    [
      'a field of the response that is not declared',
      (body): unknown => ({ ...body, response: { ...body.response, more: 'x' } }),
    ],
    [
      'a signature that is a number',
      (body): unknown => ({ ...body, response: { ...body.response, signature: 1 } }),
    ],
    [
      'client data of a megabyte',
      (body): unknown => ({
        ...body,
        response: { ...body.response, clientDataJSON: 'a'.repeat(1_048_576) },
      }),
    ],
  ])('%s is no answer', (_which, change) => {
    expect(passkeyAnswerOf(change(sent()))).toBeUndefined();
  });
});
