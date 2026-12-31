import { describe, expect, test } from 'bun:test';
import { EMAIL_MAX, emailDomain, isMailbox, isOwnAddress, normalisedMailbox } from './mailbox';

describe('isMailbox', () => {
  test('is one address in lower case, as long as one may be; anything else is none', () => {
    const longest = `${'a'.repeat(EMAIL_MAX - '@example.test'.length)}@example.test`;
    for (const address of ['ann@example.test', "o'neil+work@mail.example.test", longest]) {
      expect(isMailbox(address)).toBe(true);
    }
    for (const none of [
      '',
      'ann',
      'Ann@example.test',
      ' ann@example.test',
      'a\u0000n@example.test',
      'a\ud800n@example.test',
      `a${longest}`,
    ]) {
      expect(isMailbox(none)).toBe(false);
    }
  });
});

describe('emailDomain', () => {
  test('is what stands after the last @, in lower case', () => {
    for (const [address, domain] of [
      ['ann@example.test', 'example.test'],
      ['Ann@Mail.Example.TEST', 'mail.example.test'],
      ['"a@b"@example.test', 'example.test'],
      ['ann@', ''],
    ] as const) {
      expect(emailDomain(address)).toBe(domain);
    }
  });
});

describe('normalisedMailbox', () => {
  test('trims and lower-cases one mailbox', () => {
    expect(normalisedMailbox('  Ann.Doe+x@Example.TEST ')).toBe('ann.doe+x@example.test');
  });

  test('refuses what a mail library would read more than one mailbox, or a header, out of', () => {
    for (const typed of [
      'x<victim@example.test>',
      'a@b.test,c@d.test',
      'a@b.test c@d.test',
      'a@b.test\r\nBcc: v@e.test',
      'nobody',
      'a@b',
      'a@b.t',
      "a'@b.test",
      'a%b@c.test',
      '',
    ]) {
      expect(normalisedMailbox(typed)).toBeUndefined();
    }
  });

  test('refuses the addresses of the server’s own, however they are written, and no other', () => {
    for (const typed of ['somebody@erased.invalid', ' Some.Body@Erased.INVALID ']) {
      expect([isOwnAddress(typed), normalisedMailbox(typed)]).toEqual([true, undefined]);
    }
    for (const typed of ['erased.invalid@b.test', 'a@noterased.invalid', 'a@erased.invalid.test']) {
      expect([isOwnAddress(typed), normalisedMailbox(typed)]).toEqual([false, typed]);
    }
  });

  test('refuses an address longer than a mailbox may be', () => {
    expect(normalisedMailbox(`${'a'.repeat(250)}@b.test`)).toBeUndefined();
  });
});
