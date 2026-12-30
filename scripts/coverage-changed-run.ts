/** Which files `coverage:changed` judges, on which tests, and what it says of each. `coverage-changed.ts` runs them. */
import { type Measured, shortfallOf } from './coverage-floor';
import { type Floor, ownerOf } from './test-area';

/** Of the changed files, those the floor is held to: TypeScript of an area or a lint rule (`.mjs`), and neither a test nor what tests share. */
export const sourcesOf = (changed: readonly string[]): string[] =>
  changed.filter(
    (path) =>
      /\.(tsx?|mjs)$/.test(path) &&
      !/\.(test|d)\.tsx?$/.test(path) &&
      !/^apps\/[^/]+\/src\/testing\//.test(path) &&
      ownerOf(path) !== undefined,
  );

/** The test files whose path holds one of the names, as `bun test` takes a name. */
export const named = (names: readonly string[], onDisk: readonly string[]): string[] =>
  onDisk.filter((file) => names.some((name) => file.includes(name.replace(/^\.\//, ''))));

export const needsDatabase = (file: string): boolean => file.endsWith('.integration.test.ts');

export interface Verdict {
  readonly path: string;
  readonly said: 'over' | 'under' | 'not loaded';
  readonly detail: string;
}

/** What a run of one area says of its changed files. */
export const verdicts = (
  sources: readonly string[],
  measured: ReadonlyMap<string, Measured>,
  floor: Floor,
): Verdict[] =>
  sources.map((path) => {
    const file = measured.get(path);
    if (file === undefined)
      return { path, said: 'not loaded', detail: 'no test that ran loads it' };
    const short = shortfallOf(path, file, floor).map(({ detail }) => detail);
    return { path, said: short.length === 0 ? 'over' : 'under', detail: short.join('; ') };
  });
