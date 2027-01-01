/**
 * The browser's side of a passkey (#2517, D-566): what a ceremony comes back as, that giving up closes the prompt, and that
 * nothing waits for the signal about a key that is gone.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { PasskeyCreationOptions } from '@purlay/types';
import { installDom } from '../testing/dom';
import { aPasskeyDevice, type PasskeyDevice } from '../testing/passkey-device';
import { createPasskey, forgetPasskey, signWithPasskey, supportsPasskeys } from './webauthn';

installDom();

const OPTIONS: PasskeyCreationOptions = {
  challenge: 'Y2hhbGxlbmdl',
  rp: { id: 'localhost', name: 'Purlay' },
  user: { id: 'dXNlcg', name: 'ada@example.test', displayName: 'Ada' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
};

let device: PasskeyDevice | undefined;

afterEach(() => {
  device?.remove();
  device = undefined;
});

/** Until the library is read and the device is asked. */
const asked = async (the: PasskeyDevice, times = 1): Promise<void> => {
  while (the.asked.length < times) await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('a browser with passkeys', () => {
  test('is known without asking it anything', () => {
    expect(supportsPasskeys()).toBe(false);
    device = aPasskeyDevice();
    expect(supportsPasskeys()).toBe(true);
  });

  test('answers an addition with what the server reads', async () => {
    device = aPasskeyDevice();
    const made = createPasskey(OPTIONS, new AbortController().signal);
    await asked(device);
    device.prompt().answer();
    const result = await made;
    expect(device.asked).toEqual(['Y2hhbGxlbmdl']);
    if (!('response' in result)) throw new Error('refused');
    expect(result.response.id).toBe('Y3JlZC0x');
    expect(result.response.response.transports).toEqual(['internal']);
  });

  test('sends what the contract declares and nothing else a browser answers with', async () => {
    device = aPasskeyDevice();
    const made = createPasskey(OPTIONS, new AbortController().signal);
    await asked(device);
    // The stand-in answers with an attachment and extension results, as a browser does.
    device.prompt().answer();
    const result = await made;
    if (!('response' in result)) throw new Error('refused');
    expect(Object.keys(result.response).sort()).toEqual(['id', 'rawId', 'response', 'type']);
    expect(Object.keys(result.response.response).sort()).toEqual([
      'attestationObject',
      'clientDataJSON',
      'transports',
    ]);
  });

  test.each([
    ['NotAllowedError', 'cancelled'],
    ['InvalidStateError', 'held'],
    ['NotSupportedError', 'failed'],
  ] as const)('says %s as %s', async (name, refused) => {
    device = aPasskeyDevice();
    const made = createPasskey(OPTIONS, new AbortController().signal);
    await asked(device);
    device.prompt().refuse(name);
    expect(await made).toEqual({ refused });
  });

  test('closes the prompt when whoever asked gives up', async () => {
    device = aPasskeyDevice();
    const giving = new AbortController();
    const made = createPasskey(OPTIONS, giving.signal);
    await asked(device);
    giving.abort();
    expect(await made).toEqual({ refused: 'cancelled' });
    expect(device.prompt().aborted).toBe(true);
  });

  test('asks nothing of the device for one who gave up first', async () => {
    device = aPasskeyDevice();
    const giving = new AbortController();
    giving.abort();
    expect(await createPasskey(OPTIONS, giving.signal)).toEqual({ refused: 'cancelled' });
    expect(device.asked).toEqual([]);
  });

  test('signs in with one the same way', async () => {
    device = aPasskeyDevice();
    const signed = signWithPasskey(
      { challenge: 'c2lnbi1pbg', rpId: 'localhost' },
      new AbortController().signal,
    );
    await asked(device);
    device.prompt().answer();
    const result = await signed;
    if (!('response' in result)) throw new Error('refused');
    expect(result.response.response.signature).not.toBe('');
  });

  test('sends of the browser’s answer what the server declares, and no other (D-57)', async () => {
    device = aPasskeyDevice();
    const signed = signWithPasskey(
      { challenge: 'c2lnbi1pbg', rpId: 'localhost' },
      new AbortController().signal,
    );
    await asked(device);
    device.prompt().answer();
    const result = await signed;
    if (!('response' in result)) throw new Error('refused');
    expect(Object.keys(result.response).sort()).toEqual(['id', 'rawId', 'response', 'type']);
    // The device named nobody, and a field that holds nothing is not sent.
    expect(Object.keys(result.response.response).sort()).toEqual([
      'authenticatorData',
      'clientDataJSON',
      'signature',
    ]);
  });
});

describe('a key that is gone', () => {
  test('is said to the device, and nothing waits for the answer', () => {
    device = aPasskeyDevice();
    forgetPasskey({ rpId: 'localhost', credentialId: 'Y3JlZC0x' });
    expect(device.gone).toEqual([{ rpId: 'localhost', credentialId: 'Y3JlZC0x' }]);
  });

  test('is no matter where the browser refuses the word or has none', async () => {
    forgetPasskey({ rpId: 'localhost', credentialId: 'x' });
    device = aPasskeyDevice(() => Promise.reject(new Error('refused')));
    forgetPasskey({ rpId: 'localhost', credentialId: 'x' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(device.gone).toHaveLength(1);
  });
});
