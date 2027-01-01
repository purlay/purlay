/** What a run has to prove: when a change is light, and when a commit on main was verified before it got there (D-332). */
import { describe, expect, test } from 'bun:test';
import type { Run } from './ci-changes';
import { REUSED_STEP } from './ci-proof';
import {
  DEPTH,
  filesBetween,
  isLight,
  main,
  MEASURING_STEP,
  movesOnlyTheVersion,
  pullRequestProof,
  reuses as askReuse,
  SERVER_ONLY_STEP,
  UNCHANGED_STEP,
  UNJUDGED_STEP,
} from './ci-scope';

const bump = [
  '@@ -1,5 +1,5 @@',
  ' {',
  '   "name": "purlay",',
  '-  "version": "0.7.1",',
  '+  "version": "0.8.0",',
  '   "private": true,',
].join('\n');

describe('a light change', () => {
  test('is documents alone, whichever of them and however many', () => {
    expect(isLight([{ filename: 'docs/UX.md' }, { filename: 'docs/changelog/v0.8.0.md' }])).toBe(
      true,
    );
    expect(isLight([{ filename: 'README.md' }])).toBe(true);
  });

  test('is a version bump of package.json beside the notes: a release', () => {
    expect(
      isLight([
        { filename: 'package.json', patch: bump },
        { filename: 'docs/changelog/unreleased/feat-search.md' },
        { filename: 'docs/changelog/v0.8.0.md' },
      ]),
    ).toBe(true);
  });

  test('is not a package.json change that moves anything but the version', () => {
    const dependency = bump.replace(
      '   "private": true,',
      '-  "private": true,\n+  "private": false,',
    );
    expect(movesOnlyTheVersion(dependency)).toBe(false);
    expect(
      movesOnlyTheVersion(
        '-    "left-pad": "1.0.0",\n+    "left-pad": "1.0.1",\n-  "version": "0.1.0",\n+  "version": "0.1.1",',
      ),
    ).toBe(false);
    expect(isLight([{ filename: 'package.json', patch: dependency }])).toBe(false);
  });

  test('is not a patch GitHub did not send, or one that moves two versions or none', () => {
    expect(isLight([{ filename: 'package.json' }])).toBe(false);
    expect(movesOnlyTheVersion(undefined)).toBe(false);
    expect(movesOnlyTheVersion('+  "version": "0.8.0",')).toBe(false);
    expect(movesOnlyTheVersion('')).toBe(false);
  });

  test('is not one source, script, workflow, test or dependency file among the documents', () => {
    for (const filename of [
      'apps/web/src/index.css',
      'scripts/ci-gate.ts',
      '.github/workflows/ci.yml',
      'bun.lock',
      'packages/tokens/tokens.json',
      'docs/../scripts/x.ts',
      'apps/api/src/released-manifests.json',
    ]) {
      expect(isLight([{ filename: 'docs/UX.md' }, { filename }]), filename).toBe(false);
    }
  });

  test('is not a document moved out of docs, nor a source file moved into it', () => {
    expect(isLight([{ filename: 'docs/x.md', previous_filename: 'scripts/x.ts' }])).toBe(false);
    expect(isLight([{ filename: 'scripts/x.ts', previous_filename: 'docs/x.md' }])).toBe(false);
  });

  test('is never a change with no files: nothing was seen, so nothing is light', () => {
    expect(isLight([])).toBe(false);
  });
});

/** A GitHub that answers from a table: the `gh api` path (and its jq) picks the answer. */
const github =
  (answers: Record<string, string>): Run =>
  (command) => {
    const path = command[2] ?? '';
    const hit = Object.entries(answers).find(([key]) => path.includes(key));
    return hit === undefined
      ? { exitCode: 1, stdout: '', stderr: `no answer for ${path}` }
      : { exitCode: 0, stdout: hit[1], stderr: '' };
  };

/** No test waits: the pauses are the module's to take, and these only say how long it would have. */
const noSleep = (seconds: number): void => {
  expect(seconds).toBeGreaterThan(0);
};

const reuses = (
  repository: string,
  commit: string,
  spawn: Run,
  depth: number = DEPTH,
  sleep: (seconds: number) => void = noSleep,
): boolean => askReuse(repository, commit, spawn, depth, sleep);

/** The jobs of a full run, named as GitHub names them: a matrix by its legs. */
const FULL = [
  'static\tsuccess',
  'schema\tsuccess',
  'browser (chromium-dark, suite)\tsuccess',
  'browser (chromium-dark, measurements)\tsuccess',
  'browser (chromium-light, suite)\tsuccess',
  'module-suites (chat)\tsuccess',
  'module-suites (none)\tsuccess',
  'verify\tsuccess',
].join('\n');
const LIGHT =
  'static\tsuccess\nschema\tskipped\nlight-suite\tsuccess\nbrowser\tskipped\nverify\tsuccess';

/** Main's commit C, in pull request 7 whose head H has the same tree and whose run is `jobs`. */
const world = (jobs: string, overrides: Record<string, string> = {}): Record<string, string> => ({
  'git/commits/C': 'treeC',
  'commits/C/pulls': '7 H B',
  'git/commits/H': 'treeC',
  'head_sha=H': '99',
  'runs/99/jobs': jobs,
  ...overrides,
});

describe('a commit on main whose content was verified before', () => {
  test('is one whose tree is a pull request head tree, proven by every heavy job having run', () => {
    expect(reuses('o/r', 'C', github(world(FULL)), 3, noSleep)).toBe(true);
  });

  test('is not one whose tree differs: main moved and the rebase changed the content', () => {
    expect(
      reuses('o/r', 'C', github(world(FULL, { 'git/commits/H': 'treeOther' })), 3, noSleep),
    ).toBe(false);
  });

  test('is not one a heavy job was skipped for, or one whose verify did not succeed', () => {
    expect(
      reuses(
        'o/r',
        'C',
        github(
          world(
            FULL.replace(
              'browser (chromium-light, suite)\tsuccess',
              'browser (chromium-light, suite)\tskipped',
            ),
          ),
        ),
      ),
    ).toBe(false);
    expect(
      reuses('o/r', 'C', github(world(FULL.replace('verify\tsuccess', 'verify\tfailure')))),
    ).toBe(false);
    expect(
      reuses('o/r', 'C', github(world(FULL.replace('schema\tsuccess', 'schema\tfailure')))),
    ).toBe(false);
  });

  test('is not one whose matrix has a leg that did not succeed, or has no leg at all', () => {
    expect(
      reuses(
        'o/r',
        'C',
        github(
          world(FULL.replace('module-suites (none)\tsuccess', 'module-suites (none)\tfailure')),
        ),
      ),
    ).toBe(false);
    expect(
      reuses(
        'o/r',
        'C',
        github(
          world(
            FULL.split('\n')
              .filter((line) => !line.startsWith('browser'))
              .join('\n'),
          ),
        ),
      ),
    ).toBe(false);
    // A job that only begins with the name is not one of its legs.
    expect(
      reuses('o/r', 'C', github(world(FULL.replace('static\tsuccess', 'static-extra\tsuccess')))),
    ).toBe(false);
  });

  test('is not one with no finished run, no pull request or no answer at all', () => {
    expect(reuses('o/r', 'C', github(world(FULL, { 'head_sha=H': '' })))).toBe(false);
    expect(reuses('o/r', 'C', github(world(FULL, { 'commits/C/pulls': '' })))).toBe(false);
    expect(reuses('o/r', 'C', github({}))).toBe(false);
  });

  test('is a light change on a base that is itself reused: a release on a tested tree', () => {
    const answers = world(LIGHT, {
      // The base B is the tip of an earlier pull request 6 whose head P has B's tree and a full run.
      'git/commits/B': 'treeB',
      'commits/B/pulls': '6 P Q',
      'git/commits/P': 'treeB',
      'head_sha=P': '55',
      'runs/55/jobs': FULL,
    });
    expect(reuses('o/r', 'C', github(answers))).toBe(true);
  });

  test('is not a light change on a base nobody verified', () => {
    const answers = world(LIGHT, {
      'git/commits/B': 'treeB',
      'commits/B/pulls': '',
    });
    expect(reuses('o/r', 'C', github(answers))).toBe(false);
  });

  test('waits for GitHub to link the commit to its pull request, and asks again a few times', () => {
    let asked = 0;
    const slept: number[] = [];
    const eventually: Run = (command) => {
      const path = command[2] ?? '';
      if (path.includes('commits/C/pulls')) {
        asked += 1;
        return { exitCode: 0, stdout: asked < 3 ? '' : '7 H B', stderr: '' };
      }
      return github(world(FULL))(command);
    };
    expect(reuses('o/r', 'C', eventually, 3, (seconds) => slept.push(seconds))).toBe(true);
    expect(slept).toEqual([5, 10]);
  });

  test('gives up after the waits it has, and says no', () => {
    const slept: number[] = [];
    expect(
      reuses('o/r', 'C', github(world(FULL, { 'commits/C/pulls': '' })), 3, (s) => slept.push(s)),
    ).toBe(false);
    expect(slept).toEqual([5, 10, 15]);
  });

  test('is not one whose pull request run reused a proof for a heavy job: a pull request may have written it', () => {
    expect(
      reuses(
        'o/r',
        'C',
        github(
          world(
            FULL.replace(
              'browser (chromium-dark, suite)\tsuccess',
              'browser (chromium-dark, suite)\tsuccess\ttrue',
            ),
          ),
        ),
      ),
    ).toBe(false);
    expect(
      reuses('o/r', 'C', github(world(FULL.replace('static\tsuccess', 'static\tsuccess\tfalse')))),
    ).toBe(true);
    // Any job, a heavy one or not: an area or a WebKit shard it only reused is a pull request's word too.
    expect(reuses('o/r', 'C', github(world(`${FULL}\nschema-area (web)\tsuccess\ttrue`)))).toBe(
      false,
    );
  });

  describe('the merge queue’s run of the very same commit (D-399)', () => {
    /** Main's commit C, which no pull request's head has the tree of, and the queue's run 88 of C itself. */
    const queued = (
      jobs: string,
      overrides: Record<string, string> = {},
    ): Record<string, string> => ({
      'git/commits/C': 'treeC',
      'commits/C/pulls': '7 H B',
      'git/commits/H': 'treeOther',
      'head_sha=C&event=merge_group': '88',
      'runs/88/jobs': jobs,
      ...overrides,
    });

    test('is proof: main was moved to the commit the queue tested, so it is the same content', () => {
      expect(reuses('o/r', 'C', github(queued(FULL)))).toBe(true);
    });

    test('is proof though its legs reused proofs: the queue believes only main’s and its own', () => {
      expect(
        reuses(
          'o/r',
          'C',
          github(
            queued(
              FULL.replace(
                'browser (chromium-dark, suite)\tsuccess',
                'browser (chromium-dark, suite)\tsuccess\ttrue',
              ),
            ),
          ),
        ),
      ).toBe(true);
    });

    test('is no proof when it did not pass, or did not run a heavy job', () => {
      expect(
        reuses('o/r', 'C', github(queued(FULL.replace('verify\tsuccess', 'verify\tfailure')))),
      ).toBe(false);
      expect(
        reuses('o/r', 'C', github(queued(FULL.replace('static\tsuccess', 'static\tcancelled')))),
      ).toBe(false);
      expect(reuses('o/r', 'C', github(queued(FULL, { 'head_sha=C&event=merge_group': '' })))).toBe(
        false,
      );
    });
  });

  test('is not traced back further than the depth allows', () => {
    expect(reuses('o/r', 'C', github(world(LIGHT)), 0)).toBe(false);
  });
});

describe('the lines CI reads', () => {
  test('say a pull request of documents is light and nothing is reused on one', () => {
    const lines = main({ EVENT: 'pull_request', REPOSITORY: 'o/r', NUMBER: '5' }, () => ({
      exitCode: 0,
      stdout: '{"filename":"docs/UX.md"}',
      stderr: '',
    }));
    expect(lines).toBe('light=true\nreuse=false\nmeasured=false');
  });

  test('read the files as GitHub sends them: a file that was not renamed has previous_filename null', () => {
    const lines = main({ EVENT: 'pull_request', REPOSITORY: 'o/r', NUMBER: '5' }, () => ({
      exitCode: 0,
      stdout: '{"filename":"CONTRIBUTING.md","previous_filename":null,"patch":"@@ -1 +1 @@"}',
      stderr: '',
    }));
    expect(lines).toBe('light=true\nreuse=false\nmeasured=false');
  });

  test('read a version bump when GitHub sends no patch for another file: not light, and no crash', () => {
    const lines = main({ EVENT: 'pull_request', REPOSITORY: 'o/r', NUMBER: '5' }, () => ({
      exitCode: 0,
      stdout: '{"filename":"package.json","previous_filename":null,"patch":null}',
      stderr: '',
    }));
    expect(lines).toBe('light=false\nreuse=false\nmeasured=false');
  });

  test('say a push to main is never light, and ask whether its content was verified', () => {
    const lines = main(
      { EVENT: 'push', BRANCH: 'main', REPOSITORY: 'o/r', COMMIT: 'C' },
      github(world(FULL)),
    );
    // Proved by a pull request's run alone: its numbers are nobody's baseline, so main measures.
    expect(lines).toBe('light=false\nreuse=true\nmeasured=false\nsettled=false\npromote=\nlegs=[]');
  });

  test('say neither for any other event, a push to another branch included', () => {
    expect(
      main({ EVENT: 'push', BRANCH: 'feature', REPOSITORY: 'o/r', COMMIT: 'C' }, github({})),
    ).toBe('light=false\nreuse=false\nmeasured=false');
    expect(main({ EVENT: 'workflow_dispatch' }, github({}))).toBe(
      'light=false\nreuse=false\nmeasured=false',
    );
  });

  test('refuse to guess when the pull request’s files cannot be read', () => {
    expect(() =>
      main({ EVENT: 'pull_request', REPOSITORY: 'o/r', NUMBER: '5' }, github({})),
    ).toThrow();
  });
});

const DOC_FILE = '{"filename":"docs/changelog/v0.9.0.md","previous_filename":null,"patch":null}';
const VERSION_FILE = JSON.stringify({
  filename: 'package.json',
  previous_filename: null,
  patch: bump,
});

describe('the merge queue’s commit (D-410)', () => {
  const queue = { EVENT: 'merge_group', REPOSITORY: 'o/r', BASE_SHA: 'B', COMMIT: 'Q' };

  test('is light when it adds documents and a version line to a base whose own run on main succeeded', () => {
    const answers = {
      'head_sha=B&event=push': '1',
      'compare/B...Q': `${DOC_FILE}\n${VERSION_FILE}`,
    };
    expect(main(queue, github(answers))).toBe('light=true\nreuse=false\nmeasured=false');
  });

  test('is not light when it adds one file that is not a document, or a package.json change that is not the version', () => {
    const base = { 'head_sha=B&event=push': '1' };
    expect(
      main(
        queue,
        github({
          ...base,
          'compare/B...Q': `${DOC_FILE}\n{"filename":"scripts/x.ts","patch":null}`,
        }),
      ),
    ).toBe('light=false\nreuse=false\nmeasured=false');
  });

  test('is not light on a base main has not proved: another group’s commit, or a run that did not succeed', () => {
    const answers = {
      'head_sha=B&event=push': '0',
      'git/commits/B': 'treeB',
      'commits/B/pulls': '',
      'compare/B...Q': DOC_FILE,
    };
    expect(main(queue, github(answers))).toBe('light=false\nreuse=false\nmeasured=false');
  });

  test('is not light when the comparison may be cut short, or cannot be read, and never throws', () => {
    const many = Array.from({ length: 300 }, () => DOC_FILE).join('\n');
    const base = { 'head_sha=B&event=push': '1' };
    expect(main(queue, github({ ...base, 'compare/B...Q': many }))).toBe(
      'light=false\nreuse=false\nmeasured=false',
    );
    expect(main(queue, github(base))).toBe('light=false\nreuse=false\nmeasured=false');
    expect(main({ EVENT: 'merge_group', REPOSITORY: 'o/r' }, github({}))).toBe(
      'light=false\nreuse=false\nmeasured=false',
    );
  });

  test('has its files read between the base and itself', () => {
    expect(filesBetween('o/r', 'B', 'Q', github({ 'compare/B...Q': DOC_FILE }))).toEqual([
      { filename: 'docs/changelog/v0.9.0.md', previous_filename: undefined, patch: undefined },
    ]);
  });

  describe('as a push to main', () => {
    const light = 'static\tsuccess\nschema\tskipped\nlight-suite\tsuccess\nverify\tsuccess';
    const proved = (jobs: string, parent: string): Record<string, string> => ({
      'head_sha=Q&event=merge_group': '77',
      'runs/77/jobs': jobs,
      'git/commits/Q': parent,
      'head_sha=B&event=push': '1',
    });

    test('is reused when the queue’s run was light, passed, and its parent was proved on main', () => {
      expect(reuses('o/r', 'Q', github({ ...proved(light, 'B'), 'git/commits/Q': 'B' }))).toBe(
        true,
      );
    });

    test('takes the light suite for passed by every one of its shards, which GitHub names apart', () => {
      const shards = (second: string): string =>
        light.replace(
          'light-suite\tsuccess',
          `light-suite (1)\tsuccess\nlight-suite (2)\t${second}`,
        );
      const queued = (jobs: string): boolean =>
        reuses('o/r', 'Q', github({ ...proved(jobs, 'B'), 'git/commits/Q': 'B' }));

      expect(queued(shards('success'))).toBe(true);
      expect(queued(shards('failure'))).toBe(false);
    });

    test('is not reused when the light run’s parent was not proved, or the run was not a passing light one', () => {
      const unproved = {
        ...proved(light, 'B'),
        'head_sha=B&event=push': '0',
        'git/commits/B': 'tB',
        'commits/B/pulls': '',
      };
      expect(reuses('o/r', 'Q', github({ ...unproved, 'git/commits/Q': 'B' }))).toBe(false);
      for (const jobs of [
        light.replace('light-suite\tsuccess', 'light-suite\tfailure'),
        light.replace('schema\tskipped', 'schema\tsuccess'),
        light.replace('verify\tsuccess', 'verify\tfailure'),
      ]) {
        expect(reuses('o/r', 'Q', github({ ...proved(jobs, 'B'), 'git/commits/Q': 'B' }))).toBe(
          false,
        );
      }
    });
  });
});

/**
 * A push to main of the very commit the merge queue ran takes the queue's measurements instead of measuring again (D-472).
 * Every case that is not certain measures: `measured=false`, and nothing is promoted.
 */
describe('the push of the commit the merge queue measured (D-472)', () => {
  const push = { EVENT: 'push', BRANCH: 'main', REPOSITORY: 'o/r', COMMIT: 'Q' };
  const base = 'b'.repeat(40);
  const MEASURED = 'success\tfalse\tsuccess\ttrue';
  const JOBS = [
    'static\tsuccess',
    'schema\tsuccess',
    'module-suites (chat)\tsuccess',
    'browser (chromium-dark, suite, 1)\tsuccess',
    `browser (chromium-dark, measurements, 1)\t${MEASURED}`,
    `browser (chromium-dark, measurements, 2)\t${MEASURED}`,
    'api-measurements\tsuccess',
    'cohort-measurements\tsuccess',
    'modules\tsuccess',
    'mutations-changed (1/2)\tsuccess',
    'mutations-changed (2/2)\tsuccess',
    'light-suite\tskipped',
    'verify\tsuccess',
  ];
  const ARTIFACTS = [
    'area-api\tfalse',
    'browser-measurements-chromium-dark-1\tfalse',
    'browser-measurements-chromium-dark-2\tfalse',
  ];
  const LEGS = '[{"project":"chromium-dark","shard":1},{"project":"chromium-dark","shard":2}]';
  const PROMOTED = `light=false\nreuse=true\nmeasured=true\nsettled=true\npromote=88\nlegs=${LEGS}`;
  const saying = (settled: boolean, reuse = true): string =>
    `light=false\nreuse=${String(reuse)}\nmeasured=false\nsettled=${String(settled)}\npromote=\nlegs=[]`;

  const queued = (
    over: { jobs?: string[]; artifacts?: string[]; answers?: Record<string, string> } = {},
  ): Record<string, string> => ({
    'head_sha=Q&event=merge_group': '88',
    'runs/88/jobs?per_page=1': String((over.jobs ?? JOBS).length),
    'runs/88/jobs': (over.jobs ?? JOBS).join('\n'),
    'runs/88/artifacts': [
      String((over.artifacts ?? ARTIFACTS).length),
      ...(over.artifacts ?? ARTIFACTS),
    ].join('\n'),
    'runs/88': `gh-readonly-queue/main/pr-7-${base}`,
    [`head_sha=${base}&event=push`]: '1',
    ...over.answers,
  });
  const verdict = (
    answers: Record<string, string>,
    environment: Record<string, string> = {},
  ): string => main({ ...push, ...environment }, github(answers));
  const withJob = (name: string, outcome: string): string[] =>
    JOBS.map((line) => (line.startsWith(`${name}\t`) ? `${name}\t${outcome}` : line));

  test('measures nothing, and says whose measurements main’s are and of which legs', () => {
    expect(verdict(queued())).toBe(PROMOTED);
  });

  test('promotes only the legs that measured: one whose base had its very inputs has nothing to promote', () => {
    const jobs = withJob(
      'browser (chromium-dark, measurements, 2)',
      'success\tfalse\tskipped\ttrue',
    );
    const artifacts = ARTIFACTS.slice(0, 2);
    expect(verdict(queued({ jobs, artifacts }))).toBe(
      PROMOTED.replace(LEGS, '[{"project":"chromium-dark","shard":1}]'),
    );
  });

  test('measures when a leg of the queue measured only what waits for the server: main’s baseline is its own to renew (D-505)', () => {
    // As GitHub reports such a leg: its pass skipped, with numbers of its own to measure or with none.
    const jobs = withJob(
      'browser (chromium-dark, measurements, 2)',
      'success\tfalse\tskipped\ttrue\ttrue',
    );
    const artifacts = ARTIFACTS.slice(0, 2);
    expect(verdict(queued({ jobs, artifacts }))).toBe(saying(true));
    const all = JOBS.map((line) =>
      line.replace(`\t${MEASURED}`, '\tsuccess\tfalse\tskipped\ttrue\ttrue'),
    );
    expect(verdict(queued({ jobs: all, artifacts: ['area-api\tfalse'] }))).toBe(saying(true));
  });

  test('measures when a leg does not show that it had nothing to measure: its steps are not there, or do not say it', () => {
    const leg = 'browser (chromium-dark, measurements, 2)';
    for (const steps of ['', '\tfalse\t\tfalse', '\tfalse\tskipped\tfalse', '\tfalse\t\ttrue']) {
      const jobs = withJob(leg, `success${steps}`);
      const artifacts = ARTIFACTS.slice(0, 2);
      expect(verdict(queued({ jobs, artifacts })), JSON.stringify(steps)).toBe(saying(true));
    }
    const none = JOBS.map((line) => line.replace(`\t${MEASURED}`, '\tsuccess'));
    expect(verdict(queued({ jobs: none }))).toBe(saying(true));
  });

  test('measures when a job of the queue’s run is not listed, or none of its legs is a measuring one', () => {
    const short = { 'runs/88/jobs?per_page=1': String(JOBS.length + 1) };
    expect(verdict(queued({ answers: short }))).toBe(saying(false));
    const jobs = JOBS.filter((line) => !line.includes('measurements, '));
    expect(verdict(queued({ jobs }))).toBe(saying(true));
  });

  test('measures when the numbers a leg took are not there: cleared by main on a slow machine, expired or not listed', () => {
    const missing = ARTIFACTS.slice(0, 2);
    const expired = [...missing, 'browser-measurements-chromium-dark-2\ttrue'];
    expect(verdict(queued({ artifacts: missing }))).toBe(saying(true));
    expect(verdict(queued({ artifacts: expired }))).toBe(saying(true));
    for (const total of ['4', '0', '', 'null']) {
      const answers = { 'runs/88/artifacts': [total, ...ARTIFACTS].join('\n') };
      expect(verdict(queued({ answers })), total).toBe(saying(true));
    }
  });

  test('measures when the queue’s base did not pass on main: its regression would become the baseline (#73)', () => {
    const answers = { [`head_sha=${base}&event=push`]: '0' };
    expect(verdict(queued({ answers }))).toBe(saying(true));
  });

  test('measures when the queue did not: the pull request’s run stood for the entry (D-469)', () => {
    const left = /^(static|schema|module-suites|browser|api-measurements|cohort-measurements)\b/;
    const jobs = JOBS.map((line) =>
      left.test(line) ? `${line.split('\t')[0] ?? ''}\tskipped` : line,
    );
    const answers = {
      'git/commits/Q': 'treeQ',
      'commits/Q/pulls': '7 H B',
      'git/commits/H': 'treeQ',
      'head_sha=H': '99',
      'runs/99/jobs': FULL,
    };
    // The heavy jobs are the pull request's run's, the cheap ones the queue's own, and the numbers nobody's: main's to take.
    expect(verdict(queued({ jobs, answers }))).toBe(saying(true));
  });

  test('measures when any measuring job of the queue was skipped, cancelled or failed', () => {
    for (const name of [
      'api-measurements',
      'cohort-measurements',
      'browser (chromium-dark, measurements, 1)',
    ]) {
      for (const outcome of ['skipped', 'cancelled', 'failure']) {
        const said = verdict(queued({ jobs: withJob(name, outcome) }));
        expect(said, `${name} ${outcome}`).toContain('measured=false\nsettled=true\npromote=\n');
      }
    }
  });

  test('leaves out the modules’ and the mutations’ jobs only when the queue ran every one of them', () => {
    for (const name of ['modules', 'mutations-changed (2/2)']) {
      const said = verdict(queued({ jobs: withJob(name, 'skipped') }));
      expect(said, name).toContain('measured=true\nsettled=false\npromote=88\n');
    }
  });

  test('runs everything when the queue’s run did not pass, or there is none', () => {
    expect(verdict(queued({ jobs: withJob('verify', 'failure') }))).toBe(saying(false, false));
    expect(verdict(queued({ answers: { 'head_sha=Q&event=merge_group': '' } }))).toBe(
      saying(false, false),
    );
  });

  test('believes the queue’s verdict while a job outside it still runs: main moves on `verify`, not on the whole run', () => {
    const asked: string[] = [];
    const answer = github(queued());
    main(push, (command) => {
      asked.push(command.join(' '));
      return answer(command);
    });
    const runs = asked.filter((command) => command.includes('event=merge_group'));
    expect(runs.length).toBeGreaterThan(0);
    for (const command of runs) expect(command).not.toContain('completed');

    const running = [...withJob('verify', 'success'), 'webkit (3)\tnull'];
    expect(verdict(queued({ jobs: running }))).toBe(PROMOTED);
    expect(verdict(queued({ jobs: withJob('verify', 'null') }))).toBe(saying(false, false));
  });

  test('measures when the queue’s branch does not say what the entry was built on', () => {
    for (const branch of ['', 'main', 'gh-readonly-queue/main/pr-7', `x/pr-7-${base}`]) {
      expect(verdict(queued({ answers: { 'runs/88': branch } })), branch).toContain(
        'measured=false',
      );
    }
  });

  test('measures when GitHub does not answer any one of the questions, and never throws', () => {
    for (const key of Object.keys(queued())) {
      const answers = Object.fromEntries(Object.entries(queued()).filter(([name]) => name !== key));
      expect(verdict(answers), key).toContain('measured=false');
    }
  });

  test('measures and runs everything when the switch is off', () => {
    expect(verdict(queued(), { REUSE: 'off' })).toBe(saying(false));
  });

  describe('when it was light: a release, or documents (D-410)', () => {
    const jobs = [
      'static\tskipped',
      'schema\tskipped',
      'browser\tskipped',
      'light-suite\tsuccess',
      'modules\tsuccess',
      'mutations-changed (1/1)\tsuccess',
      'verify\tsuccess',
    ];
    const answers = { 'git/commits/Q': base };

    test('measures nothing and promotes nothing: no code moved, and main’s baseline is its base’s', () => {
      expect(verdict(queued({ jobs, answers }))).toBe(
        'light=false\nreuse=true\nmeasured=true\nsettled=true\npromote=\nlegs=[]',
      );
    });

    test('measures when its base’s own run on main did not succeed: nobody measured what it adds nothing to', () => {
      const unproved = { ...answers, [`head_sha=${base}&event=push`]: '0' };
      expect(verdict(queued({ jobs, answers: unproved }))).toContain('measured=false');
    });
  });
});

/**
 * A queue entry whose tree is its pull request's own is proved by that pull request's run (D-469). What is believed is
 * only what GitHub recorded, and whatever is not certain is a full run: each refusal here is one way of being unsure.
 */
describe('the merge queue’s commit with the very tree of its pull request (D-469)', () => {
  const branch = `gh-readonly-queue/main/pr-7-${'b'.repeat(40)}`;
  const entry = {
    EVENT: 'merge_group',
    REPOSITORY: 'o/r',
    BRANCH: branch,
    BASE_SHA: 'B',
    COMMIT: 'Q',
  };
  /** A Wednesday; the pull request's run began on the Tuesday before. */
  const now = new Date('2026-12-23T10:00:00Z');
  const PROVED = 'light=false\nreuse=true\nmeasured=true';
  const RUN_ALL = 'light=false\nreuse=false\nmeasured=false';

  const pull = { head: 'H', branch: 'fix/a+b', repository: 'o/r', base: 'main' };
  const ciRun = {
    id: 99,
    status: 'completed',
    attempt: 1,
    created_at: '2026-12-22T09:00:00Z',
    repository: 'o/r',
    pulls: [{ number: 7, base: 'main' }],
  };
  const JOBS = [
    ...FULL.split('\n'),
    'schema-area (api)\tsuccess',
    'schema-area (web)\tsuccess',
    'api-measurements\tsuccess',
    'cohort-measurements\tsuccess',
    'light-suite\tskipped',
    'webkit (1)\tsuccess',
  ];

  /** The runs of the pull request's branch, each head's tree with how it ended, after how many GitHub says there are. */
  const BRANCH_RUNS = 'workflows/ci.yml/runs?branch=fix%2Fa%2Bb&event=pull_request';
  const own = { id: 99, tree: 'treeQ', status: 'completed', conclusion: 'success', attempt: 1 };
  const branchRuns = (
    others: Partial<Record<keyof typeof own, unknown>>[],
    total?: string,
  ): Record<string, string> => ({
    [BRANCH_RUNS]: [
      total ?? String(others.length + 1),
      ...[own, ...others.map((other) => ({ ...own, id: 98, ...other }))].map((one) =>
        JSON.stringify(one),
      ),
    ].join('\n'),
  });

  /** What GitHub says of entry Q, built on B, for pull request 7 whose head H was run once, by run 99. */
  const proved = (
    over: {
      pull?: Partial<typeof pull>;
      run?: Partial<typeof ciRun>;
      jobs?: string[];
      answers?: Record<string, string>;
    } = {},
  ): Record<string, string> => {
    const jobs = over.jobs ?? JOBS;
    return {
      'git/commits/Q': 'treeQ',
      'git/commits/H': 'treeQ',
      'pulls/7': JSON.stringify({ ...pull, ...over.pull }),
      'compare/B...H': 'ahead',
      'workflows/ci.yml/runs?head_sha=H&event=pull_request': JSON.stringify({
        ...ciRun,
        ...over.run,
      }),
      ...branchRuns([]),
      'issues/7/events': '',
      'runs/99/attempts/1/jobs?per_page=1': String(jobs.length),
      'runs/99/attempts/1/jobs': jobs.join('\n'),
      ...over.answers,
    };
  };
  const verdict = (
    answers: Record<string, string>,
    environment: Record<string, string> = {},
    at = now,
  ): string => main({ ...entry, ...environment }, github(answers), at);
  const without = (answers: Record<string, string>, key: string): Record<string, string> =>
    Object.fromEntries(Object.entries(answers).filter(([name]) => name !== key));

  test('is proved by that run, the measurements included', () => {
    expect(verdict(proved())).toBe(PROVED);
  });

  test('is run when a measuring leg of that run had no time to judge a number: it passed unjudged (D-564)', () => {
    const jobs = [
      ...JOBS,
      'browser (chromium-dark, measurements, 2)\tsuccess\tfalse\tsuccess\ttrue\tfalse\tfalse',
    ];
    expect(verdict(proved({ jobs }))).toBe(PROVED);
    const leg = 'browser (chromium-dark, measurements, 3)';
    jobs.push(`${leg}\tsuccess\tfalse\tsuccess\ttrue\tfalse\ttrue`);
    expect(verdict(proved({ jobs }))).toBe(RUN_ALL);
  });

  test('reads each step of a job in its own column of GitHub’s answer, the unjudged one last', () => {
    const answer = github(proved());
    const asked: string[] = [];
    main(
      entry,
      (command) => {
        if (command[2]?.endsWith('/attempts/1/jobs')) asked.push(command.at(-1) ?? '');
        return answer(command);
      },
      now,
    );
    expect(asked).toHaveLength(1);
    const columns = (asked[0] ?? '').split(String.raw`\t`).slice(2);
    expect(columns.map((column) => /\.name == "([^"]+)"/.exec(column)?.[1])).toEqual([
      REUSED_STEP,
      MEASURING_STEP,
      UNCHANGED_STEP,
      SERVER_ONLY_STEP,
      UNJUDGED_STEP,
    ]);
  });

  test('is run when its tree is not the pull request’s: main moved, or another entry is under it', () => {
    expect(verdict(proved({ answers: { 'git/commits/H': 'treeOther' } }))).toBe(RUN_ALL);
  });

  test('is run when the pull request’s head is not built on the entry’s base: its run tested another merge', () => {
    for (const status of ['diverged', 'behind', 'identical', '']) {
      expect(verdict(proved({ answers: { 'compare/B...H': status } })), status).toBe(RUN_ALL);
    }
  });

  test('is run for a pull request from a fork, whichever of the two records says so', () => {
    expect(verdict(proved({ pull: { repository: 'evil/r' } }))).toBe(RUN_ALL);
    expect(verdict(proved({ run: { repository: 'evil/r' } }))).toBe(RUN_ALL);
  });

  test('is run when the run belongs to another pull request, to two, or to none', () => {
    for (const pulls of [
      [{ number: 8, base: 'main' }],
      [
        { number: 7, base: 'main' },
        { number: 8, base: 'main' },
      ],
      [],
    ]) {
      expect(verdict(proved({ run: { pulls } })), JSON.stringify(pulls)).toBe(RUN_ALL);
    }
  });

  test('is run when the pull request was, or may have been, run against another branch than main', () => {
    expect(verdict(proved({ pull: { base: 'feat/below' } }))).toBe(RUN_ALL);
    expect(verdict(proved({ run: { pulls: [{ number: 7, base: 'feat/below' }] } }))).toBe(RUN_ALL);
    // Retargeted since the run began: what the run merged with is not what the pull request says now.
    expect(verdict(proved({ answers: { 'issues/7/events': '2026-12-22T09:00:00Z' } }))).toBe(
      RUN_ALL,
    );
    expect(verdict(proved({ answers: { 'issues/7/events': 'not a date' } }))).toBe(RUN_ALL);
    // Retargeted before it began, the run was against main already.
    expect(verdict(proved({ answers: { 'issues/7/events': '2026-12-22T08:59:59Z' } }))).toBe(
      PROVED,
    );
  });

  test('is run when the run was run again: green after red is a tree that answered both ways', () => {
    expect(verdict(proved({ run: { attempt: 2 } }))).toBe(RUN_ALL);
  });

  test('is run when another commit of the branch had the same tree and did not end green the first time', () => {
    // An amend without a change, or a revert to what was there: a new commit whose run is a first attempt again.
    for (const other of [
      { conclusion: 'failure' },
      { conclusion: 'cancelled' },
      { conclusion: 'timed_out' },
      { conclusion: null },
      { status: 'in_progress', conclusion: null },
      { attempt: 2 },
    ]) {
      const answers = proved({ answers: branchRuns([{ tree: 'treeOther' }, other]) });
      expect(verdict(answers), JSON.stringify(other)).toBe(RUN_ALL);
    }
    // The same tree, green the first time as well, or another tree that was red, says nothing against it.
    expect(verdict(proved({ answers: branchRuns([{}]) }))).toBe(PROVED);
    const red = { tree: 'treeOther', conclusion: 'failure' };
    expect(verdict(proved({ answers: branchRuns([red]) }))).toBe(PROVED);
  });

  test('is not refused for how its own run ended: its jobs say that, and a red WebKit leg reddens the run', () => {
    const answers = { [BRANCH_RUNS]: `1\n${JSON.stringify({ ...own, conclusion: 'failure' })}` };
    expect(verdict(proved({ answers }))).toBe(PROVED);
  });

  test('is run when the runs of the branch are not all listed, or one does not say its tree', () => {
    for (const total of ['3', '0', '', 'null']) {
      expect(verdict(proved({ answers: branchRuns([{}], total) })), total).toBe(RUN_ALL);
    }
    expect(verdict(proved({ answers: branchRuns([{ tree: null }]) }))).toBe(RUN_ALL);
    // The run that would stand for the entry is not among them: the list is of something else.
    const other = JSON.stringify({ ...own, id: 98 });
    expect(verdict(proved({ answers: { [BRANCH_RUNS]: `1\n${other}` } }))).toBe(RUN_ALL);
    expect(verdict(proved({ answers: { [BRANCH_RUNS]: '0' } }))).toBe(RUN_ALL);
  });

  test('is run when the head was run twice, or a run of it has not finished, or there is none', () => {
    const key = 'workflows/ci.yml/runs?head_sha=H&event=pull_request';
    const line = JSON.stringify(ciRun);
    expect(verdict(proved({ answers: { [key]: `${line}\n${line.replace('99', '98')}` } }))).toBe(
      RUN_ALL,
    );
    expect(verdict(proved({ run: { status: 'in_progress' } }))).toBe(RUN_ALL);
    expect(verdict(proved({ answers: { [key]: '' } }))).toBe(RUN_ALL);
  });

  test('is run when the run began in another ISO week, or at no time that can be read', () => {
    expect(verdict(proved({ run: { created_at: '2026-12-20T23:59:59Z' } }))).toBe(RUN_ALL);
    expect(verdict(proved({ run: { created_at: '2026-12-21T00:00:00Z' } }))).toBe(PROVED);
    expect(verdict(proved({ run: { created_at: 'yesterday' } }))).toBe(RUN_ALL);
  });

  test('is run when any job it would leave out was skipped, cancelled, failed or is not there', () => {
    for (const job of [
      'verify',
      'static',
      'schema',
      'schema-area (web)',
      'browser (chromium-dark, suite)',
      'browser (chromium-dark, measurements)',
      'module-suites (none)',
      'api-measurements',
      'cohort-measurements',
    ]) {
      for (const outcome of ['skipped', 'cancelled', 'failure', 'null']) {
        const jobs = JOBS.map((line) =>
          line.startsWith(`${job}\t`) ? `${job}\t${outcome}` : line,
        );
        expect(jobs, job).not.toEqual(JOBS);
        expect(verdict(proved({ jobs })), `${job} ${outcome}`).toBe(RUN_ALL);
      }
    }
    for (const family of ['verify', 'schema-area', 'browser', 'api-measurements']) {
      const jobs = JOBS.filter((line) => !line.startsWith(family));
      expect(verdict(proved({ jobs })), family).toBe(RUN_ALL);
    }
  });

  test('is run when a job of the run only reused a proof: the pull request’s code may have written it', () => {
    const jobs = JOBS.map((line) =>
      line.startsWith('schema-area (web)') ? `${line}\ttrue` : line,
    );
    expect(verdict(proved({ jobs }))).toBe(RUN_ALL);
  });

  test('is run when the list of jobs is not the whole of it: a leg not listed may be the red one', () => {
    const count = 'runs/99/attempts/1/jobs?per_page=1';
    for (const said of [String(JOBS.length + 1), '0', '']) {
      expect(verdict(proved({ answers: { [count]: said } })), said).toBe(RUN_ALL);
    }
  });

  test('is run when GitHub does not answer any one of the questions, and never throws', () => {
    for (const key of Object.keys(proved())) {
      // Without the count, its path is answered by the list: a number of jobs that is no number.
      expect(verdict(without(proved(), key)), key).toBe(RUN_ALL);
    }
    expect(verdict(proved({ answers: { 'pulls/7': 'null' } }))).toBe(RUN_ALL);
    expect(verdict(proved({ answers: { 'pulls/7': '<html>' } }))).toBe(RUN_ALL);
  });

  test('is run when the branch is not one the queue makes for a pull request into main', () => {
    for (const name of [
      '',
      'main',
      'gh-readonly-queue/release/pr-7-' + 'b'.repeat(40),
      'gh-readonly-queue/main/pr-7',
      `x/${branch}`,
      `${branch}/x`,
    ]) {
      expect(verdict(proved(), { BRANCH: name }), name).toBe(RUN_ALL);
    }
  });

  test('is run when the switch is off, and then nothing is asked about the pull request', () => {
    const asked: string[] = [];
    const answers = github(proved());
    const lines = main(
      { ...entry, REUSE: 'off' },
      (command) => {
        asked.push(command[2] ?? '');
        return answers(command);
      },
      now,
    );
    expect(lines).toBe(RUN_ALL);
    expect(asked.filter((path) => path.includes('pulls/7'))).toEqual([]);
  });

  test('is only light when it is light: the light suite is its proof, not the pull request’s run', () => {
    const answers = { 'head_sha=B&event=push': '1', 'compare/B...Q': DOC_FILE, ...proved() };
    expect(verdict(answers)).toBe('light=true\nreuse=false\nmeasured=false');
  });

  test('says in the log which run stands for it, or why it is run', () => {
    expect(pullRequestProof(entry, github(proved()), now)).toEqual({ run: '99' });
    expect(pullRequestProof(entry, github(proved({ run: { attempt: 2 } })), now)).toEqual({
      refused: 'its run 99 was run again: attempt 2',
    });
  });

  test('is proof for the push that follows it, though the queue’s own run left the heavy jobs out', () => {
    const queueRun = [
      'static\tskipped',
      'schema\tskipped',
      'browser\tskipped',
      'module-suites\tskipped',
      'light-suite\tskipped',
      'verify\tsuccess',
    ].join('\n');
    const answers = {
      'head_sha=Q&event=merge_group': '88',
      'runs/88/jobs': queueRun,
      'git/commits/Q': 'treeQ',
      'commits/Q/pulls': '7 H B',
      'git/commits/H': 'treeQ',
      'head_sha=H': '99',
      'runs/99/jobs': FULL,
    };
    expect(reuses('o/r', 'Q', github(answers))).toBe(true);
    // The queue's green alone is not: with the pull request's run gone, main runs everything.
    expect(reuses('o/r', 'Q', github({ ...answers, 'head_sha=H': '' }))).toBe(false);
  });
});
