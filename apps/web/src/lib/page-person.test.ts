/** What the page keeps of a person is forgotten when they leave it, and only then (D-82, #694). */
import { beforeEach, describe, expect, test } from 'bun:test';
import { ofThePerson, pageIsFor, personLeft } from './page-person';

const kept = ofThePerson(new Map<string, string>());

beforeEach(() => {
  personLeft();
});

describe('what the page keeps of a person', () => {
  test('is forgotten when another account’s session is read', () => {
    pageIsFor('first');
    kept.set('words', 'begun');
    pageIsFor('second');
    expect(kept.size).toBe(0);
  });

  test('stays while the same account’s is read again, as after a session that only ended', () => {
    pageIsFor('first');
    kept.set('words', 'begun');
    pageIsFor('first');
    expect(kept.get('words')).toBe('begun');
  });

  test('is forgotten as they sign out, the same account signing in again too', () => {
    pageIsFor('first');
    kept.set('words', 'begun');
    personLeft();
    expect(kept.size).toBe(0);
  });

  test('the first account a page learns of takes nothing away', () => {
    kept.set('words', 'said on the sign-in screen');
    pageIsFor('first');
    expect(kept.size).toBe(1);
  });
});
