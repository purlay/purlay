/**
 * The browser library of passkeys, when it does not come (#2517, D-566): said as that, and the device is not asked. A file of
 * its own, since a library that fails to load cannot be had again by the tests beside it.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { aPasskeyDevice, type PasskeyDevice } from '../testing/passkey-device';
import { createPasskey } from './webauthn';

installDom();

await mock.module('@simplewebauthn/browser', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

let device: PasskeyDevice | undefined;

afterEach(() => {
  device?.remove();
});

describe('a page that cannot load what passkeys need', () => {
  test('is not the device’s failure', async () => {
    device = aPasskeyDevice();
    const made = await createPasskey(
      {
        challenge: 'Y2hhbGxlbmdl',
        rp: { id: 'localhost', name: 'Purlay' },
        user: { id: 'dXNlcg', name: 'ada@example.test', displayName: 'Ada' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      },
      new AbortController().signal,
    );
    expect(made).toEqual({ refused: 'unloaded' });
    expect(device.asked).toEqual([]);
  });
});
