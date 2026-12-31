/**
 * The token file is judged, and the judge is seen to refuse.
 *
 * Every rule `model.ts` and `audit.ts` state is planted here in a copy of the real
 * file and must turn the verdict red — a validator that has only ever been run on
 * a good file is a validator nobody has seen work (`CONTRIBUTING.md` §6.4). The
 * untouched copy must stay green, or "red" would mean nothing either.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { audit, contrastFindings, pairReport } from './audit';
import { contrastRatio } from './contrast';
import { emit, RANGES } from './emit';
import { CALM_TOKEN, parseTokens, type Model } from './model';
import { decisionReader, judgeExceptions, parseExceptions } from './exceptions';
import { EXEMPT, PAIRS } from './pairs';

const realExceptions = parseExceptions(
  readFileSync(new URL('../exceptions.json', import.meta.url), 'utf8'),
);
const decisions = decisionReader(new URL('../../../docs/decisions', import.meta.url).pathname);

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const source: unknown = JSON.parse(read('../tokens.json'));

/** A deep copy of the real file that a test may damage. */
const copy = (): Record<string, unknown> => {
  const clone: unknown = structuredClone(source);
  if (typeof clone !== 'object' || clone === null || Array.isArray(clone))
    throw new Error('not an object');
  return Object.fromEntries(Object.entries(clone));
};

const sound = (): Model => {
  const parsed = parseTokens(source);
  if (!parsed.ok)
    throw new Error(`the real tokens.json is not sound:\n${parsed.problems.join('\n')}`);
  return parsed.model;
};

/** Edit a family's token in a copy: `damage(file, 'spacing', 'space-1', { value: '5px' })`. */
const damage = (
  file: Record<string, unknown>,
  family: string,
  token: string,
  change: Record<string, unknown>,
): void => {
  const group: unknown = family === 'color' ? file['color'] : file[family];
  if (
    typeof group !== 'object' ||
    group === null ||
    !('tokens' in group) ||
    !Array.isArray(group.tokens)
  ) {
    throw new Error(`no family ${family}`);
  }
  const found: unknown = group.tokens.find(
    (entry: unknown) =>
      typeof entry === 'object' && entry !== null && 'name' in entry && entry.name === token,
  );
  if (typeof found !== 'object' || found === null)
    throw new Error(`no token ${token} in ${family}`);
  Object.assign(found, change);
};

/** Edit a text style in a copy: `restyle(file, 'body', { lineHeight: 1.8 })`. */
const restyle = (
  file: Record<string, unknown>,
  name: string,
  change: Record<string, unknown>,
): void => {
  const type = file['type'];
  if (typeof type !== 'object' || type === null || !('groups' in type)) throw new Error('no type');
  const groups = type.groups as readonly { styles: readonly Record<string, unknown>[] }[];
  const found = groups.flatMap((group) => group.styles).find((style) => style['name'] === name);
  if (found === undefined) throw new Error(`no text style ${name}`);
  Object.assign(found, change);
};

const problemsOf = (file: unknown): readonly string[] => {
  const parsed = parseTokens(file);
  return parsed.ok ? [] : parsed.problems;
};

describe('the real token file', () => {
  test('is sound', () => {
    expect(problemsOf(source)).toEqual([]);
  });

  test('is readable: every pair in pairs.ts meets its ratio in every theme, or a named exception says why (D-401)', () => {
    expect(audit(sound(), realExceptions)).toEqual([]);
  });

  test('every contrast exception still matches a pair under its floor, and its record names it (D-401)', () => {
    expect(
      judgeExceptions(contrastFindings(sound()), realExceptions, decisions, ['contrast']).problems,
    ).toEqual([]);
  });

  test('a disabled control’s words stay legible on its grey fill in every theme, and no half-tone primary is left (owner, 2026-12-05)', () => {
    const model = sound();
    const pair = PAIRS.find(
      (each) => each.foreground === 'disabled-ink' && each.background === 'disabled-bg',
    );
    expect(pair?.minimum).toBe(3);
    expect(model.colors.some((color) => color.name.startsWith('primary-disabled'))).toBe(false);
  });

  test('a secondary button’s hover is its own, lighter step in light, and the ghost hover and the press stay as they were (D-400)', () => {
    const model = sound();
    const value = (name: string, theme: 'dark' | 'light' | 'midnight'): string | undefined =>
      model.colors.find((color) => color.name === name)?.resolved[theme];
    expect(value('button-secondary-hover', 'light')).toBe('#eef1f7');
    expect(value('button-secondary-hover', 'dark')).toBe(value('button-hover', 'dark'));
    expect(value('button-secondary-hover', 'midnight')).toBe(value('button-hover', 'midnight'));
    expect(value('button-hover', 'light')).toBe('#e4e7ee');
    expect(value('button-press', 'light')).toBe('#dde1ea');
    const rules = (background: string): typeof PAIRS =>
      PAIRS.filter((pair) => pair.background === background || pair.foreground === background);
    expect(
      rules('button-secondary-hover').some(
        (pair) =>
          pair.foreground === 'button-secondary-hover' && pair.background === 'table-surface',
      ),
    ).toBe(true);
    expect(
      rules('button-secondary-hover').some(
        (pair) => pair.foreground === 'ink' && pair.background === 'button-secondary-hover',
      ),
    ).toBe(true);
    expect(
      rules('button-secondary-hover').some(
        (pair) =>
          pair.foreground === 'button-edge-hover' && pair.background === 'button-secondary-hover',
      ),
    ).toBe(true);
  });

  test('has every theme complete, and dark first: black, the light one, and Midnight (D-184)', () => {
    const model = sound();
    expect(model.themes.map((theme) => theme.id)).toEqual(['dark', 'light', 'midnight']);
    expect(model.defaultTheme).toBe('dark');
    for (const color of model.colors) {
      expect(Object.keys(color.resolved).sort()).toEqual(['dark', 'light', 'midnight']);
    }
  });

  test('draws Midnight dark: it is a dark theme for the platform’s scrollbars and form controls', () => {
    const css = emit(sound())['tokens.css'];
    const midnight = css.slice(css.indexOf("[data-theme='midnight']"));
    expect(midnight.slice(0, midnight.indexOf('}'))).toContain('color-scheme: dark;');
  });

  test('carries no contrast figure in prose: the table owns the numbers', () => {
    for (const color of sound().colors) {
      expect(color.usage).not.toMatch(/≥|\d+(?:\.\d+)?:1/);
    }
  });
});

describe('the committed generated files', () => {
  test('are exactly what the source produces', () => {
    const files = emit(sound());
    expect(read('./generated/tokens.css')).toBe(files['tokens.css']);
    expect(read('./generated/theme.css')).toBe(files['theme.css']);
    expect(read('./generated/names.ts')).toBe(files['names.ts']);
  });

  test('are deterministic', () => {
    expect(emit(sound())).toEqual(emit(sound()));
  });
});

describe('the validator refuses', () => {
  // Whether a whole pixel is on the ladder is the scale's question, with its debt list (`scale.ts`, D-387); no
  // nudge below 24px is licensed here any more.
  test('a spacing step that is not a whole pixel', () => {
    const half = copy();
    damage(half, 'spacing', 'space-1', { value: '5.5px' });
    expect(problemsOf(half).join('\n')).toContain('5.5px is not a whole pixel');
  });

  test('an alias that leaves its family, points at nothing, or at another alias', () => {
    const across = copy();
    damage(across, 'radius', 'radius-md', { value: '{space-2}' });
    expect(problemsOf(across).join('\n')).toContain('alias {space-2} is not a radius token');
    const chained = copy();
    damage(chained, 'radius', 'radius-control', { value: '{radius-md}' });
    expect(problemsOf(chained).join('\n')).toContain('alias {radius-md} is an alias');
  });

  test('a type step that is not the base times a power of the ratio, or a half power on the second strand', () => {
    const file = copy();
    // 14 × 1.125^1.5 rounds to 17: a half power, and text-lg is not on the second strand.
    damage(file, 'fontSize', 'text-lg', { value: '17px' });
    expect(problemsOf(file).join('\n')).toContain('17px is not 14px times a power of 1.125');
    const second = copy();
    damage(second, 'fontSize', 'text-ui', { value: '12.5px' });
    expect(problemsOf(second).join('\n')).toContain(
      '12.5px is not 14px times a half power of 1.125',
    );
  });

  test('a step line height off the spacing grid', () => {
    const file = copy();
    damage(file, 'leading', 'leading-5', { value: '18px' });
    expect(problemsOf(file).join('\n')).toContain('line height 18px is not on the 4px grid');
  });

  test('a ladder that names a token of another family', () => {
    const file = copy();
    const scale = file['scale'];
    if (typeof scale !== 'object' || scale === null || !('radius' in scale))
      throw new Error('no scale');
    scale.radius = { steps: ['space-1'] };
    expect(problemsOf(file).join('\n')).toContain('"space-1" is not a radius token');
  });

  test('a text style whose size names a step that is not there', () => {
    const file = copy();
    const type = file['type'];
    if (
      typeof type !== 'object' ||
      type === null ||
      !('groups' in type) ||
      !Array.isArray(type.groups)
    )
      throw new Error('no type');
    const [first] = type.groups as { styles: { fontSize: string }[] }[];
    const style = first?.styles[0];
    if (style === undefined) throw new Error('no style');
    style.fontSize = '{text-huge}';
    expect(problemsOf(file).join('\n')).toContain('alias {text-huge} is not a fontSize token');
  });

  test('a weight the system does not have', () => {
    const file = copy();
    const type = file['type'];
    if (
      typeof type !== 'object' ||
      type === null ||
      !('groups' in type) ||
      !Array.isArray(type.groups)
    ) {
      throw new Error('no type groups');
    }
    const first: unknown = type.groups[0];
    if (
      typeof first !== 'object' ||
      first === null ||
      !('styles' in first) ||
      !Array.isArray(first.styles)
    ) {
      throw new Error('no styles');
    }
    Object.assign(first.styles[0], { fontWeight: 700 });
    expect(problemsOf(file).join('\n')).toContain('is not 400, 500 or 600');
  });

  test("a text style's line height outside 1.2 to 1.7 that is not its step's line on the 4px grid", () => {
    const loose = copy();
    restyle(loose, 'body', { lineHeight: 1.8 });
    expect(problemsOf(loose).join('\n')).toContain('line height 1.8 is not 1.2 to 1.7');
    // 15px has no step, so 15 × 1.7334 (26px) is judged by the ratio alone.
    const offStep = copy();
    restyle(offStep, 'heading', { lineHeight: 1.7334 });
    expect(problemsOf(offStep).join('\n')).toContain('line height 1.7334 is not 1.2 to 1.7');
  });

  test("but not a line height past 1.7 that is its step's line: 14px on 24px is 1.7143 (D-387 step 7)", () => {
    const file = copy();
    restyle(file, 'body', { lineHeight: 1.7143 });
    expect(problemsOf(file)).toEqual([]);
  });

  test('a motion longer than the system allows: 300ms for a layout move, the longest (UX §9, D-366)', () => {
    const file = copy();
    damage(file, 'duration', 'duration-collapse', { value: '301ms' });
    expect(problemsOf(file).join('\n')).toContain('longer than the 300ms');
    const layout = copy();
    damage(layout, 'duration', 'duration-layout', { value: '280ms' });
    expect(problemsOf(layout)).toEqual([]);
  });

  test('the two loops (a shimmer, an action button’s waiting ring) may turn for up to two seconds, and no other motion may', () => {
    const ring = copy();
    damage(ring, 'duration', 'duration-spin', { value: '2000ms' });
    expect(problemsOf(ring)).toEqual([]);
    const slower = copy();
    damage(slower, 'duration', 'duration-spin', { value: '2100ms' });
    expect(problemsOf(slower).join('\n')).toContain('longer than the 2000ms');
    const morph = copy();
    damage(morph, 'duration', 'duration-morph-in', { value: '720ms' });
    expect(problemsOf(morph).join('\n')).toContain('longer than the 300ms');
  });

  test('a spring is a CSS linear() curve: its points numbers, its stops in order within the curve', () => {
    const spring = copy();
    damage(spring, 'easing', 'easing-spring', {
      value: 'linear(0, 0.4 20%, 1.08 55%, 0.98 80%, 1)',
    });
    expect(problemsOf(spring)).toEqual([]);
    for (const value of [
      'linear(0, 1.1 80%, 1 40%)',
      'linear(0, big, 1)',
      'linear(0, 1 120%)',
      'linear()',
      'steps(4)',
    ]) {
      const wrong = copy();
      damage(wrong, 'easing', 'easing-spring', { value });
      expect({ value, said: problemsOf(wrong).join('\n') }).toEqual({
        value,
        said: expect.stringContaining('linear(') as string,
      });
    }
  });

  test('a celebration may run for seconds, the whole family under one cap of five seconds, and nothing else may (D-261)', () => {
    // The one that exists is over the interface's 300ms and is fine.
    expect(problemsOf(copy()).join('\n')).not.toContain('longer than');
    // The family is its name and what is named under it, up to five seconds.
    const long = copy();
    damage(long, 'duration', 'duration-celebrate', { value: '5200ms' });
    expect(problemsOf(long).join('\n')).toContain('"duration-celebrate": 5200ms');
    const named = copy();
    damage(named, 'duration', 'duration-collapse', {
      name: 'duration-celebrate-release',
      value: '5000ms',
    });
    expect(problemsOf(named).join('\n')).not.toContain('longer than');
    // A motion that only looks like it (a different word) gets no allowance.
    const other = copy();
    damage(other, 'duration', 'duration-collapse', {
      name: 'duration-celebratex',
      value: '3000ms',
    });
    expect(problemsOf(other).join('\n')).toContain('longer than the 300ms');
  });

  test('a saved cell’s fading fill may run 1.2s, and that name alone (the table spec §7, D-448)', () => {
    // The one that exists is over the interface's 300ms and is fine.
    expect(problemsOf(copy()).join('\n')).not.toContain('"duration-save-fade"');
    const long = copy();
    damage(long, 'duration', 'duration-save-fade', { value: '1300ms' });
    expect(problemsOf(long).join('\n')).toContain('longer than the 1200ms');
    // A name beside it gets no allowance.
    const other = copy();
    damage(other, 'duration', 'duration-save-fade', { name: 'duration-save-fadeout' });
    expect(problemsOf(other).join('\n')).toContain('longer than the 300ms');
  });

  test('a flow’s moment may run a second, the family under that one cap, and nothing that only looks like it (#2233)', () => {
    // The ones that exist are over the interface's 300ms and are fine.
    expect(problemsOf(copy()).join('\n')).not.toContain('"duration-moment-');
    const long = copy();
    damage(long, 'duration', 'duration-moment-sign-in', { value: '1100ms' });
    expect(problemsOf(long).join('\n')).toContain('longer than the 1000ms');
    const other = copy();
    damage(other, 'duration', 'duration-moment-sign-in', { name: 'duration-momentary' });
    expect(problemsOf(other).join('\n')).toContain('longer than the 300ms');
  });

  test('a colour that is missing from one theme', () => {
    const file = copy();
    damage(file, 'color', 'ink', { value: { dark: '#e6e8eb' } });
    expect(problemsOf(file).join('\n')).toContain('no value for theme light');
  });

  test('a colour that is not in the accepted forms', () => {
    const file = copy();
    damage(file, 'color', 'ink', { value: { dark: 'red', midnight: 'red', light: '#111418' } });
    expect(problemsOf(file).join('\n')).toContain('"red" is not');
  });

  test('upper-case hex, which would make two spellings of one colour', () => {
    const file = copy();
    damage(file, 'color', 'ink', {
      value: { dark: '#E6E8EB', midnight: '#E6E8EB', light: '#111418' },
    });
    expect(problemsOf(file).join('\n')).toContain('lower case');
  });

  test('an alias to a colour that does not exist', () => {
    const file = copy();
    damage(file, 'color', 'focus-ring', { value: '{no-such-colour}' });
    expect(problemsOf(file).join('\n')).toContain('is not a colour token');
  });

  test('an alias cycle', () => {
    const file = copy();
    damage(file, 'color', 'danger-text', {
      value: { dark: '{focus-ring}', midnight: '{focus-ring}', light: '#b91c1c' },
    });
    damage(file, 'color', 'focus-ring', { value: '{danger-text}' });
    expect(problemsOf(file).join('\n')).toContain('alias cycle');
  });

  test('one string for every theme that is not an alias', () => {
    const file = copy();
    damage(file, 'color', 'ink', { value: '#e6e8eb' });
    expect(problemsOf(file).join('\n')).toContain('must be an alias');
  });

  test('a name used twice', () => {
    const file = copy();
    damage(file, 'spacing', 'space-2', { name: 'space-1' });
    expect(problemsOf(file).join('\n')).toContain('"space-1" is already a spacing token');
  });

  test('a colour wearing another family’s prefix', () => {
    const file = copy();
    damage(file, 'color', 'scrim', { name: 'space-scrim' });
    expect(problemsOf(file).join('\n')).toContain('belongs to another family');
  });

  test('a token outside its family’s namespace', () => {
    const file = copy();
    damage(file, 'radius', 'radius-sm', { name: 'corner-sm' });
    expect(problemsOf(file).join('\n')).toContain('must start with "radius-"');
  });

  test.each(['1.5', '-0.2', '35%', '0.355', 'half'])(
    'an opacity that is not a share from 0 to 1 in hundredths (%s)',
    (value) => {
      const file = copy();
      damage(file, 'opacity', 'opacity-carried', { value });
      expect(problemsOf(file).join('\n')).toContain('opacity "opacity-carried"');
    },
  );

  test('layers that do not go from lowest to highest', () => {
    const file = copy();
    damage(file, 'zIndex', 'z-popover', { value: '5' });
    expect(problemsOf(file).join('\n')).toContain('lowest to highest');
  });

  test('a pill radius that is not radius-pill', () => {
    const file = copy();
    damage(file, 'radius', 'radius-md', { value: '40px' });
    expect(problemsOf(file).join('\n')).toContain('only radius-pill may be one');
  });

  test('a shadow that is not "x y blur spread colour"', () => {
    const file = copy();
    damage(file, 'shadow', 'shadow-float', { value: 'big' });
    expect(problemsOf(file).join('\n')).toContain('is not "x y blur spread colour"');
  });

  test('a share of the words’ colour mixed with anything but transparent', () => {
    const file = copy();
    damage(file, 'shadow', 'shadow-pill-hover', {
      value: 'inset 0 0 0 1px color-mix(in srgb, currentcolor 16%, #ff0000)',
    });
    expect(problemsOf(file).join('\n')).toContain('is not "x y blur spread colour"');
  });

  test('an easing curve outside [0, 1] on the time axis', () => {
    const file = copy();
    damage(file, 'easing', 'easing-standard', { value: 'cubic-bezier(2, 0, 0, 1)' });
    expect(problemsOf(file).join('\n')).toContain('cubic-bezier');
  });

  test('a font that is a URL rather than a file this app serves, so no third party is asked', () => {
    const file = copy();
    const type = file['type'];
    if (typeof type !== 'object' || type === null) throw new Error('no type');
    Object.assign(type, {
      fonts: [
        {
          family: 'Inter',
          file: 'https://fonts.example/Inter.woff2',
          weight: '400',
          range: 'latin',
        },
      ],
    });
    expect(problemsOf(file)).not.toEqual([]);
  });

  test('a family nothing generates anything from', () => {
    const file = copy();
    file['blur'] = { tokens: [{ name: 'blur-soft', value: '4px', usage: 'x' }] };
    expect(problemsOf(file)).not.toEqual([]);
  });

  test('a type style named like a colour', () => {
    const file = copy();
    const type = file['type'];
    if (
      typeof type !== 'object' ||
      type === null ||
      !('groups' in type) ||
      !Array.isArray(type.groups)
    ) {
      throw new Error('no type groups');
    }
    const group: unknown = type.groups[0];
    if (
      typeof group !== 'object' ||
      group === null ||
      !('styles' in group) ||
      !Array.isArray(group.styles)
    ) {
      throw new Error('no styles');
    }
    Object.assign(group.styles[0], { name: 'ink' });
    expect(problemsOf(file).join('\n')).toContain('the same name as a colour');
  });

  test('a theme that is none of dark, light or midnight', () => {
    const file = copy();
    const color = file['color'];
    if (typeof color !== 'object' || color === null) throw new Error('no color');
    Object.assign(color, {
      themes: [
        { id: 'dark', name: 'Dark' },
        { id: 'sepia', name: 'Sepia' },
      ],
    });
    expect(problemsOf(file).join('\n')).toContain('must be "dark", "light" or "midnight"');
  });

  test('and reports every problem at once, not the first', () => {
    const file = copy();
    damage(file, 'spacing', 'space-1', { value: '26px' });
    damage(file, 'duration', 'duration-collapse', { value: '301ms' });
    expect(problemsOf(file).length).toBeGreaterThanOrEqual(2);
  });
});

describe('the audit refuses', () => {
  test('a Midnight colour that has stopped being readable, as it does a dark or a light one (D-184)', () => {
    const file = copy();
    damage(file, 'color', 'ink-muted', {
      value: { dark: '#a9a9b1', midnight: '#2a2f36', light: '#5a626e' },
    });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model).join('\n')).toContain('ink-muted on surface-100 (midnight)');
  });

  test('a colour that has stopped being readable', () => {
    const file = copy();
    damage(file, 'color', 'ink-muted', {
      value: { dark: '#2a2f36', midnight: '#2a2f36', light: '#5a626e' },
    });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model).join('\n')).toContain('ink-muted on surface-100 (dark)');
  });

  test('a field’s edge so faint it cannot be found, and its bottom edge under 3:1, which are accessibility and hard (WCAG 1.4.11, D-401)', () => {
    const faint = copy();
    damage(faint, 'color', 'field-edge', {
      value: { dark: '#232327', midnight: '#232327', light: '#eceef2' },
    });
    const parsedFaint = parseTokens(faint);
    if (!parsedFaint.ok) throw new Error(parsedFaint.problems.join('\n'));
    expect(audit(parsedFaint.model).join('\n')).toContain('field-edge on surface-100 (light)');

    const file = copy();
    // The soft sides' own value: a bottom drawn in it would leave the field without a 3:1 boundary.
    damage(file, 'color', 'field-edge-bottom', {
      value: { dark: '#4a4a53', midnight: '#4b4b6e', light: '#b9c0cd' },
    });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    const said = audit(parsed.model).join('\n');
    expect(said).toContain('field-edge-bottom on field (light)');
    expect(said).toContain('field-edge-bottom on table-surface (dark)');
  });

  test('an input’s edge under 3:1 fails unless a named exception covers that pair (D-401)', () => {
    const findings = contrastFindings(sound());
    expect(findings.map((one) => one.site)).toContain(
      'contrast border-strong on surface-000 (light)',
    );
    expect(audit(sound()).join('\n')).toContain('border-strong on surface-000 (light)');
  });
});

describe('the contrast report: taste, measured, never failing (D-401)', () => {
  test('only a surface step is taste: no pair held to a text’s or a boundary’s floor is in the surface tier', () => {
    const surfaces = PAIRS.filter((pair) => pair.tier === 'surface');
    expect(surfaces.length).toBeGreaterThan(0);
    for (const pair of surfaces)
      expect([pair.foreground, pair.minimum < 3]).toEqual([pair.foreground, true]);
  });

  test('a button’s edge so dark it reads as an outline is reported past its ceiling, not refused (D-390, D-400)', () => {
    const file = copy();
    // D-390's resting control edge, 3.37:1 on white: the line the owner called black.
    damage(file, 'color', 'button-edge', {
      value: { dark: '#6d6d78', midnight: '#6d6d78', light: '#868c9b' },
    });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model, realExceptions)).toEqual([]);
    const said = pairReport(parsed.model).join('\n');
    expect(said).toContain('button-edge on table-surface (light)');
    expect(said).toContain('button-edge on table-surface (dark)');
    expect(said).toContain('at most');
  });

  test('a field’s edge so dark it reads as an outline is reported past its ceiling, not refused (D-400)', () => {
    const dark = copy();
    damage(dark, 'color', 'field-edge', {
      value: { dark: '#797981', midnight: '#7d7da0', light: '#868c9b' },
    });
    const parsedDark = parseTokens(dark);
    if (!parsedDark.ok) throw new Error(parsedDark.problems.join('\n'));
    expect(audit(parsedDark.model, realExceptions)).toEqual([]);
    const said = pairReport(parsedDark.model).join('\n');
    expect(said).toContain('field-edge on surface-100 (dark)');
    expect(said).toContain('at most');
  });

  test('a surface that sinks into its page is reported under its step, not refused (D-368, D-390)', () => {
    const file = copy();
    const page = parseTokens(file);
    if (!page.ok) throw new Error(page.problems.join('\n'));
    const tablePage = page.model.colors.find((color) => color.name === 'table-page');
    damage(file, 'color', 'table-surface', { value: tablePage?.resolved });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    // A chart's line drawn on the surface may now fail its own 3:1 floor, which is hard; the step is not.
    expect(audit(parsed.model, realExceptions).join('\n')).not.toContain(
      'table-surface on table-page',
    );
    expect(pairReport(parsed.model).join('\n')).toContain(
      'table-surface on table-page (dark) is 1.00:1',
    );
  });

  test('a colour nobody decided anything about', () => {
    const file = copy();
    const color = file['color'];
    if (
      typeof color !== 'object' ||
      color === null ||
      !('tokens' in color) ||
      !Array.isArray(color.tokens)
    ) {
      throw new Error('no colors');
    }
    color.tokens.push({
      name: 'brand-new',
      value: { dark: '#ffffff', light: '#000000', midnight: '#ffffff' },
      usage: 'x',
    });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model).join('\n')).toContain('colour "brand-new" has no contrast decision');
  });

  test('a translucent colour in a pair, which has no contrast of its own', () => {
    const file = copy();
    damage(file, 'color', 'ink', {
      value: { dark: '#e6e8eb80', midnight: '#e6e8eb80', light: '#111418' },
    });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model).join('\n')).toContain('no contrast of its own');
  });
});

describe('the audit also refuses', () => {
  test('a pair that names a colour the file no longer has', () => {
    const file = copy();
    const color = file['color'];
    if (
      typeof color !== 'object' ||
      color === null ||
      !('tokens' in color) ||
      !Array.isArray(color.tokens)
    ) {
      throw new Error('no colors');
    }
    color.tokens = color.tokens.filter(
      (entry: unknown) =>
        !(
          typeof entry === 'object' &&
          entry !== null &&
          'name' in entry &&
          entry.name === 'syntax-keyword'
        ),
    );
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model).join('\n')).toContain('lacks one of them');
  });

  test('an exemption for a colour that is not there', () => {
    const file = copy();
    const color = file['color'];
    if (
      typeof color !== 'object' ||
      color === null ||
      !('tokens' in color) ||
      !Array.isArray(color.tokens)
    ) {
      throw new Error('no colors');
    }
    color.tokens = color.tokens.filter(
      (entry: unknown) =>
        !(typeof entry === 'object' && entry !== null && 'name' in entry && entry.name === 'scrim'),
    );
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(audit(parsed.model).join('\n')).toContain('EXEMPT names "scrim"');
  });
});

describe('contrast', () => {
  test('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    // The textbook just-failing grey on white.
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  test('is symmetric', () => {
    expect(contrastRatio('#0d0f12', '#e6e8eb')).toBe(contrastRatio('#e6e8eb', '#0d0f12'));
  });

  test('the table asks about colours that exist, and its exemptions are real', () => {
    const names = new Set(sound().colors.map((color) => color.name));
    for (const pair of PAIRS) {
      expect(names.has(pair.foreground)).toBe(true);
      expect(names.has(pair.background)).toBe(true);
    }
    for (const name of Object.keys(EXEMPT)) expect(names.has(name)).toBe(true);
  });
});

describe('the ranges of a face with a Turkish file', () => {
  /** Every code point a `unicode-range` names. */
  const letters = (range: string): number[] =>
    range.split(', ').flatMap((part) => {
      const [, first, last = first] = /^U\+([\dA-F]+)(?:-([\dA-F]+))?$/.exec(part) ?? [];
      if (first === undefined || last === undefined) throw new Error(`not a range: ${part}`);
      const start = Number.parseInt(first, 16);
      return Array.from({ length: Number.parseInt(last, 16) - start + 1 }, (_, i) => start + i);
    });
  const latin = letters(RANGES.latin);
  const latinExt = letters(RANGES['latin-ext']);
  const rest = letters(RANGES['latin-ext-rest']);
  const turkish = letters(RANGES.turkish);
  /** The dagger †: Latin's range names it with its whole block, but only the Latin Extended file draws it. */
  const DAGGER = 0x2020;

  test('name no letter twice but the dagger, so one letter never fetches two files', () => {
    expect(turkish.filter((letter) => rest.includes(letter))).toEqual([]);
    expect(turkish.filter((letter) => latin.includes(letter))).toEqual([]);
    expect(rest.filter((letter) => latin.includes(letter))).toEqual([DAGGER]);
  });

  test('leave out no letter: Turkish and the rest are Latin Extended, but for what Latin already holds', () => {
    expect([...turkish, ...rest].sort((a, b) => a - b)).toEqual(
      latinExt.filter((letter) => letter === DAGGER || !latin.includes(letter)),
    );
  });
});

describe('the generated CSS', () => {
  const files = emit(sound());

  test('carries the default theme on :root and the light theme after it, so the later block wins', () => {
    const css = files['tokens.css'];
    expect(css.indexOf(":root,\n[data-theme='dark']")).toBeGreaterThan(-1);
    expect(css.indexOf("[data-theme='light']")).toBeGreaterThan(css.indexOf("[data-theme='dark']"));
    expect(css).toContain('color-scheme: dark;');
    expect(css).toContain('color-scheme: light;');
  });

  test('keeps an alias an alias, so the link survives a change to its target', () => {
    expect(files['tokens.css']).toContain('--danger-text: var(--danger);');
    // A role and a text style's size follow their primitive (D-387).
    expect(files['tokens.css']).toContain('--radius-md: var(--radius-2);');
    expect(files['tokens.css']).toContain('--radius-2: 8px;');
    expect(files['tokens.css']).toContain('--text-label-size: var(--text-ui);');
  });

  test('gives code each length in px, the number the stylesheet holds (D-387)', () => {
    const model = sound();
    for (const token of [...model.spacing, ...model.size]) {
      expect(files['names.ts']).toContain(
        `  '${token.name}': ${String(Number.parseFloat(token.value))},`,
      );
    }
    expect(files['names.ts']).toContain("  'size-control': 32,");
  });

  test('gives the carried row’s place its share, one opacity the List, the Board and My work all read (D-387)', () => {
    expect(files['tokens.css']).toContain('--opacity-carried: 0.35;');
    expect(files['names.ts']).toContain("'opacity-carried'");
  });

  test('turns every motion off under prefers-reduced-motion, but the calm fade that stands in for the left menu’s moves', () => {
    const css = files['tokens.css'];
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    for (const token of sound().duration.filter(({ name }) => name !== CALM_TOKEN))
      expect(block).toContain(`--${token.name}: 0ms;`);
    expect(block).not.toContain(`--${CALM_TOKEN}:`);
    expect(css).toContain(`--${CALM_TOKEN}: 100ms;`);
  });

  test('defines every themed property in every theme, so no theme inherits another’s value', () => {
    const css = files['tokens.css'];
    const at = (id: string): number => css.indexOf(`[data-theme='${id}']`);
    const dark = css.slice(0, at('light'));
    const light = css.slice(at('light'), at('midnight'));
    const midnight = css.slice(at('midnight'), css.indexOf(':root {'));
    for (const color of sound().colors) {
      expect(dark).toContain(`--${color.name}:`);
      expect(light).toContain(`--${color.name}:`);
      expect(midnight).toContain(`--${color.name}:`);
    }
  });

  test('never imports Tailwind’s default theme: only the binding defines the vocabulary', () => {
    expect(files['theme.css']).toContain('@theme inline {');
    expect(files['theme.css']).not.toContain('@theme default');
    expect(files['theme.css']).not.toContain('tailwindcss');
  });

  /**
   * Found in a browser, by looking, and by no test that ran before it: Tailwind writes every
   * theme key to `:root` even under `inline`, so `--radius-md: var(--radius-md)` was written
   * after the token's own `--radius-md: 6px`, won, and — a custom property that refers to
   * itself being invalid — every radius, every icon and the whole font stack fell back to the
   * browser's. Class-compiling tests cannot see a cascade. A name shared by a theme key and a
   * token is therefore a utility that reads the token, never a key.
   */
  test('has no theme key that refers to itself', () => {
    const itself = [...files['theme.css'].matchAll(/^\s*(--[\w-]+):\s*var\(\1\)/gm)].map(
      (match) => match[1],
    );
    expect(itself).toEqual([]);
  });

  test('writes what shares a name with its token as the utility that reads it', () => {
    const css = files['theme.css'];
    for (const utility of [
      ['rounded-md', 'border-radius: var(--radius-md)'],
      ['size-icon-sm', 'width: var(--size-icon-sm)'],
      ['shadow-float', '--tw-shadow: var(--shadow-float)'],
      ['font-mono', 'font-family: var(--font-mono)'],
    ] as const) {
      expect(css).toContain(`@utility ${utility[0]} {\n  ${utility[1]};`);
    }
    expect(css).not.toMatch(/^\s*--(?:radius|shadow|font)-(?:md|float|mono|sans|sm):/m);
  });

  test('writes the viewport width as a literal, because a media query cannot read a variable', () => {
    expect(files['theme.css']).toContain('--breakpoint-narrow: 900px;');
  });

  test('is refused when a size has no Tailwind binding', () => {
    const file = copy();
    const size = file['size'];
    if (
      typeof size !== 'object' ||
      size === null ||
      !('tokens' in size) ||
      !Array.isArray(size.tokens)
    ) {
      throw new Error('no sizes');
    }
    size.tokens.push({ name: 'size-sheet', value: '320px', usage: 'x' });
    const parsed = parseTokens(file);
    if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
    expect(() => emit(parsed.model)).toThrow('no Tailwind binding');
  });
});
