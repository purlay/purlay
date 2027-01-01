import { describe, expect, test } from 'bun:test';
import { EMAIL_CHANGE_TTL_MINUTES } from '@purlay/types';
import {
  askedLetter,
  changedAddressLetter,
  confirmLetter,
  partOf,
  takenLetter,
} from './email-change-letters';

const LINK = 'https://purlay.test/sign-in/address#token';
const SERVER = 'https://purlay.test';
const OLD = 'nursen@cinaratolyesi.example';
const NEW = 'nursen.karaagaclioglu@gokceyazilim.example';
const IN_PART = 'nu•••@gokceyazilim.example';

describe('an address in part', () => {
  test.each([
    [NEW, IN_PART],
    ['ada@example.test', 'ad•••@example.test'],
    // A name of two letters or one is not shown whole.
    ['ab@example.test', 'a•••@example.test'],
    ['a@example.test', '•••@example.test'],
    ['"a@b"@example.test', '"a•••@example.test'],
  ])('%s is shown as %s', (address, part) => {
    expect(partOf(address)).toBe(part);
  });
});

describe('the letters of a change of address', () => {
  test('to the new address: the link as its button, how long it works, and that nothing changes without it', () => {
    const en = confirmLetter(NEW, 'en', LINK);
    expect(en.to).toBe(NEW);
    expect(en.subject).toBe('Confirm your new address for Purlay');
    expect(en.text).toContain(`Confirm the address:\n${LINK}`);
    expect(en.text).toContain(`for ${String(EMAIL_CHANGE_TTL_MINUTES)} minutes`);
    expect(en.text).toContain('in a browser where you are signed in to that account');
    expect(en.html).toContain(`href="${LINK}"`);
    const tr = confirmLetter(NEW, 'tr', LINK);
    expect(tr.subject).toBe('Purlay için yeni adresinizi onaylayın');
    expect(tr.text).toContain(`Adresi onayla:\n${LINK}`);
    expect(tr.html).toContain('<html lang="tr">');
  });

  test('to an address that is somebody’s already: no link that does anything', () => {
    for (const locale of ['en', 'tr'] as const) {
      const letter = takenLetter(OLD, locale, SERVER);
      expect(letter.to).toBe(OLD);
      expect(letter.text).not.toContain('#');
      expect(letter.text).not.toContain('/sign-in');
    }
  });

  test.each([
    ['asked for', askedLetter],
    ['done', changedAddressLetter],
  ])(
    'to the old address, %s: the new one in part, and nothing that takes it back',
    (_, letterOf) => {
      for (const locale of ['en', 'tr'] as const) {
        const letter = letterOf(OLD, locale, NEW, SERVER);
        expect(letter.to).toBe(OLD);
        expect(letter.text).toContain(IN_PART);
        for (const body of [letter.text, letter.html, letter.subject]) {
          expect(body).not.toContain(NEW);
          expect(body).not.toContain('/sign-in');
        }
      }
    },
  );
});
