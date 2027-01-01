import { describe, expect, test } from 'bun:test';
import { passkeyPartyOf } from './passkey-party';

describe('whom this server’s passkeys are for (D-566)', () => {
  test.each([
    ['https://purlay.example.test', 'purlay.example.test', 'https://purlay.example.test'],
    ['https://chat.example.test:8443', 'chat.example.test', 'https://chat.example.test:8443'],
    ['http://localhost:3000', 'localhost', 'http://localhost:3000'],
    ['https://localhost', 'localhost', 'https://localhost'],
  ])('%s offers them for %s', (appUrl, host, origin) => {
    expect(passkeyPartyOf(appUrl)).toEqual({ host, origin });
  });

  test.each([
    'http://purlay.example.test',
    'http://app.localhost:3000',
    'https://203.0.113.7',
    'http://127.0.0.1:3000',
    'https://[2001:db8::1]',
    'https://0x7f000001',
  ])('%s offers none', (appUrl) => {
    expect(passkeyPartyOf(appUrl)).toBeNull();
  });
});
