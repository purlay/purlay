// Area api-testing: ids ascending; areas.ts says what belongs here.
import type { Mutation } from '../mutate';

export const API_TESTING: readonly Mutation[] = [
  {
    id: 'workspace-cohort-clears-a-living-run',
    why: 'a run drops the databases of another that is measuring on the same server, from another worktree (D-505).',
    file: 'apps/api/src/testing/workspace-delivery-databases.ts',
    find: 'if (await taken(left)) await clear(admin, stem, left);',
    replace: 'await clear(admin, stem, left);',
    tests: ['apps/api/src/testing/workspace-delivery-databases.integration.test.ts'],
  },
  {
    id: 'workspace-cohort-compares-other-fixtures',
    why: 'main’s cohort is compared though it measures another fixture, so a change to the fixture passes or fails for the fixture’s sake (D-505).',
    file: 'apps/api/src/testing/workspace-delivery-measurements.ts',
    find: "  if ((await readFile(theirs, 'utf8')) !== (await readFile(resolve(REPOSITORY, SUITE), 'utf8')))\n    return false;\n",
    replace: '',
    tests: ['apps/api/src/testing/workspace-delivery-measurements.test.ts'],
  },
  {
    id: 'workspace-cohort-failed-process-is-a-measurement',
    why: 'A process that failed is judged by what it wrote before it did, hiding a broken guard as a measurement (D-227).',
    file: 'apps/api/src/testing/workspace-delivery-measurements.ts',
    find: '          if (code !== 0) throw new Error(`The cohort process exited ${String(code)}`);\n',
    replace: '',
    tests: ['apps/api/src/testing/workspace-delivery-measurements.test.ts'],
  },
  {
    id: 'workspace-cohort-forgets-a-tests-clone',
    why: 'a cancelled run leaves the clone its test had made behind on the server (D-505).',
    file: 'apps/api/src/testing/workspace-delivery-databases.ts',
    find: '(?:_template|_[0-9a-f]{12})?$/',
    replace: '(?:_template)?$/',
    tests: ['apps/api/src/testing/workspace-delivery-databases.integration.test.ts'],
  },
  {
    id: 'workspace-cohort-forgets-the-line',
    why: 'the cohort is only compared with main, and one that crosses the 200 ms line main holds passes when it is not much slower (D-505).',
    file: 'apps/api/src/testing/workspace-delivery-measurements.ts',
    find: 'const { regressed, lines } = judgeTrials(trials, LINE);',
    replace: 'const { regressed, lines } = judgeTrials(trials);',
    tests: ['apps/api/src/testing/workspace-delivery-measurements.test.ts'],
  },
  {
    id: 'workspace-cohort-measures-itself-as-main',
    why: 'both sides of the comparison run this checkout, so no change is ever slower than main (D-505).',
    file: 'apps/api/src/testing/workspace-delivery-measurements.ts',
    find: "side === 'main' && main !== undefined ? main : REPOSITORY",
    replace: 'REPOSITORY',
    tests: ['apps/api/src/testing/workspace-delivery-measurements.test.ts'],
  },
  {
    id: 'workspace-cohort-second-signal-ends-the-cleaning',
    why: 'the second signal of a cancelled job kills the command while it drops its databases (D-505).',
    file: 'apps/api/src/testing/workspace-delivery-measurements.ts',
    find: '    process.on(signal, () => {',
    replace: '    process.once(signal, () => {',
    tests: ['apps/api/src/testing/workspace-delivery-databases.integration.test.ts'],
  },
  {
    id: 'workspace-cohort-skips-confirmation',
    why: 'An over-budget first look without main is refused without a second real measurement, so a slow minute fails a change (D-227).',
    file: 'apps/api/src/testing/workspace-delivery-measurements.ts',
    find: "  if (looks.every((p95) => p95 >= LINE)) looks.push(await take('change'));\n",
    replace: '',
    tests: ['apps/api/src/testing/workspace-delivery-measurements.test.ts'],
  },
];
