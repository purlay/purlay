/**
 * The pictures are exactly what the owner's mark makes (D-485): what is committed in `public/` is what
 * `app-icon-art.ts` draws, so a hand edit of a picture, or a new mark that was not drawn again with
 * `bun run icons`, fails here. The brand files ship on every page load, so they may carry nothing that acts,
 * and a file that does is refused.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { favicon, installedIcon, readMark, waitingFavicon } from './app-icon-art';

const publicFile = (name: string): string =>
  readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const brand = publicFile('purlay-mark.svg');
const dark = publicFile('purlay-mark-dark.svg');

describe('the brand files', () => {
  test.each([
    ['light', brand],
    ['dark', dark],
  ])('the %s one carries only gradients and paths, so nothing in it can act', (_, svg) => {
    expect(() => readMark(svg)).not.toThrow();
    expect(svg).not.toMatch(/<script|<style|<image|<foreignObject|\son\w+=|href=/i);
  });

  test('are one drawing in two sets of colours', () => {
    const drawing = (svg: string): string => svg.replace(/#[0-9a-f]{6}/gi, '#');
    expect(drawing(dark)).toBe(drawing(brand));
    expect(dark).not.toBe(brand);
  });

  test('are refused when they carry something active, rather than cleaned', () => {
    expect(() => readMark(brand.replace('<g>', '<g onload="x()">'))).toThrow();
    expect(() => readMark(brand.replace('<g>', '<script>x()</script><g>'))).toThrow();
    expect(() => readMark(brand.replace('url(#stem)', 'url(https://example.com/x)'))).toThrow();
  });

  test('are refused when they are not the shape the pictures are drawn from', () => {
    expect(() => readMark('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toThrow();
  });
});

describe('the pictures committed in public/', () => {
  test('favicon.svg is the small mark, exactly as it is drawn', () => {
    expect(publicFile('favicon.svg')).toBe(favicon());
  });

  test('favicon-waiting.svg is the favicon with the dot, exactly as it is drawn', () => {
    expect(publicFile('favicon-waiting.svg')).toBe(waitingFavicon());
  });

  test('a full-bleed picture is the rounded one without its rounding and nothing else', () => {
    const mark = readMark(brand);
    const rounded = installedIcon(mark, { rounded: true, scale: 1 });
    expect(rounded).toContain(' rx="230"');
    expect(installedIcon(mark, { rounded: false, scale: 1 })).toBe(
      rounded.replace(' rx="230"', ''),
    );
  });
});
