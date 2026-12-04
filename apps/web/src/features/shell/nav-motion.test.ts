/**
 * The sidebar's motion reads its lengths off the built stylesheet, which may spell `280ms` as `.28s` (left menu v1 §7).
 */
import { describe, expect, test } from 'bun:test';
import { toMilliseconds } from './nav-motion';

describe('a token’s length', () => {
  test('is read with its unit: seconds and milliseconds alike, and nothing for what is not a length', () => {
    expect(toMilliseconds('.28s')).toBe(280);
    expect(toMilliseconds('280ms')).toBe(280);
    expect(toMilliseconds(' 0.16s ')).toBe(160);
    expect(toMilliseconds('0ms')).toBe(0);
    expect(toMilliseconds('0s')).toBe(0);
    expect(toMilliseconds('')).toBe(0);
  });
});
