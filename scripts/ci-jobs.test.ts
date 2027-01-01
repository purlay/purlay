/**
 * Every job that runs in the merge queue or for a push to main, and what keeps it from doing again what a run before it
 * did (D-486). The queue moves main to the commit it tested, so a job on both does its work twice unless something
 * stops it; the code scan did for months, and no check said so. A job that is not listed here fails.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const WORKFLOWS = join(import.meta.dir, '../.github/workflows');

interface Job {
  readonly if?: string;
  readonly steps?: readonly { readonly if?: string }[];
}
interface Workflow {
  readonly on: Readonly<Record<string, unknown>>;
  readonly jobs: Readonly<Record<string, Job>>;
}

/** The queue, a push, and what a push's own runs start: `deploy` by an event, `release-image` by a call. */
const AFTER_A_PULL_REQUEST = ['merge_group', 'push', 'workflow_run', 'workflow_call'];

/** Either the condition that stops a repeat, on the job or on steps of it, or why the job runs every time. */
type Once = { readonly job: string } | { readonly step: string } | { readonly everyTime: string };

const REUSED = "needs.scope.outputs.reuse != 'true'";
const SETTLED = "needs.scope.outputs.settled != 'true'";
const MEASURED = "needs.scope.outputs.measured != 'true'";
const RELEVANT = "steps.changes.outputs.relevant == 'true'";

const JOBS: Readonly<Record<string, Once>> = {
  'ci.yml scope': { everyTime: 'it is what finds the earlier run, in seconds' },
  'ci.yml changes': { everyTime: 'it lists what the other jobs have to run, in under a minute' },
  'ci.yml static': { job: REUSED },
  'ci.yml modules': { job: SETTLED },
  'ci.yml module-suites': { job: REUSED },
  'ci.yml cohort-measurements': { job: MEASURED },
  'ci.yml mutations-changed': { job: SETTLED },
  'ci.yml browser': { job: MEASURED },
  'ci.yml webkit': { job: REUSED },
  'ci.yml schema-area': { job: REUSED },
  'ci.yml schema': { job: REUSED },
  // `scope` never says it of a push, and of a queue entry only when it says nothing else can stand for it.
  'ci.yml light-suite': { job: "needs.scope.outputs.light == 'true'" },
  'ci.yml api-measurements': { job: MEASURED },
  'ci.yml promote-browser': { job: "needs.scope.outputs.promote != ''" },
  'ci.yml promote-latency': { job: "needs.scope.outputs.promote != ''" },
  'ci.yml verify': { everyTime: 'it is the verdict on this run’s own jobs, in seconds' },
  'ci.yml documents': { everyTime: 'it judges the commit against its base, in under a minute' },
  'image.yml build': { step: RELEVANT },
  'image.yml publish': {
    everyTime: 'only main publishes, and what it publishes is the image it built and tested itself',
  },
  'licences.yml licences': { everyTime: 'seconds: finding an earlier run would take as long' },
  'supply-chain.yml audit': {
    everyTime: 'the answer is the advisories of the moment and not of the commit, in seconds',
  },
  'codeql.yml analyze': { step: "steps.published.outcome != 'success'" },
  'restore-rehearsal.yml rehearse': { step: RELEVANT },
  'browser-image.yml mirror': {
    everyTime: 'only a push that moves a pin starts it, and an image already copied is left alone',
  },
  'browser-image.yml databases': {
    everyTime: 'only a push that moves a pin starts it, and an image already copied is left alone',
  },
  // Started twice a push, by `ci` and by `image`: the first finds the other still running and goes no further.
  'deploy.yml gate': { everyTime: 'it is what finds whether both runs are over, in seconds' },
  'deploy.yml release': { job: "needs.gate.outputs.ready == 'true'" },
  'deploy.yml image': { job: "needs.release.outputs.published != ''" },
  'release-image.yml tag': { everyTime: 'only `deploy image` calls it, once a release' },
};

const load = (file: string): Workflow => {
  const workflow = Bun.YAML.parse(readFileSync(join(WORKFLOWS, file), 'utf8')) as Workflow;
  // `on: push` and `on: [push]` are allowed too, and read here as a workflow nothing starts.
  if (typeof workflow.on !== 'object' || Array.isArray(workflow.on)) {
    throw new Error(`${file}: write \`on:\` with one event a line, the only form this test reads`);
  }
  return workflow;
};

const found = new Map<string, Job>(
  readdirSync(WORKFLOWS)
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) => {
      const { on, jobs } = load(file);
      return AFTER_A_PULL_REQUEST.some((event) => event in on)
        ? Object.entries(jobs).map(([name, job]) => [`${file} ${name}`, job] as const)
        : [];
    }),
);

describe('no job does again what a run before it did', () => {
  test('every job of the queue and of a push is listed here, and no other', () => {
    expect(
      [...found.keys()].filter((name) => !(name in JOBS)),
      'Add the job to JOBS in this file, with the condition that skips it when an earlier run did its work, or `everyTime` and why it must repeat.',
    ).toEqual([]);
    expect(
      Object.keys(JOBS).filter((name) => !found.has(name)),
      'Take the job out of JOBS in this file: no workflow of the queue or of a push has it any more.',
    ).toEqual([]);
  });

  test.each(Object.entries(JOBS))('%s keeps what stops its repeat', (name, once) => {
    const job = found.get(name);
    const lost =
      'The condition that skips this job when an earlier run did its work is gone: put it back, or say in JOBS what stops the repeat now.';
    if ('job' in once) expect(job?.if, lost).toContain(once.job);
    else if ('step' in once) {
      expect(
        job?.steps?.filter((step) => step.if === once.step),
        lost,
      ).not.toEqual([]);
    } else expect(once.everyTime).not.toBe('');
  });

  test('the push a release-image run would start on is gone: only the call and the hand start it', () => {
    expect(Object.keys(load('release-image.yml').on)).toEqual([
      'workflow_call',
      'workflow_dispatch',
    ]);
  });
});

describe('the artifacts a run keeps', () => {
  interface Upload {
    readonly uses?: string;
    readonly with?: { readonly name?: string; readonly overwrite?: boolean };
  }

  // A run keeps one artifact per name: a rerun of failed jobs cannot add the same name again, and what reads it later
  // gets the first attempt's (#1704).
  test('are each replaced by a rerun of their job', () => {
    const uploads = readdirSync(WORKFLOWS).flatMap((file) =>
      Object.values(
        (
          Bun.YAML.parse(readFileSync(join(WORKFLOWS, file), 'utf8')) as {
            jobs: Record<string, { steps?: readonly Upload[] }>;
          }
        ).jobs,
      ).flatMap((job) =>
        (job.steps ?? [])
          .filter((step) => step.uses?.startsWith('actions/upload-artifact@'))
          .map((step) => ({ file, name: step.with?.name, overwrite: step.with?.overwrite })),
      ),
    );
    expect(uploads.map((upload) => upload.name)).toContain('area-${{ matrix.area }}');
    expect(uploads.filter((upload) => upload.overwrite !== true)).toEqual([]);
  });
});
