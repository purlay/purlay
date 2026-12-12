import { describe, expect, test } from 'bun:test';
import { excerptAround } from './excerpt-around';

describe('a line cut around a label', () => {
  test('a line within the bound is whole', () => {
    expect(excerptAround('kısa metin', 'metin', 20)).toBe('kısa metin');
  });

  test('the label is kept inside the cut, with an ellipsis on each side that was cut', () => {
    const line = excerptAround(`${'a'.repeat(100)} WEB-12 ${'b'.repeat(100)}`, 'WEB-12', 30);
    expect(line.startsWith('…')).toBe(true);
    expect(line.endsWith('…')).toBe(true);
    expect(line).toContain('WEB-12');
    expect(Array.from(line).length).toBe(32);
  });

  test('a label near the start cuts only the end, and no label cuts the end too', () => {
    expect(excerptAround(`WEB-12 ${'b'.repeat(100)}`, 'WEB-12', 20).startsWith('WEB-12')).toBe(
      true,
    );
    expect(excerptAround('x'.repeat(50), undefined, 10)).toBe(`${'x'.repeat(10)}…`);
  });

  test('a cut never splits a character made of two code units', () => {
    const line = excerptAround('😀'.repeat(50), '😀', 10);
    expect(Array.from(line).filter((each) => each === '😀').length).toBe(10);
  });
});
