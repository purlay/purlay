/**
 * The code scan runs once a commit (D-486): main's push publishes the analysis the merge queue made of that very commit,
 * and analyses only when there is none to be sure of. The step that looks for it is run here, with `gh` replaced.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Step {
  readonly id?: string;
  readonly name?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Readonly<Record<string, string>>;
  readonly 'continue-on-error'?: boolean;
}

const { jobs } = Bun.YAML.parse(
  readFileSync(join(import.meta.dir, '../.github/workflows/codeql.yml'), 'utf8'),
) as { jobs: Record<string, { steps: readonly Step[] }> };
const steps = jobs['analyze']?.steps ?? [];
const only = (matches: (step: Step) => boolean): Step => {
  const [step, ...more] = steps.filter(matches);
  if (step === undefined || more.length > 0) throw new Error('not exactly one such step');
  return step;
};
const using = (action: string): Step =>
  only((step) => step.uses?.startsWith(`github/codeql-action/${action}@`) === true);

const queue = only((step) => step.id === 'queue');
const published = only((step) => step.id === 'published');

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The step with a GitHub that lists `listed`, and gives the file or fails to partway. */
const look = (
  listed: string,
  answers: { readonly api?: number; readonly download?: number } = {},
): { code: number; output: string; kept: boolean; asked: string } => {
  const folder = mkdtempSync(join(tmpdir(), 'codeql-'));
  folders.push(folder);
  mkdirSync(join(folder, 'bin'));
  writeFileSync(
    join(folder, 'bin/gh'),
    `#!/usr/bin/env bash
echo "$*" >> asked
if [ "$1" = api ]; then echo "$LISTED"; exit "$API"; fi
mkdir -p sarif-results && echo '{}' > sarif-results/javascript.sarif
exit "$DOWNLOAD"
`,
  );
  chmodSync(join(folder, 'bin/gh'), 0o755);
  writeFileSync(join(folder, 'output'), '');
  const done = Bun.spawnSync(['bash', '-e', '-c', queue.run ?? ''], {
    cwd: folder,
    env: {
      PATH: `${join(folder, 'bin')}:${process.env['PATH'] ?? ''}`,
      LISTED: listed,
      API: String(answers.api ?? 0),
      DOWNLOAD: String(answers.download ?? 0),
      REPOSITORY: 'acme/purlay',
      COMMIT: 'c'.repeat(40),
      GITHUB_OUTPUT: 'output',
    },
  });
  return {
    code: done.exitCode ?? -1,
    output: readFileSync(join(folder, 'output'), 'utf8').trim(),
    kept: existsSync(join(folder, 'sarif-results/javascript.sarif')),
    asked: readFileSync(join(folder, 'asked'), 'utf8'),
  };
};

describe('main takes the queue’s analysis of the same commit', () => {
  test('a run of the queue on this commit that succeeded gives its file', () => {
    const { code, output, kept, asked } = look('42');
    expect({ code, output, kept }).toEqual({ code: 0, output: 'found=true', kept: true });
    expect(asked).toContain(
      `repos/acme/purlay/actions/workflows/codeql.yml/runs?head_sha=${'c'.repeat(40)}&event=merge_group&status=success`,
    );
    expect(asked).toContain('run download 42 --repo acme/purlay --name codeql-sarif');
  });

  test.each([
    ['no such run', '', {}],
    ['a GitHub that cannot be asked', '', { api: 1 }],
    ['an error where the run would be', 'HTTP 502', { api: 1 }],
    ['a file that did not come whole', '42', { download: 1 }],
  ])('%s: nothing is taken, nothing is left behind, and the job goes on', (_, listed, answers) => {
    expect(look(listed, answers)).toMatchObject({ code: 0, output: '', kept: false });
  });

  test('only a push looks, and the switch that turns reuse off turns this off', () => {
    expect(queue.if).toBe("github.event_name == 'push' && vars.CI_PROOF_REUSE != 'off'");
  });

  test('it is filed where main’s own analysis goes, and a refusal of it is analysed for', () => {
    expect(published.uses).toStartWith('github/codeql-action/upload-sarif@');
    expect(published.if).toBe("steps.queue.outputs.found == 'true'");
    expect(published.with?.['category']).toBe(using('analyze').with?.['category'] ?? 'none');
    expect(published['continue-on-error']).toBe(true);
    for (const action of ['init', 'analyze']) {
      expect(using(action).if).toBe("steps.published.outcome != 'success'");
    }
  });

  test('whichever way it came, the file is kept and must hold no result', () => {
    const kept = only((step) => step.uses?.startsWith('actions/upload-artifact@') === true);
    expect(kept.with).toMatchObject({ name: 'codeql-sarif', path: 'sarif-results' });
    expect(only((step) => step.name === 'the analysis found nothing').if).toBeUndefined();
  });

  test('the queue publishes nothing: its branch may be gone before the upload', () => {
    expect(using('analyze').with?.['upload']).toStartWith(
      "${{ github.event_name != 'merge_group' && ",
    );
  });
});
