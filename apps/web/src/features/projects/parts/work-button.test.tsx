/**
 * The Projects buttons' tiers and heights (polish v5.2): a button is one height, never two height classes for the stylesheet's
 * order to settle (nothing merges classes here), a primary is a page head's 36 unless it sits in a toolbar, where it is the
 * toolbar's 32, and a disabled primary stays a primary in half tone while every other tier greys out.
 */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { WorkButton, workButtonClasses, type ButtonHeight, type Tier } from './work-button';

installDom();

const TIERS: readonly Tier[] = ['primary', 'secondary', 'ghost', 'danger', 'quiet'];
const HEIGHTS: readonly (ButtonHeight | undefined)[] = [undefined, 'small', 'control', 'primary'];

const named = (classes: string, pattern: RegExp): readonly string[] =>
  classes.split(' ').filter((name) => pattern.test(name));

describe('a Projects button', () => {
  test('is one height, one corner and one padding, whatever its tier and height', () => {
    for (const tier of TIERS) {
      for (const height of HEIGHTS) {
        const classes = workButtonClasses(tier, height);
        const say = `${tier} at ${height ?? 'its own height'}`;
        expect(named(classes, /^h-/), say).toHaveLength(1);
        expect(named(classes, /^rounded-/), say).toHaveLength(1);
        expect(named(classes, /^px-/), say).toHaveLength(1);
      }
    }
  });

  test('a primary is 36 in a page’s head and 32 in a toolbar, with a little more room either side than a secondary', () => {
    expect(named(workButtonClasses('primary'), /^h-/)).toEqual(['h-primary']);
    expect(named(workButtonClasses('primary', 'control'), /^(h|px)-/)).toEqual([
      'h-control',
      'px-3-5',
    ]);
    expect(named(workButtonClasses('secondary'), /^(h|px)-/)).toEqual(['h-control', 'px-3']);
    // A dialog's Cancel beside its primary: the primary's height, a control's corners.
    expect(named(workButtonClasses('secondary', 'primary'), /^(h|rounded)-/)).toEqual([
      'h-primary',
      'rounded-md',
    ]);
  });

  test('an outlined tier lets the keyboard’s outline sit on it; a filled one draws it inside, in its own ink (left menu v1, decision 13)', () => {
    for (const tier of TIERS) {
      const filled = tier === 'primary' || tier === 'danger';
      const classes = workButtonClasses(tier);
      // An outlined tier takes the screens' one rule, the outline on it (`index.css`); a filled one moves it 2px inside its edge,
      // in white, so nothing is drawn outside the control and the line is not lost on the fill.
      expect(classes.includes('focus-visible:-outline-offset-focus-filled'), tier).toBe(filled);
      expect(classes.includes('focus-visible:outline-on-accent'), tier).toBe(filled);
      if (!filled) expect(classes.includes('outline-offset'), tier).toBe(false);
    }
  });

  test('a disabled primary is the primary in half tone; every other tier greys out', () => {
    const { getByRole } = render(
      <WorkButton tier="primary" glyph="plus" disabled>
        New item
      </WorkButton>,
    );
    const button = getByRole('button', { name: 'New item' });
    expect(button.className).toContain('disabled:bg-primary-disabled-bg');
    expect(button.className).not.toContain('disabled:bg-disabled-bg');
    expect(button.querySelector('svg')?.getAttribute('class')).toContain(
      'group-disabled:text-primary-disabled-ink',
    );
    for (const tier of TIERS.filter((each) => each !== 'primary')) {
      expect(workButtonClasses(tier), tier).toContain('disabled:bg-disabled-bg');
    }
  });
});
