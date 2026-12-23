/**
 * The shape of a changelog entry (D-185; the format is Keep a Changelog 1.1.0).
 *
 * A release's notes are categories of one-line bullets — Featured, Added, Changed, Deprecated, Removed,
 * Fixed, Security — so that a person can scan what a version did in two minutes, not read a transcript. The
 * shape lives here so that the command that cuts a release (`scripts/release.ts`), the test that holds the
 * files (`scripts/changelog.test.ts`) and `check:docs`, which runs this file, judge the same thing.
 *
 * An entry waits for its release as a file of its own in `UNRELEASED`, one per bullet, named for the branch
 * that wrote it (D-424): two pull requests add two files, so neither edits a line the other edits.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { numbersOf, RECORD } from './decisions';

/** The categories, in the order a release lists them. */
export const CATEGORIES = [
  'Featured',
  'Added',
  'Changed',
  'Deprecated',
  'Removed',
  'Fixed',
  'Security',
] as const;

/**
 * How many bullets Featured may hold. It is the big things of a release, drawn as cards above the rest; a
 * release that features everything features nothing, so the grammar refuses a fourth.
 */
export const FEATURED_MAX = 3;

/**
 * The Turkish text of a Featured bullet (D-459): a line indented two spaces under it that GitHub does not draw,
 * `  <!-- tr: **Alan** — Cümle -->`. `@purlay/types` holds the same pattern (`TRANSLATION_LINE`); a test holds the two.
 */
export const TRANSLATION_LINE = /^ {2}<!-- tr: ((?:(?!-->).)+) -->\s*$/;
/** What a translation says: an area in bold, a dash, a sentence — as a bullet's own words. */
const TRANSLATION_SHAPE = /^\*\*[^*\s][^*]*\*\* — \S/;
/** A citation, which the window drops from the English words (`readableNote`) and has no such step for the Turkish. */
const CITATION_INSIDE = /\(D-\d+/;

/**
 * What is wrong with the body of a release's notes, or of an entry waiting for one, one line per
 * problem; empty when it is the standard. The body is what is under the `##` heading, without it.
 *
 * - every `###` heading is a category, once, and in the order of `CATEGORIES`;
 * - nothing sits above the first category, and no heading of another level appears;
 * - a category holds bullets (`- `), with a continuation indented two spaces under the bullet it
 *   continues, and is not empty;
 * - `Featured`, which comes first and is only there when the release has something big, holds at most
 *   `FEATURED_MAX` bullets;
 * - a bullet of `Featured` may carry its Turkish text on a line under it (`TRANSLATION_LINE`), once, in the shape
 *   of a bullet's own words; no other category does.
 */
export const problemsIn = (body: string): readonly string[] => {
  const problems: string[] = [];
  const seen: string[] = [];
  // undefined: nothing seen yet; UNKNOWN: under a heading that was already reported, so its bullets
  // are not reported a second time.
  const UNKNOWN = '';
  let current: string | undefined;
  let bullets = 0;
  let translated = false;

  const closeCategory = (): void => {
    if (current !== undefined && current !== UNKNOWN && bullets === 0)
      problems.push(`"### ${current}" has no bullet under it`);
    if (current === 'Featured' && bullets > FEATURED_MAX)
      problems.push(
        `"### Featured" holds ${String(bullets)} bullets; at most ${String(FEATURED_MAX)} are big enough to feature`,
      );
  };

  for (const [index, line] of body.split('\n').entries()) {
    const where = `line ${String(index + 1)}`;
    const heading = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (heading !== null) {
      const [, hashes = '', title = ''] = heading;
      if (hashes !== '###') {
        problems.push(
          `${where}: a "${hashes}" heading ("${title}"); only "###" categories belong here`,
        );
        continue;
      }
      closeCategory();
      const category = CATEGORIES.find((name) => name === title);
      if (category === undefined) {
        problems.push(`${where}: "### ${title}" is not a category (${CATEGORIES.join(', ')})`);
        current = UNKNOWN;
        bullets = 0;
        continue;
      }
      if (seen.includes(category)) problems.push(`${where}: "### ${category}" appears twice`);
      const later = seen.filter(
        (name) =>
          CATEGORIES.indexOf(category) < CATEGORIES.indexOf(name as (typeof CATEGORIES)[number]),
      );
      if (later.length > 0)
        problems.push(`${where}: "### ${category}" belongs before "### ${later.join('", "### ')}"`);
      seen.push(category);
      current = category;
      bullets = 0;
      continue;
    }
    if (line.trim() === '') continue;
    if (current === undefined) {
      problems.push(`${where}: text above the first category: "${line.trim().slice(0, 60)}"`);
      continue;
    }
    const translation = TRANSLATION_LINE.exec(line)?.[1];
    // Begun as a Turkish text but not one GitHub keeps hidden: it is drawn into the release page, which D-459 is for avoiding.
    if (translation === undefined && /^\s*<!-- tr:/.test(line)) {
      problems.push(
        `${where}: a Turkish text is one line indented two spaces, \`<!-- tr: … -->\`, with no "-->" inside it`,
      );
      continue;
    }
    if (translation !== undefined) {
      if (current !== 'Featured')
        problems.push(`${where}: a Turkish text belongs under a bullet of "### Featured" only`);
      else if (bullets === 0) problems.push(`${where}: a Turkish text with no bullet above it`);
      else if (translated) problems.push(`${where}: a bullet has one Turkish text, not two`);
      else if (!TRANSLATION_SHAPE.test(translation.trim()))
        problems.push(
          `${where}: the Turkish text does not start "**Alan** — " followed by its sentence`,
        );
      else if (CITATION_INSIDE.test(translation))
        problems.push(
          `${where}: the decision a bullet cites stays on its English line, not in the Turkish text`,
        );
      translated = true;
      continue;
    }
    if (line.startsWith('- ')) {
      bullets += 1;
      translated = false;
    } else if (!line.startsWith('  '))
      problems.push(
        `${where}: not a bullet or the continuation of one: "${line.trim().slice(0, 60)}"`,
      );
  }
  closeCategory();
  return problems;
};

/** Where the entries waiting for the next release are, one file each; `bun run release` gathers and deletes them. */
export const UNRELEASED = 'docs/changelog/unreleased';

/** An entry waiting in `UNRELEASED`: its file's name and what the file holds. */
export interface Fragment {
  readonly name: string;
  readonly text: string;
}

/** A branch's name made a file name: lower case, `/` written as `-` (`chore/x-y` is `chore-x-y.md`). */
const FRAGMENT_NAME = /^[a-z0-9]+(?:[.-][a-z0-9]+)*\.md$/;
/** `- **Area** — sentence`: the area is the label above the sentence, or a Featured card's title. */
const ENTRY = /^- \*\*[^*\s][^*]*\*\* — \S/;
/** The decisions that explain the entry, in parentheses at its end: `(D-12)` or `(D-12, D-14)`. */
const CITATION = /\((D-\d+(?:, D-\d+)*)\)$/;

/** The bullet's lines joined as one sentence. */
const bulletOf = (text: string): string =>
  text
    .split('\n')
    .filter(
      (line) => (line.startsWith('- ') || line.startsWith('  ')) && !TRANSLATION_LINE.test(line),
    )
    .map((line) => line.trim())
    .join(' ');

/** The decision numbers an entry names at its end. */
export const citedDecisions = (text: string): readonly number[] =>
  (CITATION.exec(bulletOf(text))?.[1] ?? '')
    .split(', ')
    .filter((citation) => citation !== '')
    .map((citation) => Number(citation.slice('D-'.length)));

/**
 * What is wrong with an entry waiting for its release, one line per problem; empty when it is the standard: a
 * file named for its branch, holding one category with one bullet (`problemsIn` judges the rest), the bullet
 * starting with its area and ending with the decision that explains it.
 */
export const fragmentProblems = ({ name, text }: Fragment): readonly string[] => {
  if (!FRAGMENT_NAME.test(name))
    return [
      `${name} is not a branch name made a file name: lower case, "-" for "/" and for "_", ending ".md" ("chore/x-y" is "chore-x-y.md", "dependabot/npm_and_yarn/x-1.2" is "dependabot-npm-and-yarn-x-1.2.md")`,
    ];
  if (text.includes('\r'))
    return [
      `${name} has Windows line endings (CR LF); save it with LF, or its bullet is not read as one`,
    ];
  const lines = text.split('\n');
  const headings = lines.filter((line) => line.startsWith('#')).length;
  if (headings !== 1) return [`${name}: one category heading, not ${String(headings)}`];
  const shape = problemsIn(text).map((problem) => `${name}: ${problem}`);
  if (shape.length > 0) return shape;
  const bullets = lines.filter((line) => line.startsWith('- '));
  if (bullets.length !== 1)
    return [`${name}: one bullet, not ${String(bullets.length)}; another entry is another file`];
  const problems: string[] = [];
  // The big things of a release are read in Turkish too (D-459): a Featured entry brings its text.
  if (/^### Featured\s*$/m.test(text) && !lines.some((line) => TRANSLATION_LINE.test(line)))
    problems.push(
      `${name}: a Featured bullet carries its Turkish text on the line under it, \`  <!-- tr: **Alan** — Cümle -->\` (D-459)`,
    );
  if (!ENTRY.test(bullets[0] ?? ''))
    problems.push(`${name}: the bullet does not start "- **Area** — " followed by its sentence`);
  if (!CITATION.test(bulletOf(text)))
    problems.push(
      `${name}: the bullet does not end with the decision that explains it, "(D-n)". A fix with no decision of its own names the decision that governs its area; when there is none, take one with \`bun run decision:new\``,
    );
  return problems;
};

/** Each decision an entry cites that the record does not hold, one line each; `recorded` is the record's numbers. */
export const unrecorded = (
  fragments: readonly Fragment[],
  recorded: ReadonlySet<number>,
): readonly string[] =>
  fragments.flatMap((each) =>
    citedDecisions(each.text)
      .filter((number) => !recorded.has(number))
      .map(
        (number) =>
          `${each.name} names D-${String(number)}, which the decision record does not hold`,
      ),
  );

/**
 * The body of the notes the entries make: each category once, in the order of `CATEGORIES`, its bullets in the
 * order of their files' names, which is the same on every machine. Nothing from no entries.
 */
export const gather = (fragments: readonly Fragment[]): string => {
  // Without ".md", so that a pull request's `<branch>-2.md` follows its `<branch>.md`.
  const key = (each: Fragment): string => each.name.replace(/\.md$/, '');
  const sorted = [...fragments].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return CATEGORIES.flatMap((category) => {
    const bullets = sorted
      .filter((each) => new RegExp(`^### ${category}\\s*$`, 'm').test(each.text))
      .map((each) =>
        each.text
          .split('\n')
          .filter((line) => line.startsWith('- ') || line.startsWith('  '))
          .join('\n'),
      );
    return bullets.length === 0 ? [] : [`### ${category}\n\n${bullets.join('\n')}`];
  }).join('\n\n');
};

/** The release notes' first line: `# Purlay v0.1.0 — 2026-10-26`. */
export const NOTES_HEADING = /^# Purlay v(\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/;

/**
 * What is wrong with the entries waiting in the checkout at `root`: each one's shape, the decisions they name, and, once
 * each is right alone, the notes they make together. None waiting is right: a release has just gathered them.
 */
export const waitingProblems = (root: string): readonly string[] => {
  const directory = join(root, UNRELEASED);
  if (!existsSync(directory)) return [];
  const fragments = readdirSync(directory)
    .sort()
    .map((name) => ({ name, text: readFileSync(join(directory, name), 'utf8') }));
  const recorded = new Set(
    numbersOf(readdirSync(join(root, RECORD), { recursive: true }).map(String)),
  );
  const alone = [...fragments.flatMap(fragmentProblems), ...unrecorded(fragments, recorded)];
  return alone.length > 0 ? alone : problemsIn(gather(fragments));
};

/** `bun run scripts/changelog.ts`, the part of `check:docs` that reads the entries waiting. */
export const main = (root: string): number => {
  const problems = waitingProblems(root);
  if (problems.length === 0) {
    console.log('changelog entries: in the standard shape');
    return 0;
  }
  console.error(
    `${UNRELEASED} (the shape is in docs/changelog/changes.md):\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
  );
  return 1;
};

if (import.meta.main) process.exitCode = main(join(import.meta.dir, '..'));
