import { describe, expect, test } from 'bun:test';
import type { FirstLink } from './authentication-evidence';
import { identityLinkedLetter, identityRemovedLetter } from './identity-letters';

const APP_URL = 'https://purlay.test';
const TO = 'a@example.test';

const GITHUB: FirstLink = {
  provider: 'github',
  accountId: '583231',
  address: TO,
  profile: { id: 583231, login: 'octocat', name: null, avatarUrl: null },
};
const GOOGLE: FirstLink = { provider: 'google', accountId: '1045', address: TO };
const OIDC: FirstLink = { provider: 'oidc', accountId: 'https://idp.example.test|1', address: TO };

describe('the word that a provider was linked (D-506)', () => {
  test('names the provider and the account at it, and what to do, in each language', () => {
    const linked = { link: GITHUB, passwordWithdrawn: false, oidcName: undefined };
    const en = identityLinkedLetter(TO, 'en', linked, APP_URL);
    expect(en.to).toBe(TO);
    expect(en.subject).toBe('GitHub now signs in to your Purlay account');
    expect(en.text).toContain('GitHub (octocat) was just linked');
    expect(en.text).toContain(`Open Purlay:\n${APP_URL}`);
    expect(en.text).toContain('If it was not you, remove GitHub in Settings');
    expect(en.text).not.toContain('no longer signs in');
    const tr = identityLinkedLetter(TO, 'tr', { ...linked, link: GOOGLE }, APP_URL);
    expect(tr.subject).toBe('Purlay hesabınıza artık Google ile giriş yapılabiliyor');
    expect(tr.text).toContain(`Google (${TO})`);
    expect(tr.text).toContain(`Purlay’i aç:\n${APP_URL}`);
    expect(tr.text).toContain(
      'Siz yapmadıysanız Ayarlar’daki Oturumlar ve hesap bölümünden Google',
    );
    expect(tr.html).toContain('<html lang="tr">');
  });

  test('single sign-on goes by the server’s name for it, and a password that went is said', () => {
    const linked = { link: OIDC, passwordWithdrawn: true, oidcName: undefined };
    const en = identityLinkedLetter(TO, 'en', { ...linked, oidcName: 'Acme ID' }, APP_URL);
    expect(en.subject).toBe('Acme ID now signs in to your Purlay account');
    expect(en.text).toContain('Your Purlay password no longer signs in.');
    // It is not the person's to remove.
    expect(en.text).toContain('If it was not you, sign out everywhere');
    const tr = identityLinkedLetter(TO, 'tr', linked, APP_URL);
    expect(tr.subject).toBe('Purlay hesabınıza artık Tek oturum açma ile giriş yapılabiliyor');
    expect(tr.text).toContain('Purlay parolanızla artık giriş yapılamaz.');
  });
});

describe('the word that a provider was removed (D-507)', () => {
  test('names the provider, what ended and how it comes back, in each language', () => {
    const en = identityRemovedLetter(TO, 'en', 'github', APP_URL);
    expect(en.to).toBe(TO);
    expect(en.subject).toBe('GitHub no longer signs in to your Purlay account');
    expect(en.text).toContain('your other devices were signed out');
    expect(en.text).toContain('Signing in with GitHub again links it again.');
    expect(en.text).toContain('If it was not you, sign out everywhere');
    expect(en.text).toContain(`Open Purlay:\n${APP_URL}`);
    const tr = identityRemovedLetter(TO, 'tr', 'google', APP_URL);
    expect(tr.subject).toBe('Purlay hesabınıza artık Google ile giriş yapılamıyor');
    expect(tr.text).toContain('Google ile yeniden giriş yaparsanız yeniden bağlanır.');
    expect(tr.text).toContain('Siz yapmadıysanız');
    expect(tr.html).toContain('<html lang="tr">');
  });
});
