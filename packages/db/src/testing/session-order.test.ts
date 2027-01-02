/** The order itself, on the statements as the driver is given them. */
import { describe, expect, test } from 'bun:test';
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  sql as statement,
} from 'kysely';
import {
  WORKSPACE_GATE,
  workspaceGate,
  workspaceGateTried,
  workspaceGateTriedOfRow,
  type GateHold,
} from '../workspace-gate';
import { asTheProgram, followStatement, watchStatement, watchTransaction } from './session-order';

type Statement = readonly unknown[];

const compiler = new Kysely<unknown>({
  dialect: {
    createAdapter: (): PostgresAdapter => new PostgresAdapter(),
    createDriver: (): DummyDriver => new DummyDriver(),
    createIntrospector: (db): PostgresIntrospector => new PostgresIntrospector(db),
    createQueryCompiler: (): PostgresQueryCompiler => new PostgresQueryCompiler(),
  },
});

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
const PERSON = ['select "id" from "users" where "id" = $1 for update', ['ada']];
const PERSON_SHARED = ['select "id" from "users" where "id" = $1 for key share', ['ada']];
const EVIDENCE = [
  'select "id" from "session_authentication_evidence" where "session_id" = $1 for share',
  ['s1'],
];
const ITEM = ['update "work_items" set "title" = $1', ['x']] as const;
const LINK = ['insert into "work_item_github_links" ("number") values ($1)', [1]] as const;
/** The gate as it is asked for in truth, compiled as the driver is given it. */
const gate = (hold: GateHold, workspace = 'w'): Statement => {
  const { sql, parameters } = workspaceGate(workspace, hold).compile(compiler);
  return [sql, parameters];
};
/** A row locked by a statement that tries the gate on the way. */
const lockedWithATry = (table: string, workspace = 'w'): Statement => {
  const tried = statement`select "id" from ${statement.table(table)} where "id" = ${'i'} and ${workspaceGateTried(workspace)} for update`;
  const { sql, parameters } = tried.compile(compiler);
  return [sql, parameters];
};
/** A message found by a statement that tries the gate of the workspace its row is in. */
const FOUND_AT_THE_GATE = ((): Statement => {
  const found = statement`select "messages"."id", ${workspaceGateTriedOfRow('channels.workspace_id')} as "atWork" from "channels" where "messages"."id" = ${'m'}`;
  const { sql, parameters } = found.compile(compiler);
  return [sql, parameters];
})();
const MESSAGE = ['insert into "messages" ("id") values ($1)', ['m']] as const;
const EDIT = ['update "messages" set "content" = $1 where "id" = $2', ['x', 'm']] as const;
const REACTION = ['insert into "reactions" ("message_id") values ($1)', ['m']] as const;
const locksMessages = (how: string): Statement => [
  `select "id" from "messages" where "id" = $1 ${how}`,
  ['m'],
];
const WRITE = ['update "channels" set "name" = $1', ['x']];
const trail = (session: string | null, table = 'audit_log'): Statement => [
  `insert into "${table}" ("id", "actor_user_id", "session_id") values ($1, $2, $3)`,
  ['1', 'ada', session],
];

const judged = (...statements: readonly Statement[]): string | undefined => {
  const watched = { ...watchTransaction(), programs: true };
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

  test.each([
    ['behind its gate, with others', [gate('with others'), ITEM, LINK]],
    ['behind its gate, alone', [gate('alone'), WORKSPACE, ITEM]],
    [
      'behind its gate, tried by the statement that locks the first',
      [lockedWithATry('work_items'), LINK],
    ],
    [
      'of a new message, behind the gate its first statement tried',
      [lockedWithATry('channels'), MESSAGE],
    ],
    [
      'of a message, behind the gate tried by what found it',
      [FOUND_AT_THE_GATE, locksMessages('for no key update'), EDIT, REACTION],
    ],
    [
      'of a message, where what found it waited for the gate',
      [FOUND_AT_THE_GATE, gate('with others'), FOUND_AT_THE_GATE, EDIT],
    ],
    ['of messages, held only as far as they are free', [locksMessages('for update skip locked')]],
    ['of messages, held at once or not at all', [locksMessages('for key share nowait')]],
    ['of what is neither projects’ nor a message’s', [WRITE]],
    ['only read', [['select "id" from "work_items" where "id" = $1', ['i']]]],
    ['the gate of a second workspace', [gate('with others'), gate('alone', 'v')]],
    ['the gate held again as it is', [gate('alone'), gate('with others')]],
    ['by whoever ends an account that is in no workspace', [PERSON, ITEM]],
  ] as const)('a workspace’s rows %s: right', (_how, statements) => {
    expect(judged(...statements)).toBeUndefined();
  });

  test.each([
    ['written', [ITEM]],
    ['made', [LINK]],
    ['of a new message made', [MESSAGE]],
    ['of a message changed', [EDIT]],
    ['of a message held', [locksMessages('for no key update')]],
    ['of a reaction to a message', [REACTION]],
    [
      'of projects’ held as far as they are free',
      [['select "id" from "work_items" where "id" = $1 for update skip locked', ['i']]],
    ],
    [
      'written with the gate’s number among its values, which asks for no gate',
      [['update "work_items" set "title" = $1, "number" = $2', ['x', WORKSPACE_GATE]]],
    ],
    [
      'made by a part of a statement',
      [
        [
          'with made as (insert into "ideas" ("id") values ($1) returning "id") select * from made',
          ['i'],
        ],
      ],
    ],
    ['locked', [['select "id" from "work_items" where "id" = $1 for update', ['i']]]],
    ['written under the workspace’s row alone', [WORKSPACE, ITEM]],
    ['written with somebody’s account held as others may', [PERSON_SHARED, ITEM]],
  ] as const)('a workspace’s rows %s without its gate: refused', (_how, statements) => {
    expect(judged(...statements)).toContain('without its gate');
  });

  test('is asked of what the program opens: not of a test’s own transaction, nor of one statement by itself', async () => {
    expect(followStatement(watchTransaction(), ITEM[0], ITEM[1])).toBeUndefined();
    await asTheProgram(async () => {
      await Promise.resolve();
      expect(followStatement(watchTransaction(), ITEM[0], ITEM[1])).toContain('without its gate');
      expect(followStatement(watchStatement(), ITEM[0], ITEM[1])).toBeUndefined();
    });
  });

  test('the gate is taken before the workspace’s row, and never alone after with others', () => {
    expect(judged(WORKSPACE, gate('alone'))).toContain('after its row');
    expect(judged(gate('with others'), gate('alone'))).toContain('in a circle');
    // Tried or not, and by the workspace it names, wherever that stands among the parameters.
    expect(judged(lockedWithATry('channels'), gate('alone'))).toContain('in a circle');
    expect(judged(lockedWithATry('channels'), gate('alone', 'v'))).toBeUndefined();
    expect(judged(lockedWithATry('workspaces'), gate('alone', 'v'))).toContain('after its row');
    // Which workspace the row was in is not seen, so it may be this one.
    expect(judged(FOUND_AT_THE_GATE, gate('alone'))).toContain('in a circle');
  });

  test('a test’s own transaction may end whom it wrote a message to before: no request does both in one', () => {
    const watched = { ...watchTransaction(), testsOwn: true };
    for (const [text, values] of [gate('with others'), gate('alone')])
      expect(
        followStatement(watched, text as string, values as readonly unknown[]),
      ).toBeUndefined();
    expect(watched.locks.gates.get('w')).toBe('alone');
  });

  test('what was taken after a savepoint is let go by the way back to it, and what was before is not', () => {
    const [mark, back] = [
      ['savepoint here', []],
      ['rollback to savepoint here', []],
    ];
    expect(judged(mark, gate('alone'), WORKSPACE, back, gate('alone'))).toBeUndefined();
    expect(judged(mark, gate('alone'), back, ITEM)).toContain('without its gate');
    expect(judged(gate('with others'), mark, back, ITEM)).toBeUndefined();
    expect(judged(HOLD, mark, WRITE, back, trail('s1'))).toBeUndefined();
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
