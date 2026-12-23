/**
 * A button drawn under its target is pressed over it (UX §13, WCAG 2.5.8): a Projects icon button drawn 28 or 24 (`size="sm"`,
 * `"xs"`) and a small button drawn 28 (`height="small"`) ask for their press area to be grown (`press`), so each is pressed over
 * a control's 32 at a desk and a finger's 44 on a phone. The ones drawn as they are, without one, are named here file by file
 * with why; a new small button anywhere else, or one more in a named file, fails until it asks or is named.
 *
 * Read from the source rather than measured in a browser: every place such a button is written is seen, a screen no browser
 * test opens included. What the press areas measure on the screens is in the PR's notes (issue #1939).
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;

/** The files allowed small buttons drawn as they are, how many, and why. */
const DRAWN_AS_IS: Readonly<Record<string, { readonly count: number; readonly why: string }>> = {
  'features/projects/views/list-title-cell.tsx': {
    count: 4,
    why: 'the List’s rows: their targets are the List’s own PRs (5c, 6, 10); its quick add grows its own',
  },
  'features/projects/views/list-spanning-rows.tsx': { count: 1, why: 'the List: its own PRs' },
  'features/projects/views/row-parts.tsx': { count: 3, why: 'the List’s row parts: its own PRs' },
  'features/projects/views/stage-cell.tsx': {
    count: 2,
    why: 'the List’s stage cells: its own PRs',
  },
  'features/projects/project-screen.tsx': {
    count: 1,
    why: 'the List’s add row’s kind picker: its own PRs',
  },
  'features/projects/views/view-bar.tsx': { count: 4, why: 'the views bar: PR 10' },
  'features/projects/parts/selection-bar.tsx': {
    count: 1,
    why: 'the chosen bar is a sheet with its own touch height (`phone="touch"`)',
  },
  'features/projects/item-comments.tsx': {
    count: 2,
    why: 'a comment’s Edit and Delete: two 24s set edge to edge, hover-shown; no room to grow without a new layout',
  },
  'features/projects/views/calendar-grid.tsx': {
    count: 1,
    why: 'a day’s add, 24 over its chips: no room to grow without moving them (the Calendar’s finish, PR D)',
  },
};

/** Drawn small, or sized by an expression that may be: one this test cannot read is counted as small. */
const SMALL = /\b(?:size="(?:sm|xs)"|height="small"|(?:size|height)=\{)/;

/**
 * Each `<WorkButton …>`, `<WorkIconButton …>` and `<ActionButton …>` opening tag, up to its own `>`: a `>` in a brace, a string or a
 * comment is not its end, and a comment's apostrophe opens no string.
 */
const openingTags = (text: string): readonly string[] => {
  const tags: string[] = [];
  const start = /<(?:WorkButton|WorkIconButton|ActionButton)\b/g;
  for (let found = start.exec(text); found !== null; found = start.exec(text)) {
    let depth = 0;
    let quote: string | null = null;
    let at = found.index + found[0].length;
    for (; at < text.length; at += 1) {
      const char = text[at];
      if (quote !== null) {
        if (char === quote) quote = null;
        continue;
      }
      if (text.startsWith('//', at)) {
        const end = text.indexOf('\n', at);
        at = end === -1 ? text.length : end;
      } else if (text.startsWith('/*', at)) {
        const end = text.indexOf('*/', at + 2);
        at = end === -1 ? text.length : end + 1;
      } else if (char === '"' || char === "'" || char === '`') quote = char;
      else if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      else if (char === '>' && depth === 0) break;
    }
    tags.push(text.slice(found.index, at + 1));
  }
  return tags;
};

/** The small buttons in a file that ask for no press area. */
const drawnAsIs = (text: string): number =>
  openingTags(text).filter((tag) => SMALL.test(tag) && !/\bpress=/.test(tag)).length;

const application = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(
    (entry) => entry.isFile() && entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx'),
  )
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((path) => !relative(root, path).startsWith('testing/'));

describe('press areas', () => {
  test('reads a tag to its own end, past a > in an arrow and in a string', () => {
    const text =
      '<WorkIconButton size="sm" onClick={() => go(a > b)} label="x > y" press="centred" />\n<WorkButton height="small">Go</WorkButton>';
    expect(openingTags(text)).toEqual([
      '<WorkIconButton size="sm" onClick={() => go(a > b)} label="x > y" press="centred" />',
      '<WorkButton height="small">',
    ]);
    expect(drawnAsIs(text)).toBe(1);
  });

  test('reads past a comment’s apostrophe, and counts a size it cannot read as small', () => {
    const text = [
      '<WorkIconButton',
      '  size="sm"',
      "  // The run's last: its press reaches the edge.",
      '  label="More"',
      '/>',
      '<WorkIconButton size={depth === 1 ? "md" : "sm"} label="Add" />',
      '<WorkButton height="small" press="grown">Go</WorkButton>',
    ].join('\n');
    expect(openingTags(text)).toHaveLength(3);
    expect(drawnAsIs(text)).toBe(2);
  });

  test('every small button grows its press area, but where it is named with why', () => {
    const found: Record<string, number> = {};
    for (const path of application) {
      const count = drawnAsIs(readFileSync(path, 'utf8'));
      if (count > 0) found[relative(root, path)] = count;
    }
    const expected = Object.fromEntries(
      Object.entries(DRAWN_AS_IS).map(([file, { count }]) => [file, count]),
    );
    expect(found).toEqual(expected);
  });
});
