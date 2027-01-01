import { describe, expect, test } from 'bun:test';
import { FIRST_PASSWORD_SIGN_IN_MINUTES, PASSWORD_RESET_TTL_MINUTES } from '@purlay/types';
import { changedLetter, mailboxProofLetter, resetLetter } from './password-reset-letters';

const URL_OPENED = 'https://purlay.test/sign-in/reset#token';

describe('the password-reset letter', () => {
  test('carries the link as its button, how long it works and what it does, in each language', () => {
    const en = resetLetter('a@example.test', 'en', URL_OPENED);
    expect(en.to).toBe('a@example.test');
    expect(en.subject).toBe('Choose a new password for Purlay');
    expect(en.text).toContain(`Choose a new password:\n${URL_OPENED}`);
    expect(en.text).toContain(`for ${String(PASSWORD_RESET_TTL_MINUTES)} minutes`);
    expect(en.text).toContain('signs you out everywhere');
    expect(en.html).toContain(`href="${URL_OPENED}"`);
    const tr = resetLetter('a@example.test', 'tr', URL_OPENED);
    expect(tr.subject).toBe('Purlay için yeni parola seçin');
    expect(tr.text).toContain(`Yeni parola seç:\n${URL_OPENED}`);
    expect(tr.text).toContain(`${String(PASSWORD_RESET_TTL_MINUTES)} dakika`);
    expect(tr.html).toContain('<html lang="tr">');
  });
});

describe('the letter before a first password', () => {
  test('says how new the sign-in it is used from must be, in each language', () => {
    const url = 'https://purlay.test/sign-in/first-password#token';
    const minutes = String(FIRST_PASSWORD_SIGN_IN_MINUTES);
    const en = mailboxProofLetter('a@example.test', 'en', url);
    expect(en.text).toContain(`signed in less than ${minutes} minutes before`);
    const tr = mailboxProofLetter('a@example.test', 'tr', url);
    expect(tr.text).toContain(`en fazla ${minutes} dakika önce oturum açmış olmalısınız`);
  });
});

describe('the word after a reset', () => {
  test('says the password changed and every device was signed out, with no link to spend', () => {
    const en = changedLetter('a@example.test', 'en', 'https://purlay.test');
    expect(en.subject).toBe('Your Purlay password was changed');
    expect(en.text).toContain('every device was signed out');
    expect(en.text).toContain('Sign in to Purlay:\nhttps://purlay.test');
    expect(en.text).not.toContain('#');
    const tr = changedLetter('a@example.test', 'tr', 'https://purlay.test');
    expect(tr.subject).toBe('Purlay parolanız değiştirildi');
    expect(tr.text).toContain('tüm cihazlardaki oturumlar kapatıldı');
  });
});
