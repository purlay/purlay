/**
 * The ladders the design reads (D-404): one radius ladder with a role for each floating kind, one size for each type role
 * the chrome shares, and an angle family for a texture's slope. Each is read from the real token file.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseTokens, type Model } from './model';
import { offScale } from './scale';

const parsed = parseTokens(
  JSON.parse(readFileSync(new URL('../tokens.json', import.meta.url), 'utf8')),
);
if (!parsed.ok) throw new Error(parsed.problems.join('\n'));
const model: Model = parsed.model;

const radius = (name: string): string | undefined =>
  model.radius.find((token) => token.name === name)?.value;
const style = (name: string): { size: string; leading: number } | undefined => {
  const found = model.text.find((one) => one.name === name);
  return found === undefined ? undefined : { size: found.size, leading: found.leading };
};

describe('the radius ladder', () => {
  test('a row is 8, a popover 12 inside its 4px of padding, an overlay 16, so each nests on the next', () => {
    expect(radius('radius-row')).toBe('8px');
    expect(radius('radius-popover')).toBe('12px');
    expect(radius('radius-overlay')).toBe('16px');
    expect(radius('radius-card')).toBe('12px');
    expect(radius('radius-control')).toBe('8px');
  });

  test('the 1, 3, 10 and 14px radii are gone: bars and ticks are pills, a row is 8 and an overlay 16', () => {
    for (const gone of ['radius-hair', 'radius-bar', 'radius-lg', 'radius-2xl'])
      expect(radius(gone)).toBeUndefined();
    expect(radius('radius-check')).toBe('4px');
    expect(radius('radius-chip')).toBe('8px');
    expect(radius('radius-segment')).toBe('8px');
  });

  test('only the primary button, which is the button change’s, is off the ladder', () => {
    const off = offScale(model)
      .filter((one) => one.family === 'radius')
      .map((one) => one.name);
    expect(off).toEqual(['radius-primary']);
  });
});

describe('the type the chrome shares', () => {
  test('a heading, the workspace name and an empty state’s title are 16 on 24', () => {
    for (const name of ['heading', 'workspace', 'empty-title'])
      expect(style(name)).toEqual({ size: '16px', leading: 1.5 });
  });

  test('the page title is one size, 24 on 32', () => {
    expect(style('page-title')).toEqual({ size: '24px', leading: 1.3334 });
  });

  test('a count, a badge and the faces’ initials sit on the ladder', () => {
    expect(style('nav-count')?.size).toBe('12px');
    expect(style('badge-count')?.size).toBe('10px');
    expect(style('initials-sm')?.size).toBe('10px');
    expect(style('initials-lg')?.size).toBe('13px');
  });
});

describe('the sizes the Timeline owns', () => {
  test('its tray row has its own token, 40px, and does not borrow the item picker’s', () => {
    expect(model.size.find((token) => token.name === 'size-timeline-tray-row')?.value).toBe('40px');
  });

  test('the List’s stage heading holds the 4px grid with its hairline drawn inside', () => {
    const heights = ['size-stage-head', 'size-stage-head-comfortable', 'size-stage-head-phone'].map(
      (name) => Number.parseInt(model.size.find((token) => token.name === name)?.value ?? '', 10),
    );
    expect(heights.map((height) => height % 4)).toEqual([0, 0, 0]);
  });
});

describe('the sizes the List’s table owns (programme #1858)', () => {
  const size = (name: string): string | undefined =>
    model.size.find((token) => token.name === name)?.value;

  test('a comfortable row is 40, between the compact 32 and the spacious 48', () => {
    expect(size('size-row-compact')).toBe('32px');
    expect(size('size-row-medium')).toBe('40px');
    expect(size('size-row-comfortable')).toBe('48px');
  });

  test('a phone row’s title is 15 on 20, a step over the desk’s 14 on 20, on the scale (D-387)', () => {
    expect(style('row-phone')).toEqual({ size: '15px', leading: 1.3334 });
    expect(style('row')).toEqual({ size: '14px', leading: 1.4286 });
    expect(offScale(model).filter((one) => one.name === 'text-row-phone')).toEqual([]);
  });

  test('a phone card is 72 on its own token; My work’s and the Timeline tray’s phone row stays 64', () => {
    expect(size('size-row-card-phone')).toBe('72px');
    expect(size('size-row-phone')).toBe('64px');
  });

  test('the new columns have their default widths, the head row its height and a resize grip its pointer and touch widths', () => {
    expect(size('size-list-item')).toBe('360px');
    expect(size('size-list-estimate')).toBe('100px');
    expect(size('size-list-labels')).toBe('120px');
    expect(size('size-list-head')).toBe('36px');
    expect(size('size-list-grip')).toBe('8px');
    expect(size('size-list-grip-coarse')).toBe('24px');
  });

  test('none of them is off the 4px scale', () => {
    const names = new Set([
      'size-row-medium',
      'size-row-card-phone',
      'size-list-item',
      'size-list-estimate',
      'size-list-labels',
      'size-list-head',
      'size-list-grip',
      'size-list-grip-coarse',
    ]);
    expect(offScale(model).filter((one) => names.has(one.name))).toEqual([]);
  });
});

describe('the angle family', () => {
  const angle = (name: string): string | undefined =>
    model.angle.find((token) => token.name === name)?.value;

  test('names the Timeline hatch’s approved diagonal, and the dashboard’s and the spinner’s', () => {
    expect(angle('angle-hatch')).toBe('135deg');
    expect(angle('angle-quarter-back')).toBe('-90deg');
    expect(angle('angle-eighth')).toBe('45deg');
    expect(angle('angle-turn')).toBe('1turn');
  });
});
