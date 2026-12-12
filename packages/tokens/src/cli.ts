/**
 * `bun run tokens:generate` writes the generated files; `--check` writes nothing
 * and fails if they differ from what the source would produce.
 *
 * The same pattern as `.env.example` and the database types (D-45): a generated
 * file is committed so it can be read and reviewed, and a check keeps the
 * committed copy from drifting from the source it came from.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { audit, contrastFindings } from './audit';
import { emitDocs } from './docs';
import { decisionReader, judgeExceptions, parseExceptions } from './exceptions';
import { emit } from './emit';
import { parseTokens } from './model';
import { debtProblems, offScale, readDebt } from './scale';

// `--root <dir>` points at another copy of the package (the tests use one, so a damaged
// file can be run through the real CLI without touching the real one).
const rootFlag = process.argv.indexOf('--root');
const given = rootFlag === -1 ? undefined : process.argv[rootFlag + 1];
const root = given === undefined ? new URL('../', import.meta.url) : pathToFileURL(`${given}/`);
const generated = new URL('src/generated/', root);
/** The token page (D-387): the repository's `docs/design/` for this package, or beside a copy a test runs against. */
const own =
  given === undefined ||
  resolve(given) === fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const docsPage = own ? new URL('../../docs/design/tokens.md', root) : new URL('tokens.md', root);

const fail = (title: string, lines: readonly string[]): never => {
  process.stderr.write(`${title}\n${lines.map((line) => `  - ${line}`).join('\n')}\n`);
  process.exit(1);
};

const parsed = parseTokens(JSON.parse(readFileSync(new URL('tokens.json', root), 'utf8')));
if (!parsed.ok) fail('tokens.json is not a sound token file:', parsed.problems);
const model = parsed.ok ? parsed.model : undefined;
if (model === undefined) process.exit(1);

// The named exceptions (D-399): a pair under its floor passes only when one names it, and each names a pair still under
// it and is named by its record.
const exceptions = parseExceptions(readFileSync(new URL('exceptions.json', root), 'utf8'));
const unreadable = audit(model, exceptions);
if (unreadable.length > 0) fail('tokens.json is well formed but not usable:', unreadable);
const unbacked = judgeExceptions(
  contrastFindings(model),
  exceptions,
  decisionReader(fileURLToPath(new URL('../../../docs/decisions', import.meta.url))),
  ['contrast'],
).problems;
if (unbacked.length > 0) fail('exceptions.json does not match the pairs:', unbacked);

// The ratchet on the scale (D-387): what is off it is exactly what the debt list names, so the list only shrinks.
const owed = debtProblems(
  offScale(model),
  readDebt(readFileSync(new URL('scale-debt.json', root), 'utf8')),
);
if (owed.length > 0) fail('tokens.json is off its scale:', owed);

/** The file's text, or nothing when there is no file: read once, so it cannot change between a look and a read. */
const readIfPresent = (target: URL): string | undefined => {
  try {
    return readFileSync(target, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

const files = emit(model);
const check = process.argv.includes('--check');
const differing: string[] = [];
const targets: readonly (readonly [string, URL, string])[] = [
  ...Object.entries(files).map(
    ([name, content]) => [name, new URL(name, generated), content] as const,
  ),
  ['tokens.md', docsPage, emitDocs(model, exceptions)],
];
for (const [name, target, content] of targets) {
  const current = readIfPresent(target);
  if (current === content) continue;
  differing.push(name);
  if (!check) writeFileSync(target, content);
}

if (check && differing.length > 0) {
  fail(
    'The generated token files do not match tokens.json. Run `bun run tokens:generate`:',
    differing,
  );
}
process.stdout.write(
  check
    ? 'tokens: generated files match tokens.json\n'
    : `tokens: ${differing.length === 0 ? 'nothing to write' : `wrote ${differing.join(', ')}`}\n`,
);
