/** What the weekly run of the mutations says of itself (`mutation-report-run.ts`), and what its workflow does with it. */
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verdictLine, type Mutation, type Outcome } from './mutate';
import { partsOf, weeklyReport, type Part } from './mutation-report-run';

const entry = (id: string): Mutation => ({
  id,
  why: 'a guard is gone',
  file: 'scripts/a.ts',
  find: 'a',
  replace: 'b',
  tests: ['scripts/a.test.ts'],
});
const AREAS = {
  core: [entry('core-one'), entry('core-two')],
  web: [entry('web-one'), entry('web-two'), entry('web-three')],
};
const RUN = 'https://example.test/runs/7';

/** A line as a job's log has it: behind the time. */
const logged = (...lines: readonly string[]): string =>
  lines.map((line) => `2026-12-27T03:31:07.1234567Z ${line}\n`).join('');
const begun = (id: string): string => `testing ${id}`;
const said = (id: string, outcome: Outcome, detail = 'why'): string =>
  verdictLine({ id, outcome, detail });

const part = (over: Partial<Part> & Pick<Part, 'index' | 'entries'>): Part => ({
  conclusion: 'success',
  url: `${RUN}/job/${String(over.index)}`,
  log: logged(...over.entries.flatMap((id) => [begun(id), said(id, 'caught')])),
  ...over,
});
const core = part({ index: 1, entries: ['core-one', 'core-two'] });
const web = part({ index: 2, entries: ['web-one', 'web-two', 'web-three'] });

describe('the weekly report', () => {
  test('is clean when every entry of every part was tried and caught, or is declared equivalent', () => {
    const { clean, body } = weeklyReport(
      [core, { ...web, log: `${web.log ?? ''}${logged(said('web-two', 'equivalent'))}` }],
      AREAS,
      RUN,
    );
    expect(clean).toBe(true);
    expect(body).toContain('tried **5 of 5 entries**: 4 caught');
    expect(body).toContain('**0 not tried**');
    expect(body).not.toContain('###');
  });

  test('lists every entry that asks for mending, whatever it is called, and no caught one', () => {
    const { clean, body } = weeklyReport(
      [
        {
          ...core,
          conclusion: 'failure',
          log: logged(said('core-one', 'survived'), said('core-two', 'timed-out')),
        },
        {
          ...web,
          conclusion: 'failure',
          log: logged(
            said('web-one', 'stale'),
            said('web-two', 'out-of-memory'),
            said('web-three', 'caught'),
          ),
        },
      ],
      AREAS,
      RUN,
    );
    expect(clean).toBe(false);
    for (const line of [
      'survived   core-one — why',
      'timed-out  core-two — why',
      'stale      web-one — why',
      'out-of-memory web-two — why',
    ])
      expect(body).toContain(line);
    expect(body).not.toContain('web-three');
    expect(body).toContain('tried **5 of 5 entries**');
  });

  test('a part whose machine was lost: what it had found stands, what it had not is untried, and its last entry is named', () => {
    const { clean, body } = weeklyReport(
      [
        core,
        {
          ...web,
          conclusion: 'failure',
          log: logged(
            begun('web-one'),
            said('web-one', 'survived'),
            begun('web-two'),
            '##[error]The runner has received a shutdown signal.',
          ),
        },
      ],
      AREAS,
      RUN,
    );
    expect(clean).toBe(false);
    expect(body).toContain('tried **3 of 5 entries**: 2 caught, 1 survived');
    expect(body).toContain('**2 not tried**');
    expect(body).toContain('survived   web-one — why');
    expect(body).toContain(
      `- [part 2](${RUN}/job/2): 1 of 3 have a verdict; the last it began is \`web-two\``,
    );
    expect(body).toContain('- `web`: 2 of 3: web-two, web-three');
    expect(body).toContain('gh workflow run mutations.yml -f areas=web`');
    expect(body.split('\n')[0]).toStartWith('**Türkçe:**');
    expect(body.split('\n')[0]).toContain('5 kaydın 3 tanesi denendi, 2 tanesi denenmedi');
  });

  test('a part whose log cannot be read counts for nothing, though it ended well', () => {
    const { clean, body } = weeklyReport([core, { ...web, log: undefined }], AREAS, RUN);
    expect(clean).toBe(false);
    expect(body).toContain('tried **2 of 5 entries**: 2 caught');
    expect(body).toContain('0 of 3 have a verdict; its log could not be read');
    expect(body).toContain('- `web`: all 3');
  });

  test('a test that falls without a mutation is named once, with how many entries it kept from being tried', () => {
    const why = 'scripts/a.test.ts fails before any mutation';
    const { clean, body } = weeklyReport(
      [
        core,
        {
          ...web,
          conclusion: 'failure',
          log: logged(
            said('web-one', 'untried', why),
            said('web-two', 'untried', why),
            said('web-three', 'caught'),
          ),
        },
      ],
      AREAS,
      RUN,
    );
    expect(clean).toBe(false);
    expect(body).toContain('tried **3 of 5 entries**: 3 caught');
    expect(body).toContain(`- ${why}: 2 entries not tried`);
    expect(body).not.toContain('Parts that broke off');
    expect(body).not.toContain('To mend');
  });

  test('a part that ended red with every entry in order is not passed over', () => {
    const { clean, body } = weeklyReport([core, { ...web, conclusion: 'cancelled' }], AREAS, RUN);
    expect(clean).toBe(false);
    expect(body).toContain(`- [part 2](${RUN}/job/2): cancelled`);
  });

  test('a verdict on another part’s entry, or of a word that is none, is not taken for one of its own', () => {
    const { body } = weeklyReport(
      [
        { ...core, log: logged(said('web-one', 'caught'), 'caught nothing', 'passed core-one') },
        web,
      ],
      AREAS,
      RUN,
    );
    expect(body).toContain('- `core`: all 2');
  });

  test('stays under what GitHub takes for an issue, and says that it was cut', () => {
    const many = Array.from({ length: 4000 }, (_, at) =>
      entry(`an-entry-of-a-long-name-${String(at)}`),
    );
    const { body } = weeklyReport(
      [part({ index: 1, entries: many.slice(1).map((m) => m.id), log: undefined })],
      { many },
      RUN,
    );
    expect(body.length).toBeLessThan(65_536);
    expect(body).toEndWith('and more: the list is too long for an issue\n');
  });
});

describe('the parts of a run', () => {
  const job = (id: number, name: string, conclusion: string | null = 'success'): unknown => ({
    id,
    name,
    conclusion,
    html_url: `${RUN}/job/${String(id)}`,
  });

  test('are its shard jobs in their order, each owing what the run gave it', async () => {
    const parts = await partsOf(
      { jobs: [job(12, 'shard (2)', 'failure'), job(11, 'shard (1)'), job(13, 'report', null)] },
      AREAS,
      (id) => Promise.resolve(id === 11 ? 'its log' : undefined),
    );
    expect(parts).toEqual([
      {
        index: 1,
        conclusion: 'success',
        url: `${RUN}/job/11`,
        entries: ['web-one', 'web-two', 'web-three'],
        log: 'its log',
      },
      {
        index: 2,
        conclusion: 'failure',
        url: `${RUN}/job/12`,
        entries: ['core-one', 'core-two'],
        log: undefined,
      },
    ]);
  });

  test('are never none: a run without them would report on nothing and be clean', async () => {
    const failure = await partsOf({ jobs: [job(1, 'shard')] }, AREAS, () =>
      Promise.resolve(undefined),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(String(failure)).toContain('no job named');
  });
});

describe('the workflow', () => {
  const workflow = Bun.YAML.parse(
    readFileSync(join(import.meta.dir, '../.github/workflows/mutations.yml'), 'utf8'),
  ) as {
    readonly jobs: Readonly<
      Record<
        string,
        { readonly steps: readonly { readonly name?: string; readonly run?: string }[] }
      >
    >;
  };
  const scriptOf = (job: string, holds: string): string => {
    const found = workflow.jobs[job]?.steps.find((step) => step.run?.includes(holds))?.run;
    if (found === undefined) throw new Error(`no step of ${job} runs ${holds}`);
    return found;
  };

  const directory = mkdtempSync(join(tmpdir(), 'purlay-mutation-report-'));
  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });
  const stub = (name: string, body: string): void => {
    writeFileSync(join(directory, name), `#!/bin/sh\necho "${name} $*" >> calls\n${body}\n`, {
      mode: 0o755,
    });
  };

  /** Runs the step that reports as GitHub's shell does, with `bun` and `gh` standing in. */
  const reported = (
    report: { readonly body: string; readonly exit: number },
    { areas = '', open = '' }: { readonly areas?: string; readonly open?: string } = {},
  ): { readonly code: number; readonly calls: readonly string[]; readonly summary: string } => {
    for (const left of ['calls', 'body.md', 'summary'])
      rmSync(join(directory, left), { force: true });
    writeFileSync(join(directory, 'report'), report.body);
    stub('bun', `case "$2" in *mutation-report.ts) cat report; exit ${String(report.exit)};; esac`);
    stub('gh', `[ "$2" != list ] || echo "${open}"`);
    const { exitCode } = Bun.spawnSync(
      ['bash', '-e', '-c', scriptOf('report', 'mutation-report.ts')],
      {
        cwd: directory,
        env: {
          PATH: `${directory}:${process.env['PATH'] ?? ''}`,
          AREAS: areas,
          TITLE: 'the title',
          RUN_URL: RUN,
          GITHUB_RUN_ID: '7',
          GITHUB_REPOSITORY: 'a/b',
          GITHUB_STEP_SUMMARY: join(directory, 'summary'),
        },
        stdout: 'ignore',
        stderr: 'ignore',
      },
    );
    const read = (name: string): string =>
      existsSync(join(directory, name)) ? readFileSync(join(directory, name), 'utf8') : '';
    return {
      code: exitCode ?? -1,
      calls: read('calls').trim().split('\n'),
      summary: read('summary'),
    };
  };

  test('a report that is not clean ends red and stands in the issue, the open one or a new one', () => {
    const open = reported({ body: 'to mend\n', exit: 1 }, { open: '1662' });
    expect(open.code).toBe(1);
    expect(open.summary).toBe('to mend\n');
    expect(open.calls.at(-1)).toBe('gh issue edit 1662 --repo a/b --body-file body.md');
    const none = reported({ body: 'to mend\n', exit: 1 });
    expect(none.code).toBe(1);
    expect(none.calls.at(-1)).toStartWith('bun run scripts/file-issue.ts the title body.md');
  });

  test('a clean one closes the issue, if one is open', () => {
    const open = reported({ body: 'all of them\n', exit: 0 }, { open: '1662' });
    expect(open.code).toBe(0);
    expect(open.calls.at(-1)).toStartWith('gh issue close 1662');
    const none = reported({ body: 'all of them\n', exit: 0 });
    expect(none.code).toBe(0);
    expect(none.calls.some((call) => call.startsWith('gh issue close'))).toBe(false);
  });

  test('a report that could not be made ends red and says so', () => {
    const { code, summary } = reported({ body: '', exit: 1 }, { open: '1662' });
    expect(code).toBe(1);
    expect(summary).toContain('its report could not be made');
  });

  test('a run of some areas says what it found and leaves the issue, which is of the whole list', () => {
    for (const exit of [0, 1]) {
      const { code, calls, summary } = reported({ body: 'some\n', exit }, { areas: 'core,web' });
      expect(code).toBe(exit);
      expect(calls).toEqual(['bun run scripts/mutation-report.ts 7 core,web']);
      expect(summary).toBe('some\n');
    }
  });

  test('a part is given the areas asked for, and none when the whole list is meant', () => {
    const tried = (areas: string): string => {
      stub('bun', '');
      rmSync(join(directory, 'calls'), { force: true });
      const script = scriptOf('shard', 'run mutate').replaceAll(/\$\{\{[^}]*\}\}/g, '1');
      Bun.spawnSync(['bash', '-e', '-c', script], {
        cwd: directory,
        env: { PATH: `${directory}:${process.env['PATH'] ?? ''}`, AREAS: areas },
      });
      return readFileSync(join(directory, 'calls'), 'utf8').trim();
    };
    expect(tried('')).toBe('bun run mutate --shard=1/1');
    expect(tried('core,web')).toBe('bun run mutate --area=core,web --shard=1/1');
  });
});
