/** A status's glyph: its shape says how far along, never its colour alone, and it is never in a screen reader's way. */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { StatusGlyph } from './status-glyph';

installDom();

describe('a status glyph', () => {
  test('half and three quarters are told apart by the wedge they fill, and neither is in a screen reader’s way', () => {
    const wedge = (shape: 'half' | 'three_quarters'): string | null => {
      const { container } = render(<StatusGlyph shape={shape} />);
      expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      return container.querySelector('path')?.getAttribute('d') ?? null;
    };
    const half = wedge('half');
    const most = wedge('three_quarters');
    // A half ends straight below the centre; three quarters sweep the long way and close at the centre.
    expect(half).toMatch(/^M[\d.]+ [\d.]+A[\d.]+ [\d.]+ 0 0 1 [\d.]+ [\d.]+Z$/);
    expect(most).toMatch(/^M[\d.]+ [\d.]+A[\d.]+ [\d.]+ 0 1 1 [\d.]+ [\d.]+L[\d.]+ [\d.]+Z$/);
  });
});
