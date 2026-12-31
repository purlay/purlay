/** The page kept over a sign-out to sign in again (D-546): only this app's own, only for the same person, and no other. */
import { describe, expect, test } from 'bun:test';
import { memoryStorage } from '../../testing/fakes';
import {
  browserReturnStorage,
  forgetReturnPlace,
  keepReturnPlace,
  returnPlaceFor,
  type ReturnStorage,
} from './return-place';

const ADA = '00000000-0000-4000-8000-00000000000a';
const GRACE = '00000000-0000-4000-8000-00000000000b';

const kept = (value: string): ReturnStorage => memoryStorage({ 'purlay.return': value });
const at = (path: unknown, act: unknown = 'grant'): ReturnStorage =>
  kept(JSON.stringify({ path, userId: ADA, act }));

describe('the page to come back to', () => {
  test.each(['/server/users', '/account', '/w/acme/settings/account'])(
    '%s is read back by the person who left it, with what they were asked for',
    (path) => {
      const storage = memoryStorage();
      keepReturnPlace(storage, { path, userId: ADA, act: 'grant' });
      expect(returnPlaceFor(storage, ADA)).toEqual({ path, act: 'grant' });
      // Reading forgets nothing: a screen asks while it is drawn.
      expect(returnPlaceFor(storage, ADA)).not.toBeNull();
      forgetReturnPlace(storage);
      expect(returnPlaceFor(storage, ADA)).toBeNull();
    },
  );

  test('another person is not brought to it', () => {
    expect(returnPlaceFor(at('/server/users'), GRACE)).toBeNull();
  });

  test.each([
    '//server/users',
    '//evil.example/server/users',
    'https://evil.example/server/users',
    'javascript:alert(1)',
    '/\\evil.example',
    '\\\\evil.example',
    '/server\\users',
    'server/users',
    '/server/users/',
    '/server/users?next=//evil.example',
    '/server/users#token',
    '/nowhere/at/all',
    '/w/..',
    '/w/.',
    '/w/%2e%2e',
    '/w//settings',
    '',
  ])('%p is no page of this app', (path) => {
    expect(returnPlaceFor(at(path), ADA)).toBeNull();
  });

  test.each([
    ['not JSON', kept('{')],
    ['nothing', kept('null')],
    ['a number', kept('7')],
    ['no path', kept(JSON.stringify({ userId: ADA, act: 'grant' }))],
    ['a path that is no text', at(['/server/users'])],
    ['an act it does not know', at('/server/users', 'erase-everything')],
  ])('%s is read as nothing kept', (_name, storage) => {
    expect(returnPlaceFor(storage, ADA)).toBeNull();
  });

  test('a browser that does not let the tab’s storage be reached gives none', () => {
    const held = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        get sessionStorage(): Storage {
          throw new Error('blocked');
        },
      },
    });
    try {
      expect(browserReturnStorage()).toBeNull();
    } finally {
      if (held === undefined) Reflect.deleteProperty(globalThis, 'window');
      else Object.defineProperty(globalThis, 'window', held);
    }
  });

  test('a store that cannot be reached keeps nothing and breaks nothing', () => {
    const refuse = (): never => {
      throw new Error('blocked');
    };
    const broken: ReturnStorage = { getItem: refuse, setItem: refuse, removeItem: refuse };
    for (const storage of [broken, null]) {
      keepReturnPlace(storage, { path: '/account', userId: ADA, act: 'erase' });
      expect(returnPlaceFor(storage, ADA)).toBeNull();
      forgetReturnPlace(storage);
    }
  });
});
