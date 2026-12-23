/**
 * The changelog is in the standard shape (D-185, D-424).
 *
 * "Write entries by category, one line each" was a sentence in a header; this is what holds it: every entry
 * waiting in `docs/changelog/unreleased/` and every release's notes are read by the same judge `bun run release`
 * uses, so a changelog that drifts back into prose fails the build on the change that did it.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CATEGORIES,
  citedDecisions,
  FEATURED_MAX,
  type Fragment,
  fragmentProblems,
  gather,
  main,
  NOTES_HEADING,
  problemsIn,
  TRANSLATION_LINE,
  UNRELEASED,
  unrecorded,
  waitingProblems,
} from './changelog';

const CHANGELOG = join(import.meta.dir, '../docs/changelog');

// The scripts depend on no package, so that a release can be cut from a bare checkout; the client reads the
// notes with the lists in `@purlay/types`, and this is what keeps the two one.
describe('the shape the client reads', () => {
  const client = readFileSync(join(import.meta.dir, '../packages/types/src/releases.ts'), 'utf8');

  test('is the shape the judge holds: the same categories in the same order, the same heading', () => {
    const listed = /RELEASE_CATEGORIES = \[([^\]]*)\] as const/.exec(client)?.[1] ?? '';
    expect([...listed.matchAll(/'([A-Za-z]+)'/g)].map((match) => match[1])).toEqual([
      ...CATEGORIES,
    ]);
    const heading = /RELEASE_NOTES_HEADING = (\/.*\/);/.exec(client)?.[1];
    expect(heading).toBeDefined();
    // The same pattern, however the dash is written in each source: judged by what each accepts.
    const mine = new RegExp(heading?.slice(1, -1) ?? '');
    // The Turkish text's line (D-459) is read by one pattern in both.
    const translation = /TRANSLATION_LINE = (\/.*\/);/.exec(client)?.[1];
    expect(translation).toBeDefined();
    const theirs = new RegExp(translation?.slice(1, -1) ?? '');
    for (const line of [
      '  <!-- tr: **Alan** — Cümle -->',
      '<!-- tr: **Alan** — Cümle -->',
      '  <!-- tr: -->',
      '  <!-- tr: x --> trailing',
      '  <!-- tr: x --> y -->',
      '   <!-- tr: x -->',
      '\t<!-- tr: x -->',
      '  <!-- tr: x -->  ',
    ]) {
      expect(theirs.test(line)).toBe(TRANSLATION_LINE.test(line));
    }
    for (const line of [
      '# Purlay v0.1.0 — 2026-10-26',
      '# Purlay v0.1.0 - 2026-10-26',
      '# Purlay v0.1 — 2026-10-26',
      '# Purlay v0.1.0 — 2026-10-26 ',
    ]) {
      expect(mine.test(line)).toBe(NOTES_HEADING.test(line));
    }
  });
});

describe('what the judge refuses', () => {
  const good =
    '### Added\n\n- **Messages** — a thing (D-1)\n\n### Fixed\n\n- **Search** — another\n';

  test('accepts the standard, and a bullet that continues on the next line', () => {
    expect(problemsIn(good)).toEqual([]);
    expect(problemsIn('### Added\n\n- **A** — long\n  and continued\n')).toEqual([]);
  });

  test('knows its categories', () => {
    expect(CATEGORIES).toEqual([
      'Featured',
      'Added',
      'Changed',
      'Deprecated',
      'Removed',
      'Fixed',
      'Security',
    ]);
  });

  test('accepts Featured first, and refuses a fourth big thing, or Featured after the rest (D-261)', () => {
    const featured = (count: number): string =>
      `### Featured\n\n${Array.from({ length: count }, (_, at) => `- **Big ${String(at)}** — a thing`).join('\n')}\n\n### Added\n\n- **A** — b\n`;
    expect(problemsIn(featured(1))).toEqual([]);
    expect(problemsIn(featured(FEATURED_MAX))).toEqual([]);
    expect(problemsIn(featured(FEATURED_MAX + 1))).toEqual([
      expect.stringContaining(`holds ${String(FEATURED_MAX + 1)} bullets`),
    ]);
    expect(problemsIn('### Added\n\n- x\n\n### Featured\n\n- y\n')).toEqual([
      expect.stringContaining('belongs before "### Added"'),
    ]);
    expect(problemsIn('### Featured\n')).toEqual([expect.stringContaining('has no bullet')]);
  });

  test('accepts the Turkish text under a Featured bullet, once, and refuses it anywhere else (D-459)', () => {
    const tr = '  <!-- tr: **Alan** — Cümle -->';
    expect(problemsIn(`### Featured\n\n- **A** — b\n${tr}\n`)).toEqual([]);
    expect(problemsIn(`### Added\n\n- **A** — b\n${tr}\n`)).toEqual([
      expect.stringContaining('"### Featured" only'),
    ]);
    expect(problemsIn(`### Featured\n\n- **A** — b\n${tr}\n${tr}\n`)).toEqual([
      expect.stringContaining('one Turkish text, not two'),
    ]);
    expect(problemsIn(`### Featured\n\n- **A** — b\n  <!-- tr: no area -->\n`)).toEqual([
      expect.stringContaining('does not start "**Alan** — "'),
    ]);
    // Drawn by GitHub if it is not a closed one-line comment, or not indented as a continuation: refused, never lost.
    expect(problemsIn('### Featured\n\n- **A** — b\n  <!-- tr: **A** — x --> y -->\n')).toEqual([
      expect.stringContaining('no "-->" inside'),
    ]);
    expect(problemsIn('### Featured\n\n- **A** — b\n   <!-- tr: **A** — x -->\n')).toEqual([
      expect.stringContaining('no "-->" inside'),
    ]);
    expect(problemsIn('### Featured\n\n- **A** — b\n  <!-- tr: **A** — x (D-1) -->\n')).toEqual([
      expect.stringContaining('stays on its English line'),
    ]);
    expect(problemsIn(`### Featured\n\n${tr}\n- **A** — b\n`)).toEqual([
      expect.stringContaining('no bullet above it'),
    ]);
  });

  test('refuses a heading that is not a category', () => {
    expect(problemsIn('### Change — 2026-10-24: a theme\n\n- x\n')).toEqual([
      expect.stringContaining('is not a category'),
    ]);
  });

  test('refuses categories out of order, and twice', () => {
    expect(problemsIn('### Fixed\n\n- x\n\n### Added\n\n- y\n')).toEqual([
      expect.stringContaining('belongs before "### Fixed"'),
    ]);
    expect(problemsIn('### Added\n\n- x\n\n### Added\n\n- y\n')).toEqual([
      expect.stringContaining('appears twice'),
    ]);
  });

  test('refuses a category with nothing in it', () => {
    expect(problemsIn('### Added\n\n### Fixed\n\n- x\n')).toEqual([
      expect.stringContaining('"### Added" has no bullet'),
    ]);
    expect(problemsIn('### Added\n')).toEqual([expect.stringContaining('has no bullet')]);
  });

  test('refuses prose where bullets belong, above the first category and below one', () => {
    expect(problemsIn('Some words first.\n\n### Added\n\n- x\n')).toEqual([
      expect.stringContaining('text above the first category'),
    ]);
    expect(problemsIn('### Added\n\n- x\n\nA paragraph instead of a bullet.\n')).toEqual([
      expect.stringContaining('not a bullet'),
    ]);
  });

  test('refuses headings of another level', () => {
    expect(problemsIn('## Release\n\n### Added\n\n- x\n')).toEqual([
      expect.stringContaining('only "###" categories'),
    ]);
    expect(problemsIn('### Added\n\n#### Messages\n\n- x\n')).toEqual([
      expect.stringContaining('only "###" categories'),
    ]);
  });

  test('says which line', () => {
    expect(problemsIn('### Added\n\n- x\n\n### Oops\n\n- y\n')[0]).toMatch(/^line 5:/);
  });
});

// Built from pieces, so this file is not itself a source citing a decision that does not exist.
const MISSING = ['D', '99999'].join('-');
const fragment = (text: string, name = 'feat-search-by-author.md'): Fragment => ({ name, text });
const ENTRY = '### Added\n\n- **Search** — find a message by its author (D-12)\n';

describe('an entry waiting for a release (D-424)', () => {
  test('is a file named for its branch, holding one category and one bullet', () => {
    expect(fragmentProblems(fragment(ENTRY))).toEqual([]);
    expect(fragmentProblems(fragment(ENTRY, 'fix-v0.13.1-notes.md'))).toEqual([]);
    expect(
      fragmentProblems(
        fragment('### Fixed\n\n- **Search** — a long sentence\n  that goes on (D-12, D-14)\n'),
      ),
    ).toEqual([]);
  });

  test.each([
    'Feat-search.md',
    'feat/search.md',
    'feat_search.md',
    'feat-search.txt',
    '-feat.md',
    'feat--search.md',
    'README.md',
  ])('refuses the name %p, which is not a branch made a file name', (name) => {
    expect(fragmentProblems(fragment(ENTRY, name))).toEqual([
      expect.stringContaining('is not a branch name'),
    ]);
  });

  test('a Featured entry brings its Turkish text, which is no part of its sentence or its citation (D-459)', () => {
    const featured = '### Featured\n\n- **Search** — find by author (D-12)\n';
    expect(fragmentProblems(fragment(featured))).toEqual([
      expect.stringContaining('carries its Turkish text'),
    ]);
    expect(
      fragmentProblems(fragment(`${featured}  <!-- tr: **Arama** — yazara göre bul -->\n`)),
    ).toEqual([]);
    expect(
      citedDecisions(`${featured}  <!-- tr: **Arama** — yazara göre bul (D-99) -->\n`),
    ).toEqual([12]);
  });

  test('refuses two categories, or two bullets: each entry is a file of its own', () => {
    expect(
      fragmentProblems(fragment(`${ENTRY}\n### Fixed\n\n- **Feed** — the place is kept (D-3)\n`)),
    ).toEqual([expect.stringContaining('one category')]);
    expect(fragmentProblems(fragment(`${ENTRY}- **Feed** — the place is kept (D-3)\n`))).toEqual([
      expect.stringContaining('one bullet'),
    ]);
  });

  test('refuses what the notes refuse, and an empty file', () => {
    expect(fragmentProblems(fragment('### Change\n\n- **A** — b (D-1)\n')).join('\n')).toContain(
      'is not a category',
    );
    expect(fragmentProblems(fragment(`Some prose.\n\n${ENTRY}`)).join('\n')).toContain(
      'text above the first category',
    );
    expect(fragmentProblems(fragment(''))).toEqual([expect.stringContaining('one category')]);
  });

  test('refuses a bullet that does not start with its area in bold and a dash', () => {
    for (const bullet of [
      '- Search — find (D-1)',
      '- **Search** find (D-1)',
      '- **Search** - find (D-1)',
      '- **** — find (D-1)',
      '- **Search** —  (D-1)',
    ]) {
      expect(fragmentProblems(fragment(`### Added\n\n${bullet}\n`))).toEqual([
        expect.stringContaining('**Area** —'),
      ]);
    }
  });

  test('refuses a bullet that does not end by naming its decision', () => {
    for (const bullet of [
      '- **Search** — find a message',
      '- **Search** — find a message (D-12) and more',
      '- **Search** — find a message (#1829)',
      '- **Search** — find a message (D-)',
    ]) {
      expect(fragmentProblems(fragment(`### Added\n\n${bullet}\n`))).toEqual([
        expect.stringContaining('(D-n)'),
      ]);
    }
  });

  test('says what a fix with no decision of its own does: cite the one that governs its area, or take one', () => {
    const [problem = ''] = fragmentProblems(fragment('### Fixed\n\n- **Search** — finds again\n'));
    expect(problem).toContain('the decision that governs its area');
    expect(problem).toContain('bun run decision:new');
  });

  test('says how a branch with an underscore is named: Dependabot writes them', () => {
    const [problem = ''] = fragmentProblems(fragment(ENTRY, 'dependabot-npm_and_yarn-x.md'));
    expect(problem).toContain('"_"');
    expect(problem).toContain('dependabot-npm-and-yarn-x-1.2.md');
  });

  test('refuses Windows line endings, which would hide a bullet from the notes', () => {
    expect(fragmentProblems(fragment(ENTRY.replaceAll('\n', '\r\n')))).toEqual([
      expect.stringContaining('line endings'),
    ]);
  });

  test('names the decisions a bullet cites', () => {
    expect(citedDecisions(ENTRY)).toEqual([12]);
    expect(citedDecisions('### Added\n\n- **A** — b\n  c (D-376, D-379, D-380)\n')).toEqual([
      376, 379, 380,
    ]);
  });
});

describe('gathering the entries into notes', () => {
  const added = fragment('### Added\n\n- **Search** — by author (D-1)\n', 'feat-b.md');
  const fixed = fragment('### Fixed\n\n- **Feed** — the place is kept (D-2)\n', 'fix-a.md');
  const featured = fragment('### Featured\n\n- **Editor** — it reads a paste (D-3)\n', 'feat-z.md');
  const another = fragment('### Added\n\n- **Board** — many cards\n  at once (D-4)\n', 'feat-a.md');

  test('lists the categories in their order, and within one the files by name', () => {
    expect(gather([fixed, another, featured, added])).toBe(
      [
        '### Featured',
        '',
        '- **Editor** — it reads a paste (D-3)',
        '',
        '### Added',
        '',
        '- **Board** — many cards',
        '  at once (D-4)',
        '- **Search** — by author (D-1)',
        '',
        '### Fixed',
        '',
        '- **Feed** — the place is kept (D-2)',
      ].join('\n'),
    );
  });

  test("a pull request's second entry, <branch>-2.md, comes after its first", () => {
    const first = fragment('### Added\n\n- **Board** — first (D-1)\n', 'feat-board.md');
    const second = fragment('### Added\n\n- **Board** — second (D-1)\n', 'feat-board-2.md');
    expect(gather([second, first])).toBe(
      '### Added\n\n- **Board** — first (D-1)\n- **Board** — second (D-1)',
    );
  });

  test('names each decision an entry cites that the record does not hold', () => {
    expect(unrecorded([fragment(ENTRY), fragment(ENTRY, 'feat-x.md')], new Set([12]))).toEqual([]);
    expect(
      unrecorded([fragment(`### Added\n\n- **A** — b (D-12, ${MISSING})\n`)], new Set([12])),
    ).toEqual([
      `feat-search-by-author.md names ${MISSING}, which the decision record does not hold`,
    ]);
  });

  test('gathers notes the judge accepts, and nothing from nothing', () => {
    expect(problemsIn(gather([fixed, added, featured, another]))).toEqual([]);
    expect(gather([])).toBe('');
  });
});

describe('the entries waiting in a checkout', () => {
  /** What `read` makes of a checkout that holds these entries and one decision, D-12. */
  const inCheckout = <T>(
    entries: Readonly<Record<string, string>>,
    read: (root: string) => T,
  ): T => {
    const root = mkdtempSync(join(tmpdir(), 'purlay-changelog-'));
    try {
      mkdirSync(join(root, 'docs/decisions/product'), { recursive: true });
      writeFileSync(join(root, 'docs/decisions/product/D-12-search.md'), '');
      for (const [name, text] of Object.entries(entries)) {
        mkdirSync(join(root, UNRELEASED), { recursive: true });
        writeFileSync(join(root, UNRELEASED, name), text);
      }
      return read(root);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  const saidOf = (entries: Readonly<Record<string, string>>): readonly string[] =>
    inCheckout(entries, waitingProblems);

  test('none is said of a checkout with none, as after a release, nor of one in the shape', () => {
    expect(saidOf({})).toEqual([]);
    expect(saidOf({ 'feat-x.md': ENTRY })).toEqual([]);
  });

  test('an entry that ends with no decision is named, and so is one whose decision is not in the record', () => {
    const said = saidOf({
      'fix-x.md': '### Fixed\n\n- **Search** — finds more, #7\n',
      'fix-y.md': `### Fixed\n\n- **Search** — finds more (${MISSING})\n`,
    });
    expect(said).toHaveLength(2);
    expect(said[0]).toStartWith('fix-x.md: the bullet does not end with the decision');
    expect(said[1]).toBe(`fix-y.md names ${MISSING}, which the decision record does not hold`);
  });

  test('entries each in the shape are still judged together: Featured holds three at most', () => {
    const featured =
      '### Featured\n\n- **Search** — finds more (D-12)\n  <!-- tr: **Arama** — Daha çok bulur -->\n';
    const names = Array.from({ length: FEATURED_MAX + 1 }, (_, at) => `feat-${String(at)}.md`);
    expect(saidOf(Object.fromEntries(names.map((name) => [name, featured])))).toHaveLength(1);
  });

  test('the command passes entries in the shape, and fails on one that is not, naming its file', () => {
    const out = spyOn(console, 'log').mockImplementation(() => undefined);
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(inCheckout({ 'feat-x.md': ENTRY }, main)).toBe(0);
      expect(error).not.toHaveBeenCalled();
      const wrong = { 'fix-x.md': '### Fixed\n\n- **Search** — finds more, #7\n' };
      expect(inCheckout(wrong, main)).toBe(1);
      expect(String(error.mock.calls[0]?.[0])).toContain('  - fix-x.md: the bullet does not end');
    } finally {
      out.mockRestore();
      error.mockRestore();
    }
  });

  test('`check:docs`, which is run before a push, reads them', () => {
    const { scripts } = JSON.parse(
      readFileSync(join(import.meta.dir, '../package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(scripts['check:docs']?.split(' && ')).toContain('bun run scripts/changelog.ts');
  });
});

describe('the files', () => {
  test('every entry waiting is in the standard shape, and names decisions the record holds', () => {
    expect(waitingProblems(join(import.meta.dir, '..'))).toEqual([]);
  });

  test('changes.md holds the rules and no entry: entries are files, so two of them never edit one line', () => {
    const changes = readFileSync(join(CHANGELOG, 'changes.md'), 'utf8');
    expect(changes).not.toMatch(/^## Unreleased/m);
    expect(changes).not.toMatch(new RegExp(`^### (${CATEGORIES.join('|')})\\s*$`, 'm'));
    expect(changes).not.toMatch(/^- \*\*[^*]+\*\* — /m);
  });

  const releases = readdirSync(CHANGELOG).filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name));

  test.each(releases)('%s is a release in the standard shape, under its own heading', (name) => {
    const [first = '', blank = '', ...body] = readFileSync(join(CHANGELOG, name), 'utf8').split(
      '\n',
    );
    const heading = NOTES_HEADING.exec(first);
    expect(heading, `${name}'s first line is "${first}"`).not.toBeNull();
    expect(`v${heading?.[1] ?? ''}.md`).toBe(name);
    expect(blank).toBe('');
    expect(problemsIn(body.join('\n'))).toEqual([]);
  });

  test('a version in package.json that is not 0.0.0 has its notes', () => {
    const version = /^ {2}"version":\s*"([^"]+)"/m.exec(
      readFileSync(join(import.meta.dir, '../package.json'), 'utf8'),
    )?.[1];
    expect(version).toBeDefined();
    if (version !== '0.0.0') expect(existsSync(join(CHANGELOG, `v${version ?? ''}.md`))).toBe(true);
  });

  test('the history before the first release is kept, not judged', () => {
    expect(existsSync(join(CHANGELOG, 'pre-0.1.0.md'))).toBe(true);
  });
});
