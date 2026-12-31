import { expect, test } from 'bun:test';
import { holdsPassword, withoutPassword } from './address-with-password';

test('an address with a user in it is found, alone or in a sentence', () => {
  for (const text of [
    'https://ayse:s3cret@docs.example.com/a',
    'https://ghp_token@github.com/acme/api',
    '  HTTPS://ayse:s3cret@docs.example.com',
    'postgres://ayse:s3cret@db.example.com:5432/a',
    'Bakınız https://ayse:şifre@docs.example.com sayfası',
    'https://example.com/?next=https://ayse:s3cret@docs.example.com',
    'postgres://ayse:s3/cret@db.example.com:5432/a',
    'https://ayse:/s3cret@docs.example.com',
    'https://ayse:42x/s3?c#ret@docs.example.com',
    'Bakınız redis://:s3/cret@cache.example.com sayfası',
  ])
    expect([text, holdsPassword(text)]).toEqual([text, true]);
});

test('an ordinary page is not, with a name, a port, a query or a colon of its own, nor an e-mail address or a time', () => {
  for (const text of [
    '',
    'https://',
    'docs.example.com',
    'https://example.com/@ayse/yazi',
    'https://www.npmjs.com/package/@acme/api?activeTab=code#readme',
    'http://localhost:3000/a?b=c',
    'http://localhost:3000',
    'http://localhost:3000/@ayse',
    'http://localhost:3000?sahibi=ayse@example.com',
    'http://localhost:3000#ayse@example.com',
    'http://[::1]:3000/@ayse',
    'https://example.com/a:b/@ayse',
    'http://localhost:3000/a ile ayse@example.com',
    'mailto:ayse@example.com',
    'Kim: [Ayşe](mailto:ayse@example.com)',
    'Sorumlu:ayse@example.com',
    'Toplantı 12:30@ofis',
    'https://en.wikipedia.org/wiki/Help:Link',
    'https://example.com/ara?q=ayse@example.com',
    'Karar: ayse@example.com ile görüşüldü',
    'https://github.com/acme/api/issues/1',
  ])
    expect([text, holdsPassword(text)]).toEqual([text, false]);
});

test('a text of any length is judged at once, whatever it is made of', () => {
  // Looked at again from each of its beginnings, one of these would take many seconds.
  for (const unit of ['a://b:', 'a://', 'a', 'a+.-', 'a://b/', 'a://b:12/', 'a://b:12/@'])
    expect([unit, holdsPassword(unit.repeat(400_000 / unit.length))]).toEqual([unit, false]);
  // With an `@` at the end, what stands before it is all looked at.
  for (const unit of ['a', 'a+.-', 'a://b/', 'a://b:12/', '://['])
    expect([unit, holdsPassword(`${unit.repeat(400_000 / unit.length)}/@`)]).toEqual([unit, false]);
}, 2_000);

test('what is no text is kept as it is', () => {
  expect(withoutPassword('isQuestion', true)).toBe(true);
  expect(withoutPassword('decisionUrl', null)).toBe(true);
  expect(withoutPassword('decisionUrl', 'https://a:b@c.example')).toBe(false);
});
