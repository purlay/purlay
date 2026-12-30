/**
 * The document check can fail.
 *
 * For its whole life before #193 it printed what it found and exited 0, so the
 * `documents` job and `verify` reported success for every repository state. A
 * gate is only evidence once it has been seen to refuse (`CONTRIBUTING.md` §6.4),
 * so each class of defect it exists for is planted in a small tree the check
 * passes (`testing/docs-tree.ts`) and must turn the exit status red, under its
 * own finding and no other. One case runs the check on the repository itself:
 * the small tree says nothing about whether the real one is read correctly.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { aCopy, DECISION, decisionFile, edit, removeCopies, run } from './check-docs-copy';
import { aTree, removeTrees, SECTION, write } from './testing/docs-tree';

/** A test starts Python two or three times, which under the load of the full suite passes the runner's five seconds. */
setDefaultTimeout(30_000);

afterEach(removeTrees);
afterEach(removeCopies);

const OK = { status: 0, output: expect.stringContaining('[ok]') as string };

/** The findings a run printed, each by its heading: a red run is evidence only for the rule named. */
const findings = (output: string): string[] =>
  [...output.matchAll(/^\[!\] (.+) \(\d+\)$/gm)].map((match) => match[1]!).toSorted();

const expectRed = (root: string, ...expected: string[]): string => {
  const { status, output } = run(root);
  expect({ status, findings: findings(output) }).toEqual({
    status: 1,
    findings: expected.toSorted(),
  });
  return output;
};

/** A tree with one line added to the end of one file. */
const planted = (file: string, line: string): string => {
  const root = aTree();
  edit(root, file, (text) => `${text}\n${line}\n`);
  return root;
};

describe('the document check', () => {
  // A copy of what git would commit: the check reads every file under it, and an ignored note on one machine is no
  // part of the repository.
  test('passes on the repository as it is', () => {
    expect(run(aCopy())).toEqual(OK);
  });

  test('passes on the tree the defects below are planted in', () => {
    expect(run(aTree())).toEqual(OK);
  });

  test("does not read a person's own tooling directories, which no clone has and no commit carries", () => {
    const root = aTree();
    // What an agent's notes on one machine look like: a pinned version, a stale count, a conflict marker.
    for (const dir of [
      '.superpowers/sdd/plan',
      '.superdesign/notes',
      '.swarm/log',
      '.tmp/reports',
    ]) {
      write(
        root,
        `${dir}/report.md`,
        `Bun 1.4.3 was used. It claims 9 decisions.\n${'<'.repeat(7)} HEAD\n`,
      );
    }
    expect(run(root)).toEqual(OK);
  });

  test('fails on a citation of a decision that does not exist', () => {
    // Built from pieces so this file is not itself a source that cites a decision that does not exist.
    const missing = `${DECISION}999`;
    const output = expectRed(planted('docs/PRD.md', `See ${missing}.`), 'tanımsız D-referansı');
    expect(output).toContain(missing);
  });

  test('fails on a path a document names that does not exist', () => {
    const root = planted('docs/OVERVIEW.md', 'See `apps/api/src/ingress/http/messages.ts`.');
    const output = expectRed(root, 'a document names a path that does not exist');
    expect(output).toContain('apps/api/src/ingress/http/messages.ts');
  });

  test('fails on a figure of seven digits stated in a second document, whichever figure it is', () => {
    // 26214400 is the attachment cap SCHEMA.md owns; 99999999 is one no document has, stated twice.
    const root = planted('docs/API.md', 'The cap is 26214400 bytes, and 99999999 is another.');
    edit(root, 'docs/UX.md', (text) => `${text}\nAnd 99999999 again.\n`);
    const output = expectRed(root, 'a figure is stated in more than one document');
    expect(output).toContain('26214400');
    expect(output).toContain('99999999');
  });

  test('fails on a gap in invariant numbering', () => {
    const root = aTree();
    edit(root, 'docs/SCHEMA.md', (text) => text.replace(/^\| I-2 \|.*\n/m, ''));
    expectRed(root, 'I-numbering has a gap');
  });

  test('fails on an unresolved merge conflict, in any tracked file', () => {
    // Built from pieces so this file does not itself contain what the check refuses.
    const marker = `${'<'.repeat(7)} HEAD`;
    const root = planted('docs/CONFIG.md', `${marker}\nours`);
    const output = expectRed(root, 'unresolved merge conflict marker');
    expect(output).toContain('docs/CONFIG.md');
  });

  test('fails when a decision file’s name and heading disagree, or a file is not a decision’s, or two hold one number', () => {
    const renamed = aTree();
    edit(renamed, decisionFile(renamed, 3), (text) =>
      text.replace(/^# D-3\. /, `# ${DECISION}4. `),
    );
    // The misheaded file is not read as a decision, so what cites it cites nothing.
    expectRed(renamed, "a decision's file name and its heading disagree", 'tanımsız D-referansı');

    const stray = aTree();
    write(stray, 'docs/decisions/product/notes.md', '# Notes\n');
    const output = expectRed(stray, 'a file in the decision record is not named D-<n>-<words>.md');
    expect(output).toContain('docs/decisions/product/notes.md');

    const twice = aTree();
    cpSync(
      join(twice, decisionFile(twice, 3)),
      join(twice, 'docs/decisions/data', `${DECISION}3-a-second-copy.md`),
    );
    expectRed(twice, 'two files hold the same decision');
  });

  test('fails when a migration file is missing from SCHEMA.md', () => {
    const root = aTree();
    edit(root, 'docs/SCHEMA.md', (text) =>
      text.replace(/^0007_message_content_limit\.sql.*$/m, ''),
    );
    const output = expectRed(root, 'migration missing from SCHEMA.md §12');
    expect(output).toContain('0007_message_content_limit.sql');
  });

  test('fails when a module’s migration is missing from SCHEMA.md, or SCHEMA.md names one that is not a file (D-250)', () => {
    const missing = aTree();
    edit(missing, 'docs/SCHEMA.md', (text) =>
      text.replace(/^chat\/0001_message_attachments\.sql.*$/m, ''),
    );
    expect(expectRed(missing, 'module migration missing from SCHEMA.md §12')).toContain(
      'chat/0001_message_attachments.sql',
    );

    const invented = aTree();
    edit(invented, 'docs/SCHEMA.md', (text) =>
      text.replace(
        /^(chat\/0001_message_attachments\.sql.*)$/m,
        '$1\nchat/0002_a_file_nobody_wrote.sql  nothing',
      ),
    );
    expect(expectRed(invented, 'SCHEMA.md names a module migration that is not a file')).toContain(
      'chat/0002_a_file_nobody_wrote.sql',
    );
  });

  describe('the decision record', () => {
    // A number no decision has, spelled so that the source citation check does not read it as a citation of one that is not there.
    const NEXT = `${DECISION}9000`;
    const decision = (header: string, body = '**Cost of reversing.** None.'): string =>
      `# ${NEXT}. ${header}\n\n${body}\n`;
    /** A tree with one decision more, cited so that its only oddity is what the test plants. */
    const added = (text: string): string => {
      const root = planted('docs/PRD.md', `See ${NEXT}.`);
      write(root, `docs/decisions/engineering/${NEXT}-a-test.md`, text);
      return root;
    };

    test('fails when a decision amends another that does not point back', () => {
      expectRed(
        added(decision('A change — amends D-5')),
        'a decision amends another that does not name it',
      );
    });

    test('passes an amendment the amended decision names', () => {
      const root = added(decision('A change — amends D-5'));
      edit(root, decisionFile(root, 5), (text) =>
        text.replace(/(^# D-5\. .*$)/m, `$1\n\n*Amended by ${NEXT}: x.*`),
      );
      expect(run(root)).toEqual(OK);
    });

    test('fails when a decision since the platform began has no cost of reversing', () => {
      expectRed(
        added(decision('A change', '**Context.** It happened.')),
        'a decision has no cost of reversing',
      );
    });

    test('fails when a decision sits under the open questions', () => {
      const root = planted('docs/decisions/open-questions.md', decision('Misplaced'));
      edit(root, 'docs/PRD.md', (text) => `${text}\nSee ${NEXT}.\n`);
      expectRed(root, 'a decision is filed under the open questions');
    });
  });

  describe('links', () => {
    test('fails on a link to a heading that is not in the document it names', () => {
      const root = planted('docs/OVERVIEW.md', '[x](MODULES.md#no-such-heading)');
      expect(expectRed(root, 'a link names a heading that is not there')).toContain(
        'MODULES.md#no-such-heading',
      );
    });

    test('fails on an anchor in the same document that is not a heading', () => {
      expectRed(
        planted('docs/OVERVIEW.md', '[x](#no-such-heading)'),
        'a link names a heading that is not there',
      );
    });

    test('passes a link to a heading, as GitHub spells it, and to the split-off history', () => {
      const root = planted(
        'docs/OVERVIEW.md',
        '[a](MODULES.md#8-what-holds-each-rule) [b](MODULES-HISTORY.md#measurements-behind-the-rules-of-7) [c](#read-in-this-order)',
      );
      expect(run(root)).toEqual(OK);
    });
  });

  describe('retired claims (D-255)', () => {
    test.each([
      ['a node that refuses to serve beside a peer', 'docs/MODULES.md'],
      ['nodes of different sets share no bus channel', 'docs/CONFIG.md'],
      ['the hooks are held only while it runs', 'docs/MODULES.md'],
      ['`GET /api/client` lists the modules the server runs', 'docs/API.md'],
      ['`MODULES.md` §9 steps 6–9 do it', 'docs/ARCHITECTURE.md'],
      ['a disabled module is never mounted', 'docs/OVERVIEW.md'],
      ['the first 77 files create chat’s tables', 'docs/MODULES.md'],
      ['a module sets `dataInCore: true` and gives its hooks', 'docs/MODULES.md'],
      ['every bundled module with `dataInCore` is held', 'docs/CONFIG.md'],
      ['the compose work may remove this flag', 'docs/OVERVIEW.md'],
      ['so "no oracle" is exact for paths, bodies and codes', 'docs/MODULES.md'],
      ['so the public handshake adds nothing to what a closed route’s 404 hides', 'docs/API.md'],
      ['until then isolation by budget is intent', 'docs/MODULES.md'],
      ['nothing outside its tests imports it, so no process takes it', 'docs/MODULES.md'],
      ['rows below are not built until the step named', 'docs/MODULES.md'],
      ['Nothing holds either, and neither is worth a guard', 'docs/MODULES.md'],
      ['**No Redis and no message broker** for a team this size', 'docs/OVERVIEW.md'],
      ['so Phase 3’s move to Redis is an adapter swap', 'docs/ARCHITECTURE.md'],
      ['that is what makes the Phase 3 swap a one-file change', 'docs/ARCHITECTURE.md'],
      ['In-process is the only implementation of the limiter', 'docs/ARCHITECTURE.md'],
      ['## Turning it on (owner)', 'docs/MODULES.md'],
      ['Enable **Require merge queue** in the rule', 'docs/CONFIG.md'],
    ])('fails on %s', (sentence, file) => {
      expect(expectRed(planted(file, sentence), 'a retired claim is back')).toContain(file);
    });

    test('leaves the decision record alone where it quotes what it amends', () => {
      // The tree's D-250 still says "refuses to serve", as the record's does under its note; so may the pointer file.
      const root = planted(
        'docs/DECISIONS.md',
        'A note: it refuses to serve, as D-250 first said.',
      );
      expect(run(root)).toEqual(OK);
    });

    test('does not read the changelog, which is history', () => {
      expect(run(planted('docs/changelog/changes.md', 'A node refuses to serve.'))).toEqual(OK);
    });
  });

  describe('the paths ARCHITECTURE.md names from inside the tree', () => {
    test.each([
      '`filler/moved-away.ts`',
      '`src/filler/moved-*.ts`',
      '`moved-away.test.ts`',
      '`src/moved`',
    ])('fails on %s, which is not there', (named) => {
      const output = expectRed(
        planted('docs/ARCHITECTURE.md', `The rule is ${named}.`),
        'ARCHITECTURE.md names code that is not there',
      );
      expect(output).toContain(named.replaceAll('`', ''));
    });

    test('passes a name that is the end of a path, a pattern that matches one, and what is no path', () => {
      const named =
        '`composition.ts`, `filler/source-1.ts`, `src/filler/source-*.ts`, `api/src/`, `/api/me` and `@scope/name`';
      expect(run(planted('docs/ARCHITECTURE.md', named))).toEqual(OK);
    });
  });

  test('fails on a document of docs/ that OVERVIEW.md does not name', () => {
    const root = aTree();
    write(root, 'docs/HISTORY.md', '# A history\n');
    // `MODULES-HISTORY.md` is named there, and is another document than this one.
    const output = expectRed(root, 'OVERVIEW.md does not name a document');
    expect(output).toContain('docs/HISTORY.md');
  });

  describe('citations in source code', () => {
    const PLANTED = 'apps/api/src/planted-citation.ts';
    const source = (text: string): string => {
      const root = aTree();
      write(root, PLANTED, `// ${text}\nexport {};\n`);
      return root;
    };

    test('fails on a section of a document that does not exist', () => {
      const output = expectRed(
        source(`see \`MODULES.md\` ${SECTION}99`),
        'source cites a section that does not exist',
      );
      expect(output).toContain(`${PLANTED} -> MODULES.md ${SECTION}99`);
    });

    test('fails on a decision that does not exist', () => {
      const output = expectRed(
        source(`see ${DECISION}998`),
        'source cites a decision that does not exist',
      );
      expect(output).toContain(`${DECISION}998`);
    });

    test('passes a citation that resolves', () => {
      expect(run(source(`see \`MODULES.md\` ${SECTION}12 and D-255`))).toEqual(OK);
    });
  });

  describe('the modules the build carries (D-250)', () => {
    test('fails when ARCHITECTURE.md’s features tree does not name one', () => {
      const root = aTree();
      edit(root, 'docs/ARCHITECTURE.md', (text) =>
        text.replace('└── projects/', '└── project-tracker/'),
      );
      expect(expectRed(root, 'a bundled module is missing from ARCHITECTURE.md')).toContain(
        'projects',
      );
    });

    test('fails when CONFIG.md’s MODULES row does not name one', () => {
      const root = aTree();
      edit(root, 'docs/CONFIG.md', (text) =>
        text.replace(/^\| `MODULES` \|.*$/m, (row) => row.replaceAll('`projects`', '`zz`')),
      );
      expect(expectRed(root, 'a bundled module is missing from CONFIG.md')).toContain('projects');
    });

    test('fails when a module is bundled and no document knows it', () => {
      const root = aTree();
      edit(root, 'apps/api/src/composition.ts', (text) =>
        text.replace('  projectsModule,\n', '  projectsModule,\n  zzfixtureModule,\n'),
      );
      const output = expectRed(
        root,
        'a bundled module is missing from ARCHITECTURE.md',
        'a bundled module is missing from CONFIG.md',
      );
      expect(output).toContain('zzfixture');
    });
  });

  test('fails when the source it reads is nearly nothing', () => {
    const root = aTree();
    rmSync(join(root, 'apps/api/src/filler'), { recursive: true });
    expectRed(
      root,
      'the marker scan read almost nothing',
      'the source citation scan read almost nothing',
    );
  });
});
