/**
 * The size ceilings only go down (D-475): the two commands beside the lint rule of `size-ceilings.mjs`.
 *
 * `bun run size:ratchet [<branch>]` compares the list with its base's. Lint holds a file to its ceiling and cannot see that
 * the same change raised it; this can. With no branch the base is the commit this tree was built on, HEAD's first parent,
 * as `release:leftovers` reads it in CI. A branch (`verify` names `origin/main`) means where this one left it, so a ceiling
 * lowered there since is not read as one raised here.
 *
 * A revert is let through: a file and its entry, both exactly as one commit of the base's history had them, are debt `main`
 * already carried and not new growth. Only a list that grew asks for that history, which CI's clone does not have.
 *
 * It also asks for the ceilings of what the change itself made a step smaller, or the file could grow back. In the merge queue
 * that only warns: two changes that are each right can together leave a ceiling high, and neither author can answer for it.
 * The next change to that file is asked.
 *
 * `bun run size:lower` writes the ceilings of the files that shrank past a step, and the lower counts: of the tests that wait on
 * the clock (D-498) and of what the API does out of its place (D-538). It never raises one and never adds a file.
 */
import { Linter } from 'eslint';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import tseslint from 'typescript-eslint';
import { builtOn, fetchAlone, type Git, spawnGit } from './decisions';
import {
  allowanceOf,
  ceilingOf,
  fits,
  type Kind,
  LIST,
  PLACES,
  MEASURE_NAMES,
  measuring,
  type Measure,
  type SizeList,
  type Sizes,
} from './size-ceilings.mjs';

/** A list as an earlier commit had it: a measure introduced since is not in its limits. */
type EarlierList = Omit<SizeList, 'limits'> & { readonly limits: Partial<SizeList['limits']> };

const pathsOf = (list: EarlierList): readonly string[] => [
  ...new Set([...Object.keys(list.ceilings), ...Object.keys(list.exemptFromLines)]),
];

/** Pairs each new path with a different one that left, trying again for the earlier ones when a later one has no other. */
const paired = (
  arrived: readonly string[],
  left: readonly string[],
  mayReplace: (arrival: string, gone: string) => boolean,
): ReadonlySet<string> => {
  const takenBy = new Map<string, string>();
  const place = (arrival: string, tried: Set<string>): boolean =>
    left.some((gone) => {
      if (tried.has(gone) || !mayReplace(arrival, gone)) return false;
      tried.add(gone);
      const holder = takenBy.get(gone);
      if (holder !== undefined && !place(holder, tried)) return false;
      takenBy.set(gone, arrival);
      return true;
    });
  for (const arrival of arrived) place(arrival, new Set());
  return new Set(takenBy.values());
};

/** The list without the measures the base does not have; an entry of nothing else is not in it. */
const inTermsOf = (known: readonly Measure[], list: SizeList): SizeList => ({
  ...list,
  ceilings: Object.fromEntries(
    Object.entries(list.ceilings)
      .map(([path, sizes]) => [
        path,
        Object.fromEntries(known.flatMap((name) => (sizes[name] ? [[name, sizes[name]]] : []))),
      ])
      .filter(([, sizes = {}]) => Object.keys(sizes).length > 0),
  ) as SizeList['ceilings'],
});

/**
 * Every way the list grew against its base, and every entry that names no file; none when it held or shrank. A path that
 * was `restored` is as the base's history had it, and may be larger than the base has it. The change that introduces a
 * measure freezes what there is of it: the base has no limit on it, so it is not compared, and every other measure is.
 */
export const raised = (
  base: EarlierList,
  given: SizeList,
  exists: (path: string) => boolean,
  restored: ReadonlySet<string> = new Set(),
): readonly string[] => {
  const known = MEASURE_NAMES.filter((name) => base.limits[name] !== undefined);
  const head = inTermsOf(known, given);
  const before = new Set(pathsOf(base));
  const now = pathsOf(head);
  const within = (path: string, basePath: string): readonly Measure[] =>
    known.filter((name) => !fits(allowanceOf(head, path)[name], allowanceOf(base, basePath)[name]));
  // A restored file takes the place of the one it had moved to before any other new entry may.
  const arrived = now
    .filter((path) => !before.has(path))
    .toSorted((a, b) => Number(restored.has(b)) - Number(restored.has(a)));
  const left = [...before].filter((path) => !now.includes(path) && !exists(path));
  const moved = paired(arrived, left, (path, gone) => within(path, gone).length === 0);
  return [
    // Not `>`: a limit taken away is no number, and the next change could bring the measure back with new entries.
    ...known
      .filter((name) => !(head.limits[name] <= (base.limits[name] ?? 0)))
      .map(
        (name) =>
          `the limit on ${name} went from ${String(base.limits[name])} to ${String(head.limits[name])}`,
      ),
    ...now
      .filter((path) => before.has(path) && !restored.has(path))
      .flatMap((path) => within(path, path).map((name) => `${path}: its ${name} may not grow`)),
    ...arrived
      .filter((path) => !moved.has(path) && !restored.has(path))
      .map(
        (path) => `${path}: a new entry; only a file that moved, no larger than it was, brings one`,
      ),
    ...pathsOf(given)
      .filter((path) => !exists(path))
      .map((path) => `${path}: no such file; rename its entry if it moved, delete it if not`),
  ];
};

/** The list with each ceiling at the step its file is under now, where that is lower; a file within every limit leaves. */
export const lowered = (list: SizeList, sizesOf: (path: string) => Sizes): SizeList => {
  const ceilings: Record<string, Sizes> = {};
  for (const [path, ceiling] of Object.entries(list.ceilings)) {
    const sizes = sizesOf(path);
    const kept = MEASURE_NAMES.flatMap((name) => {
      const now = sizes[name]?.map((size) => ceilingOf(name, size));
      const least = fits(now, ceiling[name]) ? now : ceiling[name];
      return least === undefined ? [] : [[name, least] as const];
    });
    if (kept.length > 0) ceilings[path] = Object.fromEntries(kept);
  }
  const exempt = Object.entries(list.exemptFromLines).filter(
    ([path]) => sizesOf(path).lines !== undefined,
  );
  return { ...list, exemptFromLines: Object.fromEntries(exempt), ceilings };
};

/** What a source text has over the limits, counted as lint counts it, without the types. */
export const sizesIn = (source: string, path: string, limits: SizeList['limits']): Sizes => {
  let sizes: Sizes | undefined;
  // A rule of its own for each kind: a file may be of several, and ESLint keeps the last block's setting of a rule.
  const measure = (of: Kind): Linter.Config => ({
    ...PLACES[of],
    languageOptions: { parser: tseslint.parser },
    plugins: {
      [of]: {
        rules: {
          [of]: measuring(of, limits, (_context, found) => {
            sizes = {
              ...sizes,
              ...Object.fromEntries(
                Object.entries(found).flatMap(([name, { sizes: over }]) =>
                  over.length > 0 ? [[name, over]] : [],
                ),
              ),
            };
          }),
        },
      },
    },
    rules: { [`${of}/${of}`]: 'error' },
  });
  const messages = new Linter().verify(source, (Object.keys(PLACES) as Kind[]).map(measure), {
    filename: path,
  });
  // A disable names rules this linter does not have, so only a file that was not measured is a failure.
  if (sizes === undefined)
    throw new Error(
      `${path} could not be measured: ${messages[0]?.message ?? 'not a source file'}`,
    );
  return sizes;
};

/** The commit to judge against, there to be read; undefined when it is not. */
const baseCommit = (wanted: string, git: Git): string | undefined => {
  if (wanted !== '') return git(['merge-base', 'HEAD', wanted])?.trim();
  const parent = builtOn(git);
  return parent !== '' && fetchAlone(parent, git) ? parent : undefined;
};

/** A commit's list as text; `null` when it has none, and undefined when it cannot be read. */
const listOf = (commit: string, git: Git): string | null | undefined => {
  const listed = git(['ls-tree', '--name-only', commit, LIST]);
  if (listed === undefined) return undefined;
  return listed.trim() === '' ? null : git(['show', `${commit}:${LIST}`]);
};

/** A file's whole entry as text, to compare; undefined when the list has none. */
const entryOf = (list: EarlierList, path: string): string | undefined =>
  pathsOf(list).includes(path)
    ? JSON.stringify([list.ceilings[path], list.exemptFromLines[path]])
    : undefined;

/**
 * Which files the change put back: the content and the entry are both what one commit of the base's history had. CI's clone
 * is one commit deep, so the history is fetched then, without any file's content; git fetches the few old lists it reads.
 */
const putBack = (
  head: SizeList,
  paths: readonly string[],
  commit: string,
  git: Git,
): ReadonlySet<string> | undefined => {
  const shallow = git(['rev-parse', '--is-shallow-repository'])?.trim();
  if (shallow === undefined) return undefined;
  if (
    shallow === 'true' &&
    git(['fetch', '--unshallow', '--filter=blob:none', '--no-tags', 'origin', commit]) === undefined
  )
    return undefined;
  const lists = new Map<string, SizeList | undefined>();
  const listAt = (blob: string): SizeList | undefined => {
    if (!lists.has(blob)) {
      const text = git(['cat-file', 'blob', blob]);
      lists.set(blob, text === undefined ? undefined : (JSON.parse(text) as SizeList));
    }
    return lists.get(blob);
  };
  const wasHad = (path: string): boolean => {
    const content = git(['hash-object', path])?.trim();
    const history = git([
      ...['log', '--first-parent', '--reverse', '--no-renames', '--raw', '--no-abbrev'],
      ...['--format=tformat:commit', commit, '--', path, LIST],
    ]);
    if (content === undefined || history === undefined) return false;
    const at = new Map<string, string>();
    return history.split(/^commit$/m).some((change) => {
      for (const [, blob = '', changed = ''] of change.matchAll(
        /^:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) \w+\t(.+)$/gm,
      ))
        at.set(changed, blob);
      const list = at.get(path) === content ? at.get(LIST) : undefined;
      if (list === undefined || /^0+$/.test(list)) return false;
      const had = listAt(list);
      return had !== undefined && entryOf(had, path) === entryOf(head, path);
    });
  };
  return new Set(paths.filter(wasHad));
};

/** The files of `paths` that `size:lower` would write a lower ceiling for, or take off the list. */
const leftHigh = (
  list: SizeList,
  paths: readonly string[],
  sizesOf: (path: string) => Sizes,
): readonly string[] => {
  const asked = <T>(entries: Readonly<Record<string, T>>): Record<string, T> =>
    Object.fromEntries(Object.entries(entries).filter(([path]) => paths.includes(path)));
  const least = lowered(
    { ...list, ceilings: asked(list.ceilings), exemptFromLines: asked(list.exemptFromLines) },
    sizesOf,
  );
  return pathsOf(list).filter(
    (path) => paths.includes(path) && entryOf(least, path) !== entryOf(list, path),
  );
};

/** `event` is GitHub's name for what CI runs on; there is none on an author's machine. */
export const main = async (
  argv: readonly string[],
  root = '.',
  git: Git = spawnGit,
  event = '',
): Promise<number> => {
  const [command, wanted = ''] = argv;
  const text = readFileSync(join(root, LIST), 'utf8');
  const list = JSON.parse(text) as SizeList;
  const exists = (path: string): boolean => existsSync(join(root, path));
  const sizesOf = (path: string): Sizes =>
    sizesIn(readFileSync(join(root, path), 'utf8'), path, list.limits);
  if (command === 'lower') {
    const gone = pathsOf(list).filter((path) => !exists(path));
    if (gone.length > 0) {
      console.error(
        `${LIST} names files that are not here; rename the entry of one that moved, delete the entry of one that did not:\n${gone.map((path) => `  - ${path}`).join('\n')}`,
      );
      return 1;
    }
    const next = lowered(list, sizesOf);
    const written = await format(JSON.stringify(next, null, 2), {
      ...(await resolveConfig(join(import.meta.dirname, 'size-ceilings.json'))),
      parser: 'json',
    });
    writeFileSync(join(root, LIST), written);
    console.log(written === text ? 'size: nothing to lower' : `size: lowered ${LIST}; commit it`);
    return 0;
  }
  if (command !== 'check') {
    console.error('usage: bun scripts/size-ratchet.ts check [<branch>] | lower');
    return 1;
  }
  const commit = baseCommit(wanted, git);
  const base = commit === undefined ? undefined : listOf(commit, git);
  if (commit === undefined || base === undefined) {
    // Told nothing, the check could not see a ceiling the change raised: a refusal, not a weaker check.
    console.error(`${LIST} of the commit this tree was built on could not be read`);
    return 1;
  }
  if (base === null) {
    console.log('size: the base has no ceilings yet; this change introduces them');
    return 0;
  }
  const before = JSON.parse(base) as EarlierList;
  const grown = raised(before, list, exists);
  const changed = pathsOf(list).filter(
    (path) => exists(path) && entryOf(list, path) !== entryOf(before, path),
  );
  const restored =
    grown.length === 0 || changed.length === 0
      ? new Set<string>()
      : putBack(list, changed, commit, git);
  const problems = restored === undefined ? grown : raised(before, list, exists, restored);
  if (problems.length > 0) {
    console.error(
      [
        `A size ceiling only goes down (D-475), and so do the counts of what waits on the clock (D-498) and of what the API does out of its place (D-538). In ${LIST}:`,
        ...problems.map((line) => `  - ${line}`),
        'Put the ceiling back and make the code smaller: move out at least as much as this change adds past it. A test waits for the event, or moves a fake clock. A door calls one service, a role is asked by what it may do, and a new route has a contract.',
        restored === undefined
          ? 'If this is a revert: the history that would show it could not be fetched. Run the job again.'
          : 'If this is a revert: a file may grow back only when it and its entry are both exactly as one commit of main had them. One changed since is not; keep it within its ceiling.',
      ].join('\n'),
    );
    return 1;
  }
  const touched = git(['diff', '--name-only', '--diff-filter=d', '-z', commit]);
  if (touched === undefined) {
    console.error('the files this change touches could not be read');
    return 1;
  }
  const high = leftHigh(list, touched.split('\0'), sizesOf);
  if (high.length === 0) {
    console.log('size: every ceiling held or went down');
    return 0;
  }
  if (event === 'merge_group') {
    console.log(
      `::warning file=${LIST}::Left a step or more too high, for the next change to each file to lower (D-475, D-498, D-538): ${high.join(', ')}`,
    );
    return 0;
  }
  console.error(
    [
      'This change touches files that are a step or more under their size ceiling (D-475), or do less often than the list allows what is counted there (D-498, D-538):',
      ...high.map((path) => `  - ${path}`),
      `Run \`bun run size:lower\` and commit ${LIST}, so that they cannot grow back.`,
    ].join('\n'),
  );
  return 1;
};

if (import.meta.main)
  process.exitCode = await main(
    process.argv.slice(2),
    '.',
    spawnGit,
    process.env['GITHUB_EVENT_NAME'],
  );
