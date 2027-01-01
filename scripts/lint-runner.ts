/**
 * Run the same ESLint configuration over the tree in parts, each in a process of its own so that its project-service heap
 * is released with it, and as many at once as the machine has room for.
 */
import { readdirSync, type Dirent } from 'node:fs';
import { availableParallelism, totalmem } from 'node:os';
import { join } from 'node:path';

const SOURCE = /\.[cm]?[jt]sx?$/u;
/** A workspace with more sources than this is linted by its directories, so that no one of them is the whole run. */
const PART_FILES = 500;
/** What one process may come to hold: the largest part measured peaked near 3.5 GiB (D-332). */
const PROCESS_BYTES = 4 * 2 ** 30;
/** Left to the operating system and the runner's agent. */
const RESERVED_BYTES = 2 * 2 ** 30;

interface Part {
  readonly paths: readonly string[];
  readonly files: number;
}

const entriesOf = (path: string): readonly Dirent[] =>
  readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.name !== '.git' && entry.name !== 'node_modules')
    .sort((a, b) => a.name.localeCompare(b.name));

const filesIn = (parts: readonly Part[]): number =>
  parts.reduce((total, part) => total + part.files, 0);

/** The directory whole when it is small enough; otherwise what is in it, each no larger than the limit where it can be. */
const piecesOf = (root: string, directory: string, limit: number): readonly Part[] => {
  const inside = entriesOf(join(root, directory)).flatMap((entry): readonly Part[] => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return piecesOf(root, path, limit);
    return SOURCE.test(entry.name) ? [{ paths: [path], files: 1 }] : [];
  });
  const files = filesIn(inside);
  return files <= limit ? [{ paths: [directory], files }] : inside;
};

/** Neighbouring pieces share a process up to the limit: a process for each would load its types over and over. */
const packed = (pieces: readonly Part[], limit: number): readonly Part[] => {
  const parts: Part[] = [];
  for (const piece of pieces) {
    const last = parts.at(-1);
    if (last !== undefined && last.files + piece.files <= limit)
      parts[parts.length - 1] = {
        paths: [...last.paths, ...piece.paths],
        files: last.files + piece.files,
      };
    else parts.push(piece);
  }
  return parts;
};

/**
 * Root files and directories remain covered; workspace containers use one group or more per entry. The groups with the
 * most sources come first, so that the longest is not the one left to run alone.
 */
export const lintGroups = (
  root: string,
  workspaces: readonly string[],
  partFiles: number = PART_FILES,
): readonly (readonly string[])[] => {
  const containers = new Set(workspaces.map((pattern) => pattern.split('/')[0]));
  const groups: Part[] = [];
  const files: string[] = [];
  for (const entry of entriesOf(root)) {
    if (!entry.isDirectory()) {
      if (SOURCE.test(entry.name)) files.push(entry.name);
    } else if (!containers.has(entry.name)) groups.push({ paths: [entry.name], files: 0 });
    else
      for (const child of entriesOf(join(root, entry.name))) {
        const path = join(entry.name, child.name);
        if (child.isDirectory()) groups.push(...packed(piecesOf(root, path, partFiles), partFiles));
        else groups.push({ paths: [path], files: 1 });
      }
  }
  if (files.length > 0) groups.push({ paths: files, files: files.length });
  return groups.sort((a, b) => b.files - a.files).map((group) => group.paths);
};

/** Fixes are written to the tree the other groups are reading their types from, so a fixing run takes one at a time. */
export const lintWorkers = (flags: readonly string[], cores: number, bytes: number): number =>
  flags.includes('--fix')
    ? 1
    : Math.max(1, Math.min(cores, Math.floor((bytes - RESERVED_BYTES) / PROCESS_BYTES)));

/**
 * A child is the external seam: any failed or killed lint process refuses the command, after every group has been judged.
 * The status is that of the first group, in the order given, that did not succeed.
 */
export const runLint = async (
  groups: readonly (readonly string[])[],
  flags: readonly string[],
  run: (args: readonly string[]) => Promise<number>,
  workers = 1,
): Promise<number> => {
  const waiting = groups.entries();
  const codes = groups.map(() => 0);
  const work = async (): Promise<void> => {
    for (const [index, group] of waiting)
      codes[index] = await run([
        '--no-error-on-unmatched-pattern',
        '--no-warn-ignored',
        ...flags,
        ...group,
      ]);
  };
  await Promise.all(Array.from({ length: workers }, work));
  return codes.find((code) => code !== 0) ?? 0;
};

/** One process, its output held until it ends so that the messages of groups running at once do not mix. */
const eslint = async (root: string, args: readonly string[], name: string): Promise<number> => {
  const started = performance.now();
  const child = Bun.spawn([join(root, 'node_modules/.bin/eslint'), ...args], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.stdout.isTTY ? { ...process.env, FORCE_COLOR: '1' } : process.env,
  });
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const seconds = Math.round((performance.now() - started) / 1000);
  process.stdout.write(`Linted ${name} in ${String(seconds)} s\n${output}`);
  process.stderr.write(errors);
  if (child.signalCode !== null)
    process.stderr.write(`ESLint on ${name} was ended by ${String(child.signalCode)}.\n`);
  return code;
};

/** The CLI policy stays testable without fixing or reading the developer's own source tree. */
export const lintMain = async (
  root: string,
  workspaces: readonly string[],
  flags: readonly string[],
): Promise<number> => {
  if (flags.some((flag) => flag !== '--fix')) {
    console.error('lint supports only --fix; invoke ESLint directly for custom reporting options.');
    return 2;
  }
  const groups = lintGroups(root, workspaces);
  const workers = lintWorkers(flags, availableParallelism(), totalmem());
  console.log(`Linting ${String(groups.length)} groups, at most ${String(workers)} at once.`);
  return await runLint(
    groups,
    flags,
    (args) => {
      // The two leading switches and the flags are the same for every group: the paths are what names one.
      const paths = args.slice(2 + flags.length);
      const more = paths.length > 1 ? ` and ${String(paths.length - 1)} more` : '';
      return eslint(root, args, `${paths[0] ?? ''}${more}`);
    },
    workers,
  );
};
