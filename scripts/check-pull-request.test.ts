/**
 * The pull-request rules, refusing and accepting (#126).
 */
import { describe, expect, test } from 'bun:test';
import {
  addedRuntimeDependencies,
  FAILURE_MODES,
  judge,
  linkedIssues,
  type ChangedFile,
  type PullRequest,
  unansweredFailureModes,
} from './check-pull-request';

const file = (path: string, lines: number): ChangedFile => ({
  path,
  additions: lines,
  deletions: 0,
});

/** A section that answers every category, as an author fills the template in. */
const answered = [
  '## Failure modes',
  '',
  ...FAILURE_MODES.map((mode) => `- **${mode}:** covered by x.test.ts`),
].join('\n');

const aPull = (overrides: Partial<PullRequest> = {}): PullRequest => ({
  body: `Closes #1.\n\n${answered}`,
  author: 'someone',
  labels: [],
  files: [file('apps/api/src/platform/clock.ts', 10)],
  subjects: ['fix(api): read the clock once'],
  addedDependencies: [],
  ...overrides,
});

const labelled = (entries: Record<number, string[]>): Map<number, string[]> =>
  new Map(Object.entries(entries).map(([issue, labels]) => [Number(issue), labels]));

describe('a pull request names its task', () => {
  test('every closing keyword and "Part of" count, case aside, each issue once', () => {
    expect(
      linkedIssues('Closes #1, fixes #2. Resolved #3; part of #4 and Part Of #4. See #5.'),
    ).toEqual([1, 2, 3, 4]);
  });

  test.each([
    ['Fixes: #5', [5]],
    ['CLOSED : #5', [5]],
    ['closes purlay/purlay#5', [5]],
    ['resolves: Purlay/Purlay#5', [5]],
    ['resolves https://github.com/purlay/purlay/issues/5', [5]],
    ['fixes GH-5', [5]],
    // Another repository's number is none of ours: its labels would be asked of the wrong issue.
    ['closes purlay/purlay-apple#5', []],
    ['closes https://github.com/purlay/purlay-apple/issues/5', []],
    ['hotfix #5, prefixes #6', []],
  ])('every form GitHub links is read: %s', (body, numbers) => {
    expect(linkedIssues(body)).toEqual(numbers);
  });

  test('one that names none is refused', () => {
    expect(judge(aPull({ body: `Mentions #7 in passing.\n\n${answered}` }), labelled({}))).toEqual([
      expect.stringContaining('names no issue') as string,
    ]);
  });

  test('no author is excused, a bot included (D-219)', () => {
    expect(judge(aPull({ body: '', author: 'app/dependabot' }), labelled({}))).toContainEqual(
      expect.stringContaining('names no issue') as string,
    );
  });
});

describe('a pull request is as large as its task', () => {
  test('size is not a rule: a feature of thousands of lines passes where it names its task and touches its area', () => {
    const large = aPull({
      files: [file('apps/api/src/x.ts', 5_000), file('apps/api/src/y.ts', 5_000)],
    });
    expect(judge(large, labelled({ 1: ['api'] }))).toEqual([]);
  });
});

describe('a pull request touches what its task is about', () => {
  test('a web task touching the API is refused, naming the file', () => {
    const pull = aPull({ files: [file('apps/web/src/a.tsx', 5), file('apps/api/src/b.ts', 5)] });
    expect(judge(pull, labelled({ 1: ['web'] }))).toEqual([
      expect.stringContaining('apps/api/src/b.ts') as string,
    ]);
  });

  test('moved code takes the records that name it along: the mutations, the design exceptions, the size ceilings and the core’s imports', () => {
    const moved = [
      file('apps/web/src/a.tsx', 5),
      file('scripts/mutations/web.ts', 2),
      file('packages/tokens/exceptions.json', 2),
      file('scripts/size-ceilings.json', 2),
      file('scripts/core-imports-of-modules.json', 2),
    ];
    expect(judge(aPull({ files: moved }), labelled({ 1: ['web'] }))).toEqual([]);
  });

  test.each([
    'packages/tokens/src/colors.ts',
    'packages/tokens/src/exceptions.json',
    'scripts/run-mutations.ts',
    'scripts/size-ceilings.mjs',
    'scripts/web-fences.mjs',
    'scripts/queue.ts',
  ])('%s is no such record, and a web task that touches it is refused', (path) => {
    const pull = aPull({ files: [file('apps/web/src/a.tsx', 5), file(path, 2)] });
    expect(judge(pull, labelled({ 1: ['web'] }))).toEqual([
      expect.stringContaining(path) as string,
    ]);
  });

  test('the same change passes when it names the issue the other file serves', () => {
    const pull = aPull({
      body: `Closes #1. Part of #2.\n\n${answered}`,
      files: [file('apps/web/src/a.tsx', 5), file('apps/api/src/b.ts', 5)],
    });
    expect(judge(pull, labelled({ 1: ['web'], 2: ['api'] }))).toEqual([]);
  });

  test.each(['infra', 'ci', 'testing', 'security'])(
    'a cross-cutting task (%s) restricts nothing',
    (label) => {
      const pull = aPull({ files: [file('apps/web/src/a.tsx', 5), file('eslint.config.mjs', 5)] });
      expect(judge(pull, labelled({ 1: ['web', label] }))).toEqual([]);
    },
  );

  test('documents and tests are part of every task', () => {
    const pull = aPull({
      files: [
        file('apps/web/src/a.tsx', 5),
        file('docs/UX.md', 5),
        file('apps/web/src/a.test.tsx', 5),
      ],
    });
    expect(judge(pull, labelled({ 1: ['web'] }))).toEqual([]);
  });

  test('a documentation task touching code is refused', () => {
    expect(judge(aPull(), labelled({ 1: ['docs'] }))).toEqual([
      expect.stringContaining('apps/api/src/platform/clock.ts') as string,
    ]);
  });
});

describe('a pull request says how it fails (CONTRIBUTING.md §6.9)', () => {
  test('every category answered, one line each, passes', () => {
    expect(unansweredFailureModes(answered)).toEqual([]);
  });

  test('without the section, every category is unanswered', () => {
    expect(unansweredFailureModes('Closes #1.')).toEqual([...FAILURE_MODES]);
  });

  test('the template left as it is answers nothing', () => {
    const template = [
      '## Failure modes',
      '',
      '<!-- One line each: the test that covers it, or why it cannot apply. -->',
      '',
      ...FAILURE_MODES.map((mode) => `- **${mode}:** `),
    ].join('\n');
    expect(unansweredFailureModes(template)).toEqual([...FAILURE_MODES]);
  });

  test('an answer hidden in a comment is not an answer', () => {
    const body = answered.replace(
      '- **Volume:** covered by x.test.ts',
      '<!--\n- **Volume:** later\n-->',
    );
    expect(unansweredFailureModes(body)).toEqual(['Volume']);
  });

  test('a comment that is left behind when another is removed is removed too', () => {
    const body = answered.replace(
      '- **Volume:** covered by x.test.ts',
      '<!-<!-- -->-\n- **Volume:** later\n-->',
    );
    expect(unansweredFailureModes(body)).toEqual(['Volume']);
  });

  test('a category answered under another heading does not count', () => {
    const body = `## Failure modes\n\n- **Authority:** 404 test\n\n## Notes\n\n- **Volume:** fine`;
    expect(unansweredFailureModes(body)).toEqual(
      FAILURE_MODES.filter((mode) => mode !== 'Authority'),
    );
  });

  test('plain "Label: answer" lines count, case aside', () => {
    const body = [
      '## Failure modes',
      ...FAILURE_MODES.map((m) => `${m.toLowerCase()}: n/a, no input`),
    ].join('\n');
    expect(unansweredFailureModes(body)).toEqual([]);
  });

  test('a change to production code without it is refused, naming what is missing', () => {
    expect(judge(aPull({ body: 'Closes #1.' }), labelled({ 1: ['api'] }))).toEqual([
      expect.stringContaining('Refused input, Authority') as string,
    ]);
  });

  test('configuration and tooling outside the product owe none', () => {
    const pull = aPull({
      body: 'Closes #1.',
      files: [file('.gitignore', 2), file('scripts/queue.ts', 20), file('eslint.config.mjs', 5)],
    });
    expect(judge(pull, labelled({ 1: ['infra'] }))).toEqual([]);
  });

  test('documents and tests alone owe no failure modes', () => {
    const pull = aPull({
      body: 'Closes #1.',
      files: [file('docs/UX.md', 5), file('apps/api/src/x.test.ts', 50)],
    });
    expect(judge(pull, labelled({ 1: ['api'] }))).toEqual([]);
  });
});

describe('a commit subject is a Conventional Commit (CONTRIBUTING.md §8)', () => {
  const problems = (subject: string): string[] =>
    judge(aPull({ subjects: ['feat: one that is', subject] }), labelled({ 1: ['api'] }));

  test.each([
    'feat(messages): add keyset pagination',
    'fix: a thing (D-12)',
    'refactor(api)!: drop the old name',
    'revert: put the old name back',
    'test(web): wait for the row',
    'ci: fetch two commits',
  ])('passes %s', (subject) => {
    expect(problems(subject)).toEqual([]);
  });

  test.each([
    'Add keyset pagination',
    'feature(messages): add keyset pagination',
    'feat (messages): add keyset pagination',
    'feat:add keyset pagination',
    'feat: ',
    'feat(): add keyset pagination',
    'fixup! fix: a thing',
    'Revert "fix: a thing"',
  ])('refuses %s', (subject) => {
    expect(problems(subject)).toEqual([expect.stringContaining(`"${subject}"`) as string]);
  });
});

describe('a new runtime dependency says why (CONTRIBUTING.md §1.12)', () => {
  const manifest = (dependencies: Record<string, string>): string =>
    JSON.stringify({ dependencies, devDependencies: { knip: '1.0.0' } });

  test('what the manifest did not have before, and no workspace of our own, is new', () => {
    expect(
      addedRuntimeDependencies(
        manifest({ react: '19.0.0' }),
        manifest({ react: '19.2.0', zod: '4.0.0', '@purlay/types': 'workspace:*' }),
      ),
    ).toEqual(['zod']);
    expect(addedRuntimeDependencies(undefined, manifest({ zod: '4.0.0' }))).toEqual(['zod']);
    expect(addedRuntimeDependencies(manifest({ zod: '4.0.0' }), '{}')).toEqual([]);
  });

  const section = (text: string): string =>
    `Closes #1.\n\n${answered}\n\n## New runtime dependency?\n\n${text}\n\n## After`;
  const problems = (text: string, added = ['react-dom']): string[] =>
    judge(aPull({ body: section(text), addedDependencies: added }), labelled({ 1: ['api'] }));

  test('passes one the section names and gives the reason for', () => {
    expect(problems('`react-dom`: the pages are drawn with it.')).toEqual([]);
    expect(
      problems('- zod, for the boundary that reads it\n- ms: the durations are written by it.', [
        'zod',
        'ms',
      ]),
    ).toEqual([]);
  });

  test.each([
    ['says none', 'none'],
    ['names it and gives no reason', '`react-dom`'],
    ['names another that begins the same', '`react`: the pages are drawn with it.'],
    ['says it in a comment only', '<!-- react-dom: the pages are drawn with it. -->'],
  ])('refuses a section that %s', (_how, text) => {
    expect(problems(text)).toEqual([expect.stringContaining('react-dom') as string]);
  });

  test('refuses a body with no such section, and asks nothing of a change that adds none', () => {
    expect(judge(aPull({ addedDependencies: ['zod'] }), labelled({ 1: ['api'] }))).toEqual([
      expect.stringContaining('zod') as string,
    ]);
    expect(problems('none', [])).toEqual([]);
  });
});
