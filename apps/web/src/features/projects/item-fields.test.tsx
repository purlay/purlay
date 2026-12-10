/**
 * The panel's property values are buttons a person aims at (Fitts, `.tmp/ui-rules.md`): each one is a control's 32 tall, and
 * an empty one ("—") is wide enough to hit, not the 29px of its dash.
 */
import { describe, expect, test } from 'bun:test';
import { propButtonClasses } from './item-fields';

const named = (pattern: RegExp): readonly string[] =>
  propButtonClasses.split(' ').filter((name) => pattern.test(name));

describe('a property value in the item panel', () => {
  test('is a control tall, the row’s own height, so the value is hit across the row', () => {
    expect(named(/^min-h-/)).toEqual(['min-h-control']);
  });

  test('is never narrower than a short value, so an empty one is still a target', () => {
    expect(named(/^min-w-/)).toEqual(['min-w-24']);
  });
});
