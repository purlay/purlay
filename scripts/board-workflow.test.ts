/** The board workflow keeps a token that can write the board: what it runs and when is held here. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAILY_JOBS } from './board-alarm-run';

const text = readFileSync(join(import.meta.dir, '../.github/workflows/board.yml'), 'utf8');
const lines = text.split('\n');

/** The names directly under a top-level `key:` block, at the given indent. */
const keysUnder = (key: string, indent: number): string[] => {
  const start = lines.findIndex((line) => line === `${key}:`);
  expect(start, `no ${key}:`).toBeGreaterThan(-1);
  const found: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const match = new RegExp(`^ {${String(indent)}}([\\w-]+):`).exec(line);
    if (match?.[1] !== undefined) found.push(match[1]);
  }
  return found;
};

/** The text of one job, from its name to the next one or the end. */
const job = (name: string): string => {
  const start = text.indexOf(`\n  ${name}:\n`);
  expect(start, `no job ${name}`).toBeGreaterThan(-1);
  const rest = text.slice(start + 1);
  const next = /\n {2}[\w-]+:\n/.exec(rest);
  return next === null ? rest : rest.slice(0, next.index);
};

describe('board workflow', () => {
  test('started by hand, it does what the daily run does', () => {
    for (const name of ['stages', 'complete', 'milestones'])
      expect(job(name)).toContain(
        "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'",
      );
  });

  test('runs on issue and pull request events, once a day and by hand, and on nothing else', () => {
    expect(keysUnder('on', 2)).toEqual(['issues', 'pull_request', 'schedule', 'workflow_dispatch']);
  });

  test('watches the issue events that move a stage or change what an issue lacks, and no other', () => {
    const issues = text.slice(text.indexOf('  issues:'), text.indexOf('  pull_request:'));
    expect([...issues.matchAll(/^ {6}- (\w+)$/gm)].map((match) => match[1])).toEqual([
      'opened',
      'edited',
      'assigned',
      'unassigned',
      'closed',
      'reopened',
      'labeled',
      'unlabeled',
      'milestoned',
      'demilestoned',
      'typed',
      'untyped',
      'field_added',
      'field_removed',
    ]);
    expect(text).toContain('types: [opened, reopened, closed, ready_for_review, edited]');
  });

  test('a label, a priority or an edited text does not start a write of the whole board', () => {
    expect(job('stages')).toContain(
      `contains(fromJSON('["opened","assigned","unassigned","closed","reopened","typed","untyped"]'), github.event.action)`,
    );
  });

  test('every action is pinned to a commit, with its version in a comment', () => {
    const uses = lines.filter((line) => /^\s*- uses:|^\s*uses:/.test(line));
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d/);
  });

  test('the token reads by default, and each job may write issues and nothing else', () => {
    expect(text).toMatch(/\npermissions:\n {2}contents: read\n\n/);
    for (const name of ['stages', 'complete']) {
      expect(job(name)).toMatch(
        /timeout-minutes: 10\n {4}permissions:\n {6}contents: read\n {6}issues: write\n {6}pull-requests: read\n/,
      );
    }
    expect([...text.matchAll(/^ {6}([\w-]+): write$/gm)].map((match) => match[1])).toEqual([
      'issues',
      'issues',
      'issues',
      'issues',
    ]);
  });

  test('scripts run from the default branch, never from the pull request', () => {
    const checkouts = text.match(/uses: actions\/checkout@/g) ?? [];
    expect(text.split('ref: ${{ github.event.repository.default_branch }}')).toHaveLength(
      checkouts.length + 1,
    );
    expect(text.split('persist-credentials: false')).toHaveLength(checkouts.length + 1);
    expect(text).not.toContain('github.event.pull_request.head.sha');
    expect(text).not.toContain('github.head_ref');
  });

  test('the board is written only when the App is set up, with a token made for the run', () => {
    expect(text.match(/if: env\.HAS_BOARD_APP == 'true'/g)).toHaveLength(2);
    expect(text).toContain(' BOARD_TOKEN: ${{ steps.board.outputs.token }}');
  });

  test("the App's token may write the projects and read issues, whatever the App itself may do", () => {
    expect(text.match(/permission-[\w-]+: \w+/g)).toEqual([
      'permission-issues: read',
      'permission-organization-projects: write',
    ]);
  });

  test("the App's token is not the one the issues are read with", () => {
    for (const line of lines.filter((l) => l.includes('GH_TOKEN:')))
      expect(line.trim()).toBe('GH_TOKEN: ${{ github.token }}');
    const calls = readFileSync(join(import.meta.dir, 'board-github.ts'), 'utf8');
    const touchesTheBoard = calls
      .split(/(?=graphql\(|connection<)/)
      .filter((call) => /\$\{PROJECT_REF\}|ProjectV2Item\w*\(input/.test(call));
    expect(touchesTheBoard).toHaveLength(5);
    for (const call of touchesTheBoard) expect(call).toContain('boardEnv()');
  });

  test('the key is in the one step that asks for the token, not in the job or in an install', () => {
    expect(text.match(/\$\{\{ secrets\./g)).toHaveLength(2);
    expect(text).toContain("HAS_BOARD_APP: ${{ secrets.BOARD_APP_PRIVATE_KEY != '' }}");
    expect(text).toContain('          private-key: ${{ secrets.BOARD_APP_PRIVATE_KEY }}\n');
    expect(text).not.toContain('bun install');
  });

  test('a run that is given no secret, a fork’s or Dependabot’s, takes no turn from one that is', () => {
    const condition = job('stages').slice(0, job('stages').indexOf('concurrency:'));
    expect(condition).toContain(
      "(github.event_name == 'pull_request' && github.actor != 'dependabot[bot]' &&\n" +
        '       github.event.pull_request.head.repo.full_name == github.repository)',
    );
    expect(condition).toContain("github.event_name == 'schedule' ||");
  });

  test('every run of the stages gives the authors their issues, and neither step stops the other (#2368)', () => {
    const [before = '', step] = job('stages').split('- name: Give the issues that pull requests');
    expect(before).toContain('run: bun run queue -- --apply\n');
    expect(step).toContain('GH_TOKEN: ${{ github.token }}');
    expect(step).toContain('run: bun run board:authors\n');
    expect(step?.match(/\bif: .*/g)).toEqual(['if: ${{ !cancelled() }}']);
  });

  test('the alarm looks after every job of the daily run, also when one of them failed', () => {
    expect(job('alarm')).toContain(
      "always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' ||",
    );
    expect(job('alarm')).toContain(`needs: [${DAILY_JOBS.join(', ')}]\n`);
    expect(job('alarm')).toContain('      actions: read\n');
    expect(keysUnder('jobs', 2)).toEqual([...DAILY_JOBS, 'alarm']);
    // The alarm knows a job by the name GitHub shows, which is its key only while it has no other.
    for (const name of DAILY_JOBS) expect(job(name)).not.toMatch(/^ {4}name:/m);
  });

  test('an issue opened or closed looks too: only an event sees that GitHub starts no daily run', () => {
    expect(job('alarm')).toContain(
      `(github.event_name == 'issues' && contains(fromJSON('["opened","closed"]'), github.event.action))`,
    );
  });

  test('one alarm looks at a time, or two could both open the issue', () => {
    expect(job('alarm')).toContain('group: board-alarm\n      cancel-in-progress: false');
  });

  test('the labels are looked at also when the handover failed', () => {
    expect(job('milestones')).toMatch(
      /if: \$\{\{ !cancelled\(\) \}\}[\s\S]*run: bun run labels:sync\n/,
    );
  });

  test('a value reaches a script through the environment, and none is a line of shell', () => {
    expect(text).not.toContain('run: |');
    for (const line of lines.filter((l) => l.includes('inputs.')))
      expect(line.trim()).toBe('MOST_REPAIRS: ${{ inputs.most_repairs }}');
  });

  test('nothing of the issue or of the pull request but where it comes from reaches an expression', () => {
    expect(text).not.toContain('github.event.issue.');
    expect(text.match(/github\.event\.pull_request\.[\w.]+/g)).toEqual([
      'github.event.pull_request.head.repo.full_name',
    ]);
    for (const line of lines.filter((l) => /^\s*(- )?run: /.test(l)))
      expect(line).not.toContain('${{');
  });

  test('the board is written by one run at a time, and a run that is going finishes', () => {
    expect(job('stages')).toContain('group: board\n      cancel-in-progress: false');
  });

  describe('what an issue lacks', () => {
    test('is looked at when the issue changes and once a day, not when it is taken or closed', () => {
      expect(job('complete')).toContain("github.event_name == 'schedule'");
      expect(job('complete')).toContain(
        `!contains(fromJSON('["assigned","unassigned","closed"]'), github.event.action)`,
      );
    });

    test('is said by one run at a time, so an event and the daily run cannot both add the comment', () => {
      expect(job('complete')).toContain('group: issue-complete\n      cancel-in-progress: false');
    });

    test('is asked of every open issue, so a run dropped while it waited is made good by the next', () => {
      expect(job('complete')).toMatch(/run: bun run issues:check -- --comment\n/);
    });

    test("is said with the workflow's own token", () => {
      expect(job('complete')).toContain('GH_TOKEN: ${{ github.token }}');
      expect(job('complete')).not.toContain('secrets.');
    });
  });

  test('released versions hand over and close one run at a time, with nothing but the own token', () => {
    // A group of its own: in another job's, an event's run would take the place of the day's handover.
    expect(job('milestones')).toContain(
      'group: released-versions\n      cancel-in-progress: false',
    );
    expect(text.match(/group: released-versions\n/g)).toHaveLength(1);
    expect(job('milestones')).toContain('GH_TOKEN: ${{ github.token }}');
    expect(job('milestones')).not.toContain('secrets.');
    expect(job('milestones')).toContain('run: bun run release:milestone\n');
  });

  test('the flaky tests are looked at also when the handover failed (D-46)', () => {
    expect(job('milestones')).toMatch(
      /if: \$\{\{ !cancelled\(\) \}\}\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {10}MOST_REPAIRS: .*\n {8}run: bun run flaky:check -- --comment\n/,
    );
  });
});
