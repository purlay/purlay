/** The contract of an administrator's link to choose a password (D-503): what is taken, and what is never answered. */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { AppErrorBody, statusFor } from './errors';
import {
  PasswordLinkConsume,
  PasswordLinkMade,
  PasswordLinkPreview,
  PasswordLinkToken,
  ServerPasswordLink,
  ServerPasswordLinkRequest,
  ServerPasswordLinksQuery,
  ServerPersonRequest,
} from './password-links';

const ID = '00000000-0000-4000-8000-0000000000a1';
const TOKEN = 'ab'.repeat(32);
const ENDS = '2026-12-30T12:00:00.000Z';

describe('an administrator makes a link', () => {
  test('for a new person by an address, with or without a name', () => {
    expect(Value.Check(ServerPersonRequest, { email: 'ada@example.test', locale: 'tr' })).toBe(
      true,
    );
    expect(
      Value.Check(ServerPersonRequest, {
        email: 'ada@example.test',
        name: 'Ayşe Çınar',
        locale: 'en',
      }),
    ).toBe(true);
    for (const body of [
      { email: 'not an address', locale: 'en' },
      { email: `${'a'.repeat(250)}@example.test`, locale: 'en' },
      { email: 'ada@example.test' },
      { email: 'ada@example.test', name: '', locale: 'en' },
      { email: 'ada@example.test', name: 'a'.repeat(129), locale: 'en' },
    ]) {
      expect(Value.Check(ServerPersonRequest, body)).toBe(false);
    }
  });

  test('without choosing the password, how the link travels or a role', () => {
    const person = { email: 'ada@example.test', locale: 'en' };
    for (const extra of [
      { password: 'a long enough password' },
      { delivery: 'copy' },
      { isServerAdmin: true },
    ]) {
      expect(Value.Check(ServerPersonRequest, { ...person, ...extra })).toBe(false);
      expect(Value.Check(ServerPasswordLinkRequest, { locale: 'en', ...extra })).toBe(false);
    }
    expect(Value.Check(ServerPasswordLinkRequest, { locale: 'en' })).toBe(true);
  });

  test('and is answered the link itself only where it was not mailed', () => {
    const url = `https://purlay.example.test/sign-in/password#${TOKEN}`;
    expect(Value.Check(PasswordLinkMade, { delivery: 'mailed', expiresAt: ENDS })).toBe(true);
    expect(Value.Check(PasswordLinkMade, { delivery: 'copy', url, expiresAt: ENDS })).toBe(true);
    expect(Value.Check(PasswordLinkMade, { delivery: 'copy', expiresAt: ENDS })).toBe(false);
  });

  test('the open links are listed by page, a new person among them with no account', () => {
    const link = {
      id: ID,
      email: 'ada@example.test',
      name: null,
      userId: null,
      madeBy: { id: ID, displayName: 'Root' },
      expiresAt: ENDS,
    };
    expect(Value.Check(ServerPasswordLink, link)).toBe(true);
    expect(Value.Check(ServerPasswordLink, { ...link, name: 'Ada', userId: ID })).toBe(true);
    expect(Object.keys(ServerPasswordLink.properties)).not.toContain('url');
    expect(Value.Check(ServerPasswordLinksQuery, { after: ID, limit: 100 })).toBe(true);
    for (const query of [{ limit: 0 }, { limit: 101 }, { after: 'no-id' }]) {
      expect(Value.Check(ServerPasswordLinksQuery, query)).toBe(false);
    }
  });
});

describe('the page the link opens', () => {
  test('posts a token of 64 hex digits and nothing else', () => {
    expect(Value.Check(PasswordLinkToken, { token: TOKEN })).toBe(true);
    for (const token of ['', TOKEN.slice(1), `${TOKEN}a`, TOKEN.toUpperCase()]) {
      expect(Value.Check(PasswordLinkToken, { token })).toBe(false);
      expect(Value.Check(PasswordLinkConsume, { token, password: 'x' })).toBe(false);
    }
    expect(Value.Check(PasswordLinkToken, { token: TOKEN, email: 'ada@example.test' })).toBe(false);
  });

  test('is told whose password it is, and spends the link with it', () => {
    const shown = { email: 'ada@example.test', name: null, account: 'new' };
    expect(Value.Check(PasswordLinkPreview, shown)).toBe(true);
    expect(Value.Check(PasswordLinkPreview, { ...shown, name: 'Ada', account: 'existing' })).toBe(
      true,
    );
    expect(Value.Check(PasswordLinkConsume, { token: TOKEN, password: 'x', name: 'Ada' })).toBe(
      true,
    );
    expect(Value.Check(PasswordLinkConsume, { token: TOKEN })).toBe(false);
    expect(Value.Check(PasswordLinkConsume, { token: TOKEN, password: 'x'.repeat(1025) })).toBe(
      false,
    );
  });
});

describe('the refusals', () => {
  test('a link that does not open is absent; one refused is a conflict', () => {
    expect(statusFor('PASSWORD_LINK_NOT_FOUND')).toBe(404);
    expect(statusFor('PASSWORD_LINK_REFUSED')).toBe(409);
    expect(statusFor('EMAIL_TAKEN')).toBe(409);
  });

  test('a refused link always says why, from the closed set', () => {
    const refusal = { code: 'PASSWORD_LINK_REFUSED', message: 'Not for this account.' };
    for (const reason of [
      'passwords-off',
      'administrator',
      'suspended',
      'not-approved',
      'other-sign-in',
      'needs-mail',
      'domain-not-allowed',
    ]) {
      expect(Value.Check(AppErrorBody, { ...refusal, details: { reason } })).toBe(true);
    }
    expect(Value.Check(AppErrorBody, refusal)).toBe(false);
    expect(Value.Check(AppErrorBody, { ...refusal, details: { reason: 'no' } })).toBe(false);
  });
});
