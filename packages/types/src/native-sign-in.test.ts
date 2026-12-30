/** Which application a native sign-in may name in the browser (`api.ts`): the three there are, and nothing a page was handed. */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { isNativeSignInPlatform, NativeSignInPlatform } from './api';

describe('the platform of a native sign-in', () => {
  test.each(['macos', 'ios', 'windows'])('%s is one', (platform) => {
    expect(isNativeSignInPlatform(platform)).toBe(true);
    expect(Value.Check(NativeSignInPlatform, platform)).toBe(true);
  });

  test.each([['android'], ['iOS'], [''], [undefined], [null], [['ios']]])(
    '%p is not, to the guard and to the contract alike',
    (platform) => {
      expect(isNativeSignInPlatform(platform)).toBe(false);
      expect(Value.Check(NativeSignInPlatform, platform)).toBe(false);
    },
  );
});
