import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  MIGRATIONS_DIRECTORY,
  PRODUCT_MIGRATION_SETS,
  PRODUCT_MODULE_IDS,
  PRODUCT_MODULE_REQUIRES,
  setsNamedBy,
} from './migrator';
import {
  ModulesSettingError,
  RETIRED_MODULE_IDS,
  parseModulesSetting,
  readRetiredId,
  unmetRequirements,
} from './modules-setting';
import { TABLE_OWNERS } from './table-owners';

const idsOfSets = (setting: string | undefined): string[] =>
  setsNamedBy(setting).map((set) => set.id);

const problemsOf = (setting: string | undefined): readonly string[] => {
  try {
    setsNamedBy(setting);
  } catch (error) {
    if (error instanceof ModulesSettingError) return error.problems;
    throw error;
  }
  return [];
};

describe('the migration sets a MODULES setting names', () => {
  test('unset or blank is every set the build carries', () => {
    for (const setting of [undefined, '', '   ']) {
      expect(setsNamedBy(setting)).toEqual(PRODUCT_MIGRATION_SETS);
    }
  });

  test('none is the core alone', () => {
    expect(setsNamedBy('none')).toEqual([]);
    expect(setsNamedBy(' none ')).toEqual([]);
  });

  test('a list is the sets it names, whatever its spacing and order', () => {
    expect(idsOfSets(' chat ')).toEqual(['chat']);
    expect(idsOfSets('projects, chat')).toEqual(['chat', 'projects']);
    expect(idsOfSets('projects')).toEqual(['projects']);
  });

  test('a setting the API would refuse is refused, never read as the core alone', () => {
    const refused = [
      'CHAT',
      'None',
      'chat;projects',
      'chat,calendar',
      'chat,chat',
      ',',
      ',,',
      'chat,',
    ];
    for (const setting of [...refused, 'none,chat']) {
      expect(problemsOf(setting).length).toBeGreaterThan(0);
    }
  });

  test('every set belongs to a module the build carries', () => {
    for (const set of PRODUCT_MIGRATION_SETS) expect(PRODUCT_MODULE_IDS).toContain(set.id);
  });

  test('the sets registered are the directories under migrations/, so a set cannot be made and left unregistered', () => {
    const directories = readdirSync(MIGRATIONS_DIRECTORY, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(PRODUCT_MIGRATION_SETS.map((set): string => set.id).sort()).toEqual(directories);
    for (const set of PRODUCT_MIGRATION_SETS) {
      expect(set.directory).toBe(`${MIGRATIONS_DIRECTORY}/${set.id}`);
    }
  });

  test('every set owns at least one table in TABLE_OWNERS, and every owner but the core is a set', () => {
    const owners = new Set<string>(Object.values(TABLE_OWNERS));
    for (const set of PRODUCT_MIGRATION_SETS) expect(owners).toContain(set.id);
    const setIds = new Set<string>(PRODUCT_MIGRATION_SETS.map((set) => set.id));
    for (const owner of owners) if (owner !== 'core') expect(setIds).toContain(owner);
  });

  test('every table a set’s migrations create is owned by that set in TABLE_OWNERS', () => {
    const owners: Readonly<Record<string, string>> = TABLE_OWNERS;
    for (const set of PRODUCT_MIGRATION_SETS) {
      const created = readdirSync(set.directory)
        .filter((file) => file.endsWith('.sql'))
        .flatMap((file) => [
          ...readFileSync(join(set.directory, file), 'utf8').matchAll(
            /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_][a-z0-9_]*)"?/gi,
          ),
        ])
        .map((match) => match[1]?.toLowerCase() ?? '');
      expect(created.length).toBeGreaterThan(0);
      const ownedElsewhere = created
        .filter((table) => owners[table] !== set.id)
        .map((table) => `${table}: ${owners[table] ?? 'no owner'}`);
      expect({ set: set.id, ownedElsewhere }).toEqual({ set: set.id, ownedElsewhere: [] });
    }
  });
});

describe('what a module requires of another', () => {
  const requires = { chat: [], projects: ['chat'] };

  test('a selection that leaves a requirement out is refused in the words the API uses, and one that names it is not', () => {
    expect(() => setsNamedBy('projects', { requires })).toThrow(ModulesSettingError);
    expect(() => setsNamedBy('projects', { requires })).toThrow(
      '"projects" requires "chat", which MODULES does not enable',
    );
    expect(idsOfSets('chat,projects')).toEqual(['chat', 'projects']);
    expect(setsNamedBy('projects, chat', { requires }).map((set) => set.id)).toEqual([
      'chat',
      'projects',
    ]);
    expect(setsNamedBy('chat', { requires }).map((set) => set.id)).toEqual(['chat']);
    expect(setsNamedBy(undefined, { requires })).toEqual(PRODUCT_MIGRATION_SETS);
    expect(setsNamedBy('none', { requires })).toEqual([]);
  });

  test('every unmet requirement is named at once', () => {
    expect(unmetRequirements(['b', 'c'], { a: ['x'], b: ['a', 'x'], c: ['a'] })).toEqual([
      '"b" requires "a", which MODULES does not enable',
      '"b" requires "x", which MODULES does not enable',
      '"c" requires "a", which MODULES does not enable',
    ]);
  });

  test('the table has an entry for every module of the build', () => {
    expect(Object.keys(PRODUCT_MODULE_REQUIRES).sort()).toEqual([...PRODUCT_MODULE_IDS].sort());
  });
});

describe('the reading of a MODULES setting', () => {
  const known = PRODUCT_MODULE_IDS;

  test('says what each refusal is, every one at once', () => {
    expect(problemsOf('none,chat')).toEqual([
      'MODULES has "none" with other items: none must stand alone',
    ]);
    expect(problemsOf('chat,calendar,chat,,CHAT')).toEqual([
      `MODULES names "calendar", which this build does not have (it has: ${known.join(', ')})`,
      'MODULES names "chat" twice',
      'MODULES has an empty item: a doubled or trailing comma',
      'MODULES names "CHAT", which is not a module id: lowercase letters, digits and hyphens, starting with a letter',
    ]);
    expect(problemsOf(',,')).toEqual(['MODULES has an empty item: a doubled or trailing comma']);
  });

  test('names the setting and every problem in its message', () => {
    expect(() => parseModulesSetting('none,chat', known, '0.9.1')).toThrow(
      /^MODULES cannot start this process:\n {2}- MODULES has "none" with other items/,
    );
  });

  test('a build with no module says so', () => {
    expect(() => parseModulesSetting('chat', [], '0.9.1')).toThrow('(it has: none)');
  });

  test('returns the trimmed ids in the order given', () => {
    expect(parseModulesSetting(' projects , chat ', known, '0.9.1')).toEqual({
      kind: 'named',
      ids: ['projects', 'chat'],
      warnings: [],
    });
    expect(parseModulesSetting(undefined, known, '0.9.1')).toEqual({ kind: 'all' });
    expect(parseModulesSetting('none', known, '0.9.1')).toEqual({ kind: 'none' });
  });
});

describe('a retired module id (D-364)', () => {
  const known = PRODUCT_MODULE_IDS;
  const { successor, refusedFrom } = RETIRED_MODULE_IDS['issues']!;
  const warning = `MODULES: "issues" is a retired module id (D-364), read as "projects" until ${refusedFrom} and refused from then: write "projects"`;
  const refusal = 'MODULES: "issues" is a retired module id (D-364): write "projects"';
  const refusalOf = (run: () => unknown): readonly string[] => {
    try {
      run();
    } catch (error) {
      if (error instanceof ModulesSettingError) return error.problems;
      throw error;
    }
    return [];
  };

  test('issues is read as projects, the module that absorbed it, until the minor release after the one that ships projects', () => {
    expect(successor).toBe('projects');
    // Which release ships projects is read where a release writes it, so the version is never a guess that nothing holds: the
    // deprecation's bullet waits in `docs/changelog/unreleased/` until a release gathers it into its notes (D-424), and `bun run release` writes the manifests
    // that release ships and the version it has (`scripts/release-prepare.ts`).
    const root = join(import.meta.dir, '../../..');
    const version = (
      JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
    ).version;
    const released = (
      JSON.parse(readFileSync(join(root, 'apps/api/src/released-manifests.json'), 'utf8')) as {
        manifests: readonly { id: string }[];
      }
    ).manifests.map((manifest) => manifest.id);
    const changelog = join(root, 'docs/changelog');
    const waiting = join(changelog, 'unreleased');
    const candidates = [
      ...readdirSync(changelog).filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name)),
      ...(existsSync(waiting) ? readdirSync(waiting).map((name) => `unreleased/${name}`) : []),
    ];
    const [notes, ...more] = candidates.filter((name) =>
      readFileSync(join(changelog, name), 'utf8').includes(
        'the module id `issues` is read as `projects`',
      ),
    );
    expect(more).toEqual([]);
    expect(readFileSync(join(changelog, notes ?? ''), 'utf8')).toContain(
      `is refused from ${refusedFrom}`,
    );
    const minorAfter = (of: string): string => {
      const [major = 0, minor = 0] = of.split('.').map(Number);
      return `${String(major)}.${String(minor + 1)}.0`;
    };
    if (notes?.startsWith('unreleased/') === true) {
      // Not released yet: the release that ships it is the next minor (D-364), and the one after it refuses the old id. A
      // patch or a major release that ships it moves the bullet into its notes, and the branch below then names the fix.
      expect(released).toContain('issues');
      expect(released).not.toContain('projects');
      expect(refusedFrom).toBe(minorAfter(minorAfter(version)));
    } else {
      expect(released).toContain('projects');
      expect(refusedFrom).toBe(minorAfter(notes?.slice(1, -'.md'.length) ?? ''));
    }
  });

  test.each(['0.9.1', '0.10.0', '0.10.9'])(
    'before it is refused (%s) the id reads as its successor, with one warning naming the decision',
    (version) => {
      expect(parseModulesSetting('chat,issues', known, version)).toEqual({
        kind: 'named',
        ids: ['chat', 'projects'],
        warnings: [warning],
      });
    },
  );

  test('a setting that names the retired id and its successor names the successor twice', () => {
    expect(refusalOf(() => parseModulesSetting('issues,projects', known, '0.9.1'))).toEqual([
      'MODULES names "projects" twice',
    ]);
  });

  test.each(['0.11.0', '0.11.1', '0.12.0', '1.0.0', '10.0.0'])(
    'from the version that refuses it (%s) it is refused in the decision’s words',
    (version) => {
      expect(refusalOf(() => parseModulesSetting('chat,issues', known, version))).toEqual([
        refusal,
      ]);
    },
  );

  test('a version is compared by its numbers, not as text', () => {
    // As text "0.9.1" sorts after "0.11.0", and "0.100.0" before it.
    expect(parseModulesSetting('issues', known, '0.9.1')).toMatchObject({ ids: ['projects'] });
    expect(refusalOf(() => parseModulesSetting('issues', known, '0.100.0'))).toEqual([refusal]);
  });

  test('a version that is not one is a fault of the build, not of the setting', () => {
    expect(() => parseModulesSetting('chat', known, 'dev')).toThrow(
      'the build version "dev" is not a version',
    );
  });

  test('a setting that names no retired id has no warning', () => {
    expect(parseModulesSetting('chat', known, '0.9.1')).toEqual({
      kind: 'named',
      ids: ['chat'],
      warnings: [],
    });
  });

  test('a name every object has is not a retired id', () => {
    expect(readRetiredId('constructor', '0.9.1')).toBeUndefined();
    expect(readRetiredId('toString', '0.9.1')).toBeUndefined();
  });

  test('db:migrate reads it as the API does, at the build’s version, and says the warning', () => {
    const warnings: string[] = [];
    const onWarning = (said: string): void => {
      warnings.push(said);
    };
    expect(
      setsNamedBy('chat,issues', { version: '0.10.0', onWarning }).map((set) => set.id),
    ).toEqual(['chat', 'projects']);
    expect(warnings).toEqual([warning]);
    expect(refusalOf(() => setsNamedBy('chat,issues', { version: '0.11.0' }))).toEqual([refusal]);
  });
});
