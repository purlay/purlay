import { describe, expect, test } from 'bun:test';
import { allowedDomains } from './allowed-domains';

describe('the domains typed into the list of those let in', () => {
  test('are sent in small letters, each once, by commas, spaces or lines', () => {
    expect(allowedDomains(' EXAMPLE.test, example.test\n mail.example.test ,, ')).toEqual({
      taken: ['example.test', 'mail.example.test'],
      refused: [],
    });
    expect(allowedDomains('')).toEqual({ taken: [], refused: [] });
  });

  test('a name with other letters goes in its xn-- form, which is the same entry', () => {
    expect(allowedDomains('ışık.com.tr, xn--k-ekaa7p.com.tr')).toEqual({
      taken: ['xn--k-ekaa7p.com.tr'],
      refused: [],
    });
  });

  test('capitals of such a name are not guessed, and what is no whole domain is named as it was typed', () => {
    expect(
      allowedDomains(
        'IŞIK.com.tr İstanbul.example *.example.test a@example.test 127.0.0.1 ok.test',
      ),
    ).toEqual({
      taken: ['ok.test'],
      refused: ['IŞIK.com.tr', 'İstanbul.example', '*.example.test', 'a@example.test', '127.0.0.1'],
    });
  });
});
