/**
 * The one reading of the `MODULES` setting (`MODULES.md` §3, D-250).
 *
 * Two commands read this setting — `bun run db:migrate`, which decides which sets of migrations to apply, and
 * the API, which decides which modules to start — and they once had a tokenizer each, so `CHAT` migrated the
 * core alone while the API refused it, and `chat,` migrated chat's set before the API refused. Both call this
 * function now. It is pure and knows no module but the ids it is given.
 *
 * What it judges is the setting's own shape: a closed grammar of ids, no empty item, no repeat, `none` alone,
 * and no id the build lacks. A retired id (`RETIRED_MODULE_IDS`) is read as the module that took it over until the
 * build's version reaches the one that refuses it, so the version is given too. What a module needs from another
 * (`requires`) is judged by `unmetRequirements`, over a table of requirements each caller supplies: the API from its
 * manifests, `db:migrate` from the build's `PRODUCT_MODULE_REQUIRES`, which a test holds to the manifests.
 */

/** A module id: lowercase letters, digits and hyphens, starting with a letter. */
export const MODULE_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** The setting that runs the core alone: written out, because blank is read as unset. */
const NO_MODULES = 'none';

export type ModulesSetting =
  | { readonly kind: 'all' }
  | { readonly kind: 'none' }
  | {
      readonly kind: 'named';
      readonly ids: readonly string[];
      /** One sentence for each retired id read as its successor, for the process to log. */
      readonly warnings: readonly string[];
    };

interface RetiredModuleId {
  /** The module that took the retired one's tables and stored values over. */
  readonly successor: string;
  /** The first version that refuses the retired id where an operator writes it; before it, it is read as `successor`. */
  readonly refusedFrom: string;
  /** The decision that retired it, which every warning and refusal names. */
  readonly decision: string;
}

/**
 * The ids a module once had and no module of the build has now, each read as its successor where an operator writes it
 * (`MODULES`, the edition file, `quota:set`) for one release and then refused. The migrator applies the successor's set
 * wherever the retired one's ran, and the registry reserves every id here for good, so an old row or an old setting never
 * means a new module. Projects ships in 0.10.0 (D-364), so 0.11.0, the minor release after it, refuses `issues`.
 */
export const RETIRED_MODULE_IDS: Readonly<Record<string, RetiredModuleId>> = {
  issues: { successor: 'projects', refusedFrom: '0.11.0', decision: 'D-364' },
};

export type RetiredReading =
  | { readonly kind: 'read'; readonly successor: string; readonly warning: string }
  | { readonly kind: 'refused'; readonly problem: string };

const VERSION = /^(\d+)\.(\d+)\.(\d+)/;

const versionParts = (version: string): readonly number[] => {
  const match = VERSION.exec(version);
  if (match === null) throw new Error(`the build version "${version}" is not a version`);
  return match.slice(1).map(Number);
};

/** By number, part by part: as text "0.9.1" would come after "0.11.0". */
const isBefore = (version: string, other: string): boolean => {
  const [mine, theirs] = [versionParts(version), versionParts(other)];
  const differs = mine.findIndex((part, at) => part !== theirs[at]);
  return differs !== -1 && (mine[differs] ?? 0) < (theirs[differs] ?? 0);
};

/**
 * How a build at `version` reads `id`: `undefined` for an id that was never retired, else its successor and a warning
 * before `refusedFrom`, and a refusal from then. `instead` is what the operator should write, the successor unless the
 * caller's word is longer (a quota's kind).
 */
export const readRetiredId = (
  id: string,
  version: string,
  instead?: string,
): RetiredReading | undefined => {
  const retired = Object.hasOwn(RETIRED_MODULE_IDS, id) ? RETIRED_MODULE_IDS[id] : undefined;
  if (retired === undefined) return undefined;
  const { successor, refusedFrom, decision } = retired;
  const write = `write "${instead ?? successor}"`;
  return isBefore(version, refusedFrom)
    ? {
        kind: 'read',
        successor,
        warning: `"${id}" is a retired module id (${decision}), read as "${successor}" until ${refusedFrom} and refused from then: ${write}`,
      }
    : { kind: 'refused', problem: `"${id}" is a retired module id (${decision}): ${write}` };
};

/** A setting that cannot be run. `problems` is every reason, one sentence each. */
export class ModulesSettingError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(
      `MODULES cannot start this process:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`,
    );
    this.name = 'ModulesSettingError';
    this.problems = problems;
  }
}

/**
 * Unset or blank is every module the build carries (the configuration reads a blank variable as unset
 * everywhere), `none` alone is the core alone, otherwise the trimmed ids listed, a retired id as its successor while
 * `version` (the build's) reads it. Throws `ModulesSettingError` naming every problem at once.
 */
export const parseModulesSetting = (
  setting: string | undefined,
  knownIds: readonly string[],
  version: string,
): ModulesSetting => {
  // A build whose version cannot be read fails on every setting, not first on the one that names a retired id.
  versionParts(version);
  const trimmed = (setting ?? '').trim();
  if (trimmed === '') return { kind: 'all' };
  if (trimmed === NO_MODULES) return { kind: 'none' };

  const problems: string[] = [];
  const warnings: string[] = [];
  const named = new Set<string>();
  const items = trimmed.split(',').map((item) => item.trim());

  const say = (problem: string): void => {
    if (!problems.includes(problem)) problems.push(problem);
  };
  for (const written of items) {
    const retired = readRetiredId(written, version);
    if (retired?.kind === 'refused') {
      say(`MODULES: ${retired.problem}`);
      continue;
    }
    if (retired !== undefined && !warnings.includes(`MODULES: ${retired.warning}`)) {
      warnings.push(`MODULES: ${retired.warning}`);
    }
    const item = retired?.successor ?? written;
    if (item === '') {
      say('MODULES has an empty item: a doubled or trailing comma');
    } else if (item === NO_MODULES) {
      say(`MODULES has "${NO_MODULES}" with other items: ${NO_MODULES} must stand alone`);
    } else if (named.has(item)) {
      say(`MODULES names "${item}" twice`);
    } else if (!MODULE_ID.test(item)) {
      say(
        `MODULES names "${item}", which is not a module id: lowercase letters, digits and hyphens, starting with a letter`,
      );
    } else if (!knownIds.includes(item)) {
      say(
        `MODULES names "${item}", which this build does not have (it has: ${knownIds.length === 0 ? 'none' : knownIds.join(', ')})`,
      );
    }
    named.add(item);
  }
  if (problems.length > 0) throw new ModulesSettingError(problems);
  return { kind: 'named', ids: [...named], warnings };
};

/**
 * One sentence for each module named whose requirement is not named too, in the order of `requires`, the table of
 * every module's requirements by id. The sentence is the same wherever the setting is read.
 */
export const unmetRequirements = (
  named: readonly string[],
  requires: Readonly<Record<string, readonly string[]>>,
): readonly string[] =>
  Object.entries(requires)
    .filter(([id]) => named.includes(id))
    .flatMap(([id, required]) =>
      required
        .filter((other) => !named.includes(other))
        .map((other) => `"${id}" requires "${other}", which MODULES does not enable`),
    );
