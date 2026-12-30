import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { bundledModules } from '../composition';
import { moduleCells } from './module-cells';
import {
  askedFor,
  cellsToRun,
  integrationSuites,
  leftOutLines,
  legsOf,
  main,
  partition,
  runsOfCell,
  SOLO_SUITE,
  SUITE_ROOTS,
  suitesOfPart,
  type Say,
} from './module-suites';
import { matrixLegs } from './module-cells-matrix';
import { declaredNeeds, needsReader } from './module-needs';

const CARRIED = bundledModules.map((module) => module.manifest.id);

/** What a suite needs, as a table: the suites of a test are names. */
const needing =
  (table: Readonly<Record<string, readonly string[]>>) =>
  (file: string): readonly string[] =>
    table[file] ?? [];

describe('which suites a cell runs', () => {
  const needsOf = needing({
    plain: [],
    chatty: ['chat'],
    tracker: ['projects'],
    both: ['chat', 'projects'],
  });
  const suites = ['plain', 'chatty', 'tracker', 'both'];

  test('the ones that need nothing of a module it lacks, and the rest are left out with what each lacks', () => {
    expect(partition(suites, needsOf, [])).toEqual({
      runs: ['plain'],
      left: [
        { file: 'chatty', missing: ['chat'] },
        { file: 'tracker', missing: ['projects'] },
        { file: 'both', missing: ['chat', 'projects'] },
      ],
    });
    expect(partition(suites, needsOf, ['chat']).runs).toEqual(['plain', 'chatty']);
    expect(partition(suites, needsOf, ['projects', 'chat']).left).toEqual([]);
  });

  test('is said by what was left out, grouped by what it needs', () => {
    const { left } = partition(suites, needsOf, []);
    expect(leftOutLines(left)).toEqual([
      '1 suites need chat, which this cell does not run',
      '1 suites need projects, which this cell does not run',
      '1 suites need chat + projects, which this cell does not run',
    ]);
  });

  test('every cell but the one that runs every module, which is the whole suite’s own run', () => {
    const cells = cellsToRun(CARRIED, moduleCells(bundledModules));
    expect(cells).toHaveLength(moduleCells(bundledModules).length - 1);
    expect(cells.map((cell) => cell.ids.length).every((count) => count < CARRIED.length)).toBe(
      true,
    );
    expect(cells[0]?.setting).toBe('none');
  });
});

describe('the suites of the repository', () => {
  const suites = integrationSuites();

  test('are the integration files of the API and of the database package', () => {
    expect(SUITE_ROOTS).toHaveLength(2);
    expect(suites.length).toBeGreaterThan(100);
    expect(suites.every((file) => file.endsWith('.integration.test.ts'))).toBe(true);
    expect(suites.some((file) => file.includes('/packages/db/'))).toBe(true);
    expect(suites.some((file) => file.includes('/apps/api/'))).toBe(true);
  });

  test('need only modules this build carries: a misspelt id in a declaration would leave a suite out of every cell', () => {
    const needsOf = needsReader(CARRIED);
    const unknown = suites.flatMap((file) =>
      needsOf(file)
        .filter((id) => !CARRIED.includes(id))
        .map((id) => `${file} needs ${id}`),
    );
    expect(unknown).toEqual([]);
  });

  test('leave a suite that needs no module in every cell, so that the cells prove something', () => {
    const needsOf = needsReader(CARRIED);
    const independent = suites.filter((file) => needsOf(file).length === 0);
    expect(independent.length).toBeGreaterThan(20);
    for (const cell of cellsToRun(CARRIED, moduleCells(bundledModules))) {
      const { runs } = partition(suites, needsOf, cell.ids);
      for (const file of independent) expect(runs).toContain(file);
    }
  });

  // The same defect, as a rule: a suite that declares what it needs needs nothing more, so a fixture of another module
  // cannot move a module's own suite out of its cell (it did for issues' search and records suites).
  test('need nothing beyond what they declare, when they declare', () => {
    const needsOf = needsReader(CARRIED);
    const wider = suites.flatMap((file) => {
      const declared = [...new Set(declaredNeeds(readFileSync(file, 'utf8')))].sort();
      if (declared.length === 0) return [];
      const needs = needsOf(file);
      return needs.every((id) => declared.includes(id))
        ? []
        : [`${file} declares [${declared.join(',')}] and needs [${needs.join(',')}]`];
    });
    expect(wider).toEqual([]);
  });

  // A fixture that builds a channel makes a suite need chat (`module-needs.ts`), which once left issues' own search
  // suite out of the issues-only cell, the one that proves it runs without chat.
  test('run projects’ search suite in the projects-only cell, so its fixtures are the core’s and not chat’s', () => {
    const cell = moduleCells(bundledModules).find((candidate) => candidate.setting === 'projects');
    expect(cell?.ids).toEqual(['projects']);
    const search = suites.find((file) =>
      file.endsWith(join('features', 'projects', 'search.integration.test.ts')),
    );
    if (search === undefined) throw new Error('projects’ search suite is not among the suites');
    const { runs, left } = partition(suites, needsReader(CARRIED), cell?.ids ?? []);
    expect(left.filter(({ file }) => file === search)).toEqual([]);
    expect(runs).toContain(search);
  });
});

describe('the parts of a cell', () => {
  test('hold every suite once between them, neighbours apart', () => {
    const suites = ['a', 'b', 'c', 'd', 'e'];
    expect(suitesOfPart(suites, { number: 1, of: 2 })).toEqual(['a', 'c', 'e']);
    expect(suitesOfPart(suites, { number: 2, of: 2 })).toEqual(['b', 'd']);
    expect(suitesOfPart(suites, { number: 1, of: 1 })).toEqual(suites);
  });

  test('are made of any module a build adds, and not of the core alone', () => {
    const cells = [
      { ids: [], setting: 'none' },
      { ids: ['notes'], setting: 'notes' },
      { ids: ['notes', 'chat'], setting: undefined },
    ];
    expect(legsOf(cells)).toEqual(['none', 'notes 1/2', 'notes 2/2']);
  });

  test('are asked for beside the cell, and one that is none is refused', () => {
    expect(askedFor(['chat', '2/2'])).toEqual({ only: ['chat'], part: { number: 2, of: 2 } });
    expect(askedFor(['none', 'chat'])).toEqual({ only: ['none', 'chat'], part: undefined });
    for (const wrong of ['0/2', '3/2', '1/', '/2', 'one/2', '1/2/3'])
      expect(() => askedFor(['chat', wrong])).toThrow('not a part of a cell');
    expect(() => askedFor(['chat', '1/2', '2/2'])).toThrow('not a part of a cell');
  });
});

describe('the runs of one cell', () => {
  test('a suite that times itself runs alone, before the two-at-a-time pool of the rest', () => {
    expect(
      runsOfCell([
        'apps/api/src/a.integration.test.ts',
        'packages/db/src/harness-cost.solo.integration.test.ts',
        'packages/db/src/b.integration.test.ts',
      ]),
    ).toEqual([
      { files: ['packages/db/src/harness-cost.solo.integration.test.ts'], pooled: false },
      {
        files: ['apps/api/src/a.integration.test.ts', 'packages/db/src/b.integration.test.ts'],
        pooled: true,
      },
    ]);
  });

  test('with no such suite, the pool alone, as before', () => {
    expect(runsOfCell(['apps/api/src/a.integration.test.ts'])).toEqual([
      { files: ['apps/api/src/a.integration.test.ts'], pooled: true },
    ]);
  });

  test('names the suffix the whole suite runs alone, so the two runs agree on which suites those are', () => {
    expect(
      readFileSync(join(import.meta.dir, '../../../../scripts/test-area.ts'), 'utf8'),
    ).toContain(`export const SOLO_SUITE = '${SOLO_SUITE}';`);
  });
});

describe('the command', () => {
  const recorded = (): { say: Say; out: string[]; err: string[] } => {
    const out: string[] = [];
    const err: string[] = [];
    return { say: { out: (line) => out.push(line), err: (line) => err.push(line) }, out, err };
  };

  test('long source names yield separate bounded databases for every selected cell', async () => {
    for (const root of ['purlay_'.padEnd(63, 'x'), 'ğ'.repeat(31) + 'a']) {
      const databases: string[] = [];
      const { say } = recorded();
      expect(
        await main(
          { DATABASE_URL: `postgres://nobody@127.0.0.1:1/${encodeURIComponent(root)}` },
          say,
          (_cell, _suites, _base, database) => {
            databases.push(database);
            return Promise.resolve(0);
          },
        ),
      ).toBe(0);
      expect(new Set(databases).size).toBe(moduleCells(bundledModules).length - 1);
      for (const database of databases) {
        expect(Buffer.byteLength(database)).toBeLessThanOrEqual(63);
        expect(database === root).toBe(false);
      }
    }
  });

  test('runs each cell with the suites it keeps, and passes when every cell does', async () => {
    const { say, out } = recorded();
    const ran: string[] = [];
    const code = await main(
      { DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' },
      say,
      (cell, suites, _base, database) => {
        ran.push(
          `${cell.setting ?? ''}:${String(suites.length)}:${String(database.endsWith(cell.setting ?? ''))}`,
        );
        return Promise.resolve(0);
      },
    );
    expect(code).toBe(0);
    expect(ran).toHaveLength(moduleCells(bundledModules).length - 1);
    expect(ran[0]?.startsWith('none:')).toBe(true);
    expect(out.filter((line) => line.startsWith('ok '))).toHaveLength(ran.length);
  });

  test('fails when one cell does, and still runs the others and says which', async () => {
    const { say, err } = recorded();
    let calls = 0;
    const code = await main({ DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' }, say, () => {
      calls += 1;
      return Promise.resolve(calls === 1 ? 1 : 0);
    });
    expect(code).toBe(1);
    expect(calls).toBe(moduleCells(bundledModules).length - 1);
    expect(err).toHaveLength(1);
    expect(err[0]).toContain('FAIL the core alone');
  });

  test('can be asked for the cells of a setting alone, for working on one', async () => {
    const { say } = recorded();
    const settings: (string | undefined)[] = [];
    await main(
      { DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' },
      say,
      (cell) => {
        settings.push(cell.setting);
        return Promise.resolve(0);
      },
      ['none'],
    );
    expect(settings).toEqual(['none']);
  });

  test('refuses a setting no cell has, running nothing, as a pass for nothing would be a lie', async () => {
    const { say, err } = recorded();
    let calls = 0;
    const code = await main(
      { DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' },
      say,
      () => {
        calls += 1;
        return Promise.resolve(0);
      },
      ['no-such-cell'],
    );
    expect({ code, calls }).toEqual({ code: 1, calls: 0 });
    expect(err[0]).toContain('no cell has MODULES no-such-cell');
  });

  test('refuses an unknown cohort mode before running any cell', async () => {
    let calls = 0;
    let refused: unknown;
    try {
      await main({ PURLAY_WORKSPACE_COHORT: 'typo' }, recorded().say, () => {
        calls++;
        return Promise.resolve(0);
      });
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(Error);
    expect(calls).toBe(0);
  });

  test('refuses with no database, running nothing', async () => {
    const { say, err } = recorded();
    expect(await main({}, say, () => Promise.resolve(0))).toBe(1);
    expect(err[0]).toContain('DATABASE_URL is not set');
  });
});

describe('the workflow', () => {
  const workflow = Bun.YAML.parse(
    readFileSync(join(import.meta.dir, '../../../../.github/workflows/ci.yml'), 'utf8'),
  ) as {
    jobs: Record<
      string,
      {
        strategy?: { matrix?: { cell?: string } };
        steps?: { id?: string; run?: string }[];
      }
    >;
  };

  test('takes the legs of the suites-per-cell job from the build, so a new module cannot be left out of CI', () => {
    expect(workflow.jobs['module-suites']?.strategy?.matrix?.cell).toBe(
      '${{ fromJSON(needs.changes.outputs.cells) }}',
    );
    const step = workflow.jobs['changes']?.steps?.find((candidate) => candidate.id === 'cells');
    expect(step?.run).toContain('bun run modules:cells');
  });

  test('the legs are every cell the build has but the one with every module, a cell with a module in two parts', () => {
    const cells = cellsToRun(CARRIED, moduleCells(bundledModules)).flatMap(
      (cell) => cell.setting ?? [],
    );
    expect(matrixLegs()).toEqual(
      cells.flatMap((setting) =>
        setting === 'none' ? [setting] : [`${setting} 1/2`, `${setting} 2/2`],
      ),
    );
    expect(matrixLegs()).toContain('none');
  });

  test('the legs together run every suite of every cell, each once', async () => {
    const byCell = async (
      asked: readonly (readonly string[])[],
    ): Promise<Record<string, readonly string[]>> => {
      const ran = new Map<string, string[]>();
      for (const words of asked) {
        const code = await main(
          { DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none' },
          { out: () => undefined, err: () => undefined },
          (cell, files) => {
            const setting = cell.setting ?? '';
            ran.set(setting, [...(ran.get(setting) ?? []), ...files]);
            return Promise.resolve(0);
          },
          words,
        );
        expect(code).toBe(0);
      }
      return Object.fromEntries([...ran].map(([setting, files]) => [setting, files.toSorted()]));
    };
    const whole = await byCell([[]]);
    expect(Object.keys(whole)).toHaveLength(moduleCells(bundledModules).length - 1);
    // As the shell hands them over: `-- ${{ matrix.cell }}` is not quoted.
    expect(await byCell(matrixLegs().map((leg) => leg.split(' ')))).toEqual(whole);
  });
});

test('every functional cell delegates only the cohort clock to the required standalone measurement', () => {
  expect(readFileSync(join(import.meta.dir, 'module-suites.ts'), 'utf8')).toContain(
    "PURLAY_WORKSPACE_COHORT: 'functional'",
  );
});
