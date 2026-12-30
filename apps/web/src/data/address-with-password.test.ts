import { expect, test } from 'bun:test';
import { holdsPassword, withoutPassword } from './address-with-password';

test('an address with a user in it is found, whole or pasted without its scheme, alone or in a sentence', () => {
  for (const text of [
    'https://ayse:s3cret@docs.example.com/a',
    'https://ghp_token@github.com/acme/api',
    'https://ayse:s3/c?r#t@docs.example.com',
    '  HTTPS://ayse:s3cret@docs.example.com',
    'https://ayse:s3cre',
    'ayse:s3cret@docs.example.com',
    'ayse:s3/cret@docs.example.com',
    'Bakınız https://ayse:şifre@docs.example.com sayfası',
    'https://example.com/?next=https://ayse:s3cret@docs.example.com',
  ])
    expect([text, holdsPassword(text)]).toEqual([text, true]);
});

test('an ordinary page is not, with a name, a port, a query or a colon of its own', () => {
  for (const text of [
    '',
    'https://',
    'docs.example.com',
    'https://example.com/@ayse/yazi',
    'https://www.npmjs.com/package/@acme/api?activeTab=code#readme',
    'http://localhost:3000/a?b=c',
    'http://localhost:3000',
    'https://en.wikipedia.org/wiki/Help:Link',
    'https://example.com/ara?q=ayse@example.com',
    'Karar: ayse@example.com ile görüşüldü',
    'https://github.com/acme/api/issues/1',
  ])
    expect([text, holdsPassword(text)]).toEqual([text, false]);
});

test('what is no text is kept as it is', () => {
  expect(withoutPassword('isQuestion', true)).toBe(true);
  expect(withoutPassword('decisionUrl', null)).toBe(true);
  expect(withoutPassword('decisionUrl', 'https://a:b@c.example')).toBe(false);
});
