/** The order itself, on the statements as the driver is given them. */
import { describe, expect, test } from 'bun:test';
import { followStatement, watchTransaction } from './session-order';

type Statement = readonly unknown[];

const HOLD = [
  'select * from "sessions" where "sessions"."id" = $1 for share of "sessions"',
  ['s1'],
];
const HOLD_ALL = [
  'select "id" from "sessions" where "user_id" = $1 order by "id" for update',
  ['ada'],
];
const READ = ['select "id" from "sessions" where "id" = $1', ['s1']];
const WORKSPACE = ['select "id" from "workspaces" where "id" = $1 for update', ['w']];
const EVIDENCE = [
  'select "id" from "session_authentication_evidence" where "session_id" = $1 for share',
  ['s1'],
];
const WRITE = ['update "channels" set "name" = $1', ['x']];
const trail = (session: string | null, table = 'audit_log'): Statement => [
  `insert into "${table}" ("id", "actor_user_id", "session_id") values ($1, $2, $3)`,
  ['1', 'ada', session],
];

const judged = (...statements: readonly Statement[]): string | undefined => {
  const watched = watchTransaction();
  let wrong: string | undefined;
  for (const [text, values] of statements)
    wrong ??= followStatement(watched, text as string, values as readonly unknown[]);
  return wrong;
};

describe('the trail and the session it names', () => {
  test.each([
    ['held first, by its id', [HOLD, WORKSPACE, WRITE, trail('s1')]],
    ['held first, with every session of the person', [HOLD_ALL, WRITE, trail('s1')]],
    ['held for the server’s trail', [HOLD, trail('s1', 'server_audit_log')]],
    [
      'written without a session, as a test’s own row',
      [['insert into "audit_log" ("id", "actor_user_id") values ($1, $2)', ['1', 'ada']]],
    ],
    ['named by nobody, as a job’s', [WORKSPACE, WRITE, trail(null)]],
    [
      'made by the test that goes on in the same transaction',
      [['insert into "sessions" ("id") values ($1)', ['s1']], WRITE, HOLD, trail('s1')],
    ],
  ] as const)('%s: right', (_how, statements) => {
    expect(judged(...statements)).toBeUndefined();
  });

  test.each([
    ['not taken at all', [WORKSPACE, trail('s1')]],
    ['only read', [READ, trail('s1')]],
    [
      'another one is held',
      [HOLD, trail('s2')].map((one) => (one === HOLD ? HOLD : [one[0], ['1', 'bob', 's2']])),
    ],
    ['what is held is not a session', [EVIDENCE, trail('s1')]],
    ['not taken, for the server’s trail', [trail('s1', 'server_audit_log')]],
  ] as const)('%s: refused', (_how, statements) => {
    expect(judged(...statements)).toContain('does not hold');
  });

  test.each([
    ['a workspace is locked before it', [WORKSPACE, HOLD, trail('s1')]],
    ['something is written before it', [WRITE, HOLD, trail('s1')]],
  ] as const)('%s: refused', (_how, statements) => {
    expect(judged(...statements)).toContain('after another lock');
  });

  test('each row of a statement is looked at', () => {
    expect(
      judged(HOLD, [
        'insert into "audit_log" ("id", "actor_user_id", "session_id") values ($1, $2, $3), ($4, $5, $6)',
        ['1', 'ada', 's1', '2', 'bob', 's2'],
      ]),
    ).toContain('does not hold');
  });
});
