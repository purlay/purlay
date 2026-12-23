/** An issue a script opens has everything every issue has (D-474). */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { completeIssue, createIssue, currentVersion, weighIssue, type Gh } from './file-issue-run';
import { fieldsAnswer } from './testing/issue-fields';

const recorder = (answer: string): { readonly gh: Gh; readonly calls: string[][] } => {
  const calls: string[][] = [];
  return {
    calls,
    gh: (...args): string => {
      calls.push([...args]);
      return answer;
    },
  };
};

describe('createIssue', () => {
  const issue = { title: 'A title', milestone: 'v0.20.0', labels: ['testing', 'infra'], body: 'B' };

  // With `--type`, gh can make the issue, fail on the type and not say which issue it made (cli/cli#14703).
  test('opens it in its version with every label and no type yet, and says its number', () => {
    const { gh, calls } = recorder('https://github.com/acme/purlay/issues/12\n');
    expect(createIssue(gh, issue)).toBe('12');
    expect(calls.map((args) => args.join(' '))).toEqual([
      'issue create --title A title --milestone v0.20.0 --label testing --label infra --body B',
    ]);
  });

  test('an answer with no number in it is an error', () => {
    expect(() => createIssue(recorder('created\n').gh, issue)).toThrow('did not say which issue');
  });
});

describe('completeIssue', () => {
  const answering = (type: string): { readonly gh: Gh; readonly calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      gh: (...args): string => {
        calls.push(args.join(' '));
        return args.includes('PATCH') ? type : fieldsAnswer();
      },
    };
  };

  test('makes the issue a task and sets its fields', () => {
    const { gh, calls } = answering('Task\n');
    completeIssue(gh, '12', { Priority: 'High', Effort: 'Low' });
    expect(calls[0]).toStartWith('api -X PATCH repos/{owner}/{repo}/issues/12 -f type=Task');
    expect(calls.at(-1)).toContain('setIssueFieldValue');
  });

  test('a type GitHub leaves out without an error is an error that names the issue', () => {
    expect(() => {
      completeIssue(answering('\n').gh, '12', { Priority: 'High', Effort: 'Low' });
    }).toThrow('#12 is open, and did not become a Task');
  });
});

describe('weighIssue', () => {
  test("sets both fields in one call, by the field's own options", () => {
    const { gh, calls } = recorder(fieldsAnswer());
    weighIssue(gh, '12', { Priority: 'Low', Effort: 'High' });
    expect(calls).toHaveLength(2);
    // Both fields have a High and a Low: the option has to be the right field's.
    expect(calls[1]?.at(-1)).toBe(
      'query=mutation{setIssueFieldValue(input:{issueId:"I_12",issueFields:[{fieldId:"Priority",singleSelectOptionId:"Priority Low"},{fieldId:"Effort",singleSelectOptionId:"Effort High"}]}){issue{number}}}',
    );
  });

  test('a value the field does not have is an error, and nothing is set', () => {
    const { gh, calls } = recorder(fieldsAnswer());
    expect(() => {
      weighIssue(gh, '12', { Priority: 'Low', Effort: 'Urgent' });
    }).toThrow('no issue field Effort with the value Urgent');
    expect(calls).toHaveLength(1);
  });
});

describe('currentVersion', () => {
  test('is the lowest open version, read as numbers', () => {
    expect(currentVersion(['v1.0.0', 'v0.21.0', 'v0.4.0', 'Someday'])).toBe('v0.4.0');
    expect(currentVersion(['v0.10.0', 'v0.9.0'])).toBe('v0.9.0');
  });
  test('is never a patch: only a person puts work in one', () => {
    expect(currentVersion(['v0.20.1', 'v0.21.0'])).toBe('v0.21.0');
  });
  test('without one there is no version to guess', () => {
    expect(() => currentVersion(['Someday', 'v0.20.1'])).toThrow(
      'no version but a patch has an open milestone',
    );
  });
});

test('no workflow opens an issue by itself: file-issue.ts gives it every field', () => {
  const folder = join(import.meta.dir, '../.github/workflows');
  const opening = readdirSync(folder).filter((name) =>
    readFileSync(join(folder, name), 'utf8').includes('gh issue create'),
  );
  expect(opening).toEqual([]);
});
