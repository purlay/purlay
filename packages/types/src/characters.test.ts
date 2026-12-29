/** The contract's lengths counted in characters: an emoji is one, wherever in a value it stands, and nothing else is let by. */
import { describe, expect, test } from 'bun:test';
import { Type } from '@sinclair/typebox';
import './formats';
import { fitsInCharacters } from './characters';

const schema = Type.Object({
  items: Type.Array(
    Type.Object({
      title: Type.String({ minLength: 1, maxLength: 4, format: 'name' }),
      body: Type.String({ maxLength: 4 }),
    }),
  ),
});
const holding = (title: string, body = ''): unknown => ({ items: [{ title, body }] });

describe('fitsInCharacters', () => {
  test('an emoji is one character, and a name’s edge spaces are none', () => {
    expect(fitsInCharacters(schema, holding('🚀🚀🚀🚀', '🚀🚀🚀🚀'))).toBe(true);
    expect(fitsInCharacters(schema, holding('  🚀🚀🚀🚀  '))).toBe(true);
  });

  test('one character too many is refused, and so is anything that is not a length', () => {
    expect(fitsInCharacters(schema, holding('🚀🚀🚀🚀🚀'))).toBe(false);
    expect(fitsInCharacters(schema, holding('a', '     '))).toBe(false);
    expect(fitsInCharacters(schema, holding(''))).toBe(false);
    expect(fitsInCharacters(schema, { items: [{ title: '🚀🚀🚀🚀', body: 4 }] })).toBe(false);
  });
});
