import { describe, expect, test } from 'bun:test';
import { PASSWORD_LINK_TTL_HOURS } from '@purlay/types';
import {
  accountMadeLetter,
  passwordChosenLetter,
  passwordLinkLetter,
  personLinkLetter,
} from './password-link-letters';

const URL_OPENED = 'https://purlay.test/sign-in/password#token';

describe('the letters of an administrator’s link to choose a password', () => {
  test('the link: who made it, how long it works, what it does and that nothing changes until then', () => {
    const en = passwordLinkLetter('a@example.test', 'en', URL_OPENED);
    expect(en.to).toBe('a@example.test');
    expect(en.text).toContain(`Choose a password:\n${URL_OPENED}`);
    expect(en.text).toContain('An administrator of your Purlay server');
    expect(en.text).toContain(`for ${String(PASSWORD_LINK_TTL_HOURS)} hours`);
    expect(en.text).toContain('signs you out everywhere');
    expect(en.text).toContain('Until you use it nothing changes');
    expect(en.html).toContain(`href="${URL_OPENED}"`);
    const tr = passwordLinkLetter('a@example.test', 'tr', URL_OPENED);
    expect(tr.subject).toBe('Purlay için parola seçin');
    expect(tr.text).toContain(`Parola seç:\n${URL_OPENED}`);
    expect(tr.text).toContain(`${String(PASSWORD_LINK_TTL_HOURS)} saat`);
    expect(tr.html).toContain('<html lang="tr">');
  });

  test('the word after it: every device was signed out, and how to undo it, with no token', () => {
    const en = passwordChosenLetter('a@example.test', 'en', 'https://purlay.test');
    expect(en.text).toContain('Every device was signed out');
    expect(en.text).toContain(
      'It was not me: choose another password:\nhttps://purlay.test/sign-in/reset',
    );
    expect(en.text).not.toContain('#');
    const tr = passwordChosenLetter('a@example.test', 'tr', 'https://purlay.test');
    expect(tr.text).toContain('Tüm cihazlardaki oturumlar kapatıldı');
  });

  test('a new person’s link: that using it makes the account, and that there is none until then', () => {
    const en = personLinkLetter('new@example.test', 'en', URL_OPENED);
    expect([en.to, en.subject]).toEqual(['new@example.test', 'Your account on Purlay']);
    expect(en.text).toContain(`Choose a password:\n${URL_OPENED}`);
    expect(en.text).toContain('your account on the server is made');
    expect(en.text).toContain(`for ${String(PASSWORD_LINK_TTL_HOURS)} hours`);
    expect(en.text).toContain('Until you use it there is no account');
    expect(en.text).not.toContain('signs you out');
    const tr = personLinkLetter('new@example.test', 'tr', URL_OPENED);
    expect(tr.text).toContain('hesabınız açılır');
    expect(tr.html).toContain('<html lang="tr">');
  });

  test('the word after a new person’s: the account was made, and the same way to undo it', () => {
    const en = accountMadeLetter('new@example.test', 'en', 'https://purlay.test');
    expect(en.subject).toBe('Your Purlay account was made');
    expect(en.text).toContain('https://purlay.test/sign-in/reset');
    expect(en.text).not.toContain('Every device was signed out');
    expect(accountMadeLetter('new@example.test', 'tr', 'https://purlay.test').subject).toBe(
      'Purlay hesabınız açıldı',
    );
  });
});
