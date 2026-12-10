/**
 * The scale says which tokens are off it, and the debt list may only name exactly those (D-387).
 *
 * Each rule is planted in a copy of the real file and must be seen to fire, and the real file must be seen to pass
 * against the real list: a ratchet that has only ever said yes is not known to hold.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseTokens, type Model } from './model';
import { debtProblems, offScale, readDebt } from './scale';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const source: unknown = JSON.parse(read('../tokens.json'));

const modelOf = (file: unknown): Model => {
  const parsed = parseTokens(file);
  if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
  return parsed.model;
};

/** A copy of the real file with one family's token changed or added. */
const withToken = (family: string, name: string, value: string): unknown => {
  const file = structuredClone(source) as Record<string, { tokens: Record<string, string>[] }>;
  const tokens = file[family]?.tokens ?? [];
  const found = tokens.find((token) => token['name'] === name);
  if (found === undefined) tokens.push({ name, value, usage: 'planted' });
  else found['value'] = value;
  return file;
};

/** A copy of the real file with one text style changed. */
const withStyle = (name: string, change: Record<string, unknown>): unknown => {
  const file = structuredClone(source) as {
    type: { groups: { styles: Record<string, unknown>[] }[] };
  };
  const found = file.type.groups
    .flatMap((group) => group.styles)
    .find((style) => style['name'] === name);
  if (found === undefined) throw new Error(`no text style ${name}`);
  Object.assign(found, change);
  return file;
};

const offNames = (file: unknown): readonly string[] =>
  offScale(modelOf(file)).map((one) => one.name);

describe('the scale', () => {
  test('passes a step of each ladder, and an alias, whose target is judged instead', () => {
    const names = offNames(source);
    for (const onScale of [
      'space-2',
      'space-0-5',
      'space-hair',
      'radius-md',
      'radius-1',
      'text-ui',
    ])
      expect(names).not.toContain(onScale);
  });

  test.each([
    ['spacing', 'space-planted', '6px'],
    ['spacing', 'space-planted', '28px'],
    ['radius', 'radius-planted', '10px'],
    ['size', 'size-planted', '18px'],
    ['borderWidth', 'stroke-planted', '1.75px'],
    ['duration', 'duration-planted', '120ms'],
    ['fontSize', 'text-planted', '15px'],
    ['leading', 'leading-planted', '18px'],
    ['tracking', 'tracking-planted', '-0.008em'],
  ])('finds a %s value off its ladder (%s: %s)', (family, name, value) => {
    expect(offNames(withToken(family, name, value))).toContain(name);
  });

  test.each([
    ['size', 'size-planted', '184px'],
    ['size', 'size-planted', '2px'],
    ['duration', 'duration-planted', '250ms'],
    ['duration', 'duration-planted', '25ms'],
    ['duration', 'duration-reveal-planted', '900ms'],
    ['borderWidth', 'stroke-planted', '1.5px'],
  ])(
    'accepts a %s value on its scale or in an exception family (%s: %s)',
    (family, name, value) => {
      expect(offNames(withToken(family, name, value))).not.toContain(name);
    },
  );

  test('judges a text style as a whole: its size a step, its line on the step’s grid, its tracking the step’s', () => {
    const style = (file: unknown, name: string): string | undefined =>
      offScale(modelOf(file)).find((one) => one.family === 'text' && one.name === name)?.value;
    // body at 1.6: 14px on 22.4px, between the step's 20 and 24.
    expect(style(withStyle('body', { lineHeight: 1.6 }), 'text-body')).toBe('14px / 22.4px / 0em');
    // label: 13px on 20.02px, the step's 20 to a hundredth; caption 12px on 16.08px, the step's 16.
    expect(style(source, 'text-label')).toBeUndefined();
    expect(style(source, 'text-caption')).toBeUndefined();
    // display: on its size and line, at -0.01em where 24px's step tracks -0.02em.
    expect(style(withStyle('display', { letterSpacing: '-0.01em' }), 'text-display')).toBe(
      '24px / 32px / -0.01em',
    );
  });

  // Migration step 4 (#1694): durations and tracking folded onto their ladders.
  test('holds every duration and every tracking on its ladder, but the motions with caps of their own', () => {
    const families = offScale(modelOf(source)).filter(
      (one) => one.family === 'duration' || one.family === 'tracking',
    );
    expect(families).toEqual([]);
  });

  // Migration step 5 (#1694): the boxes folded onto the 4px grid.
  test('holds every size on the grid but the List’s stage heading, a row its window reads that sums a hairline', () => {
    const sizes = offScale(modelOf(source)).filter((one) => one.family === 'size');
    expect(sizes.map((one) => one.name)).toEqual([
      'size-stage-head',
      'size-stage-head-comfortable',
    ]);
  });

  // Migration step 7 (#1694): line heights folded onto the 4px grid.
  test('holds every text style on its step’s lines but those off a step, and the group pill’s 16 on 13px', () => {
    const styles = offScale(modelOf(source)).filter((one) => one.family === 'text');
    expect(styles.map((one) => one.name)).toEqual([
      'text-heading',
      'text-workspace',
      'text-empty-title',
      'text-nav-count',
      'text-group-pill',
      'text-badge-count',
      'text-initials-xs',
      'text-initials-sm',
      'text-initials-lg',
    ]);
  });

  test('tracks each title whose size and line are on the scale at its step’s value', () => {
    const names = offNames(source);
    for (const title of ['text-page-title', 'text-page-title-narrow', 'text-panel-title'])
      expect(names).not.toContain(title);
  });
});

describe('the debt list', () => {
  const found = offScale(modelOf(source));

  test('holds exactly what the real file has off the scale', () => {
    expect(debtProblems(found, readDebt(read('../scale-debt.json')))).toEqual([]);
  });

  test('refuses a token newly off the scale', () => {
    const planted = offScale(modelOf(withToken('spacing', 'space-planted', '6px')));
    expect(debtProblems(planted, readDebt(read('../scale-debt.json')))).toEqual([
      'space-planted (6px) is off the scale and not on scale-debt.json: use a step, or ask for one (D-387)',
    ]);
  });

  test('refuses an entry for a token that is gone or now on the scale, so the list only shrinks', () => {
    const debt = { ...readDebt(read('../scale-debt.json')), 'space-gone': '6px' };
    expect(debtProblems(found, debt)).toEqual([
      'space-gone is on scale-debt.json but no longer off the scale: remove it from the list',
    ]);
  });

  test('refuses a listed token whose value moved, since a debt is the value it was listed at', () => {
    const debt = readDebt(read('../scale-debt.json'));
    const moved = { ...debt, 'space-1-5': '7px' };
    expect(debtProblems(found, moved)).toEqual([
      'space-1-5 is 6px but scale-debt.json lists it at 7px: a debt moves only onto the scale',
    ]);
  });

  test('refuses a list that is not a map of names to values', () => {
    expect(() => readDebt('{"tokens": ["space-1-5"]}')).toThrow('scale-debt.json');
  });
});
