/**
 * What the screen says is wrong with a title before it is sent, held to the contract: a reason exactly when the
 * server's own schema would refuse the title the screen sends (the typed one, trimmed).
 */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { CreateWorkItemRequest } from '@purlay/types';
import { bodyProblem, characters, titleProblem } from './work-item-text';

const SAMPLES = [
  'Fix it',
  '  padded  ',
  'Çalışma alanı ğüşıöç',
  'e\u0301'.repeat(100),
  'x'.repeat(200),
  'x'.repeat(201),
  '',
  '   ',
  '\u00A0\u3000',
  '\u200B',
  ' \u200B\uFEFF ',
  'a\u200Bb',
  'מסמך\u200F',
  'a\nb',
  'a\rb',
  'a\u2028b',
  'a\u2029b',
  'a\u0085b',
  'a\tb',
  'gpj\u202Eexe',
  'a\u2066b',
  'a\u0007b',
  'a\u007Fb',
  'a\u0000b',
  'a\uD800b',
] as const;

describe('the reasons a title is refused', () => {
  // Emoji are left out here: TypeBox alone counts a length in UTF-16 units, and the API counts code points
  // (`projects.ts`), which the length tests below hold the screen to.
  test('one is given exactly when the contract refuses the title sent', () => {
    for (const typed of SAMPLES) {
      const refused = !Value.Check(CreateWorkItemRequest, { title: typed.trim() });
      expect([typed, titleProblem(typed) !== null]).toEqual([typed, refused]);
    }
  });

  test('each refused character has its own reason, and the line break wins over the length', () => {
    expect(titleProblem('a\u2028b')).toBe('lineBreak');
    expect(titleProblem('a\nb')).toBe('lineBreak');
    expect(titleProblem('a\tb')).toBe('tab');
    expect(titleProblem('gpj\u202Eexe')).toBe('direction');
    expect(titleProblem('a\u0007b')).toBe('control');
    expect(titleProblem('a\uD800b')).toBe('unsaveable');
    expect(titleProblem('')).toBe('empty');
    expect(titleProblem('   ')).toBe('blank');
    expect(titleProblem(' \u200B ')).toBe('invisible');
    expect(titleProblem('x'.repeat(201))).toBe('tooLong');
    expect(titleProblem(`${'x'.repeat(201)}\u2028y`)).toBe('lineBreak');
  });
});

describe('the length of a text', () => {
  test('is counted in characters, as the contract counts it: an emoji is one, an accent apart is another', () => {
    expect(characters('\u{1F600}'.repeat(200))).toBe(200);
    expect(titleProblem('\u{1F600}'.repeat(200))).toBeNull();
    expect(titleProblem('\u{1F600}'.repeat(201))).toBe('tooLong');
    expect(characters('e\u0301')).toBe(2);
    expect(bodyProblem('\u{1F600}'.repeat(10_000))).toBeNull();
    expect(bodyProblem('y'.repeat(10_001))).toBe('tooLong');
  });
});
