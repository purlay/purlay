/** The watch between the tests and the driver, which the preload puts there: a client that never connects is enough. */
import { describe, expect, test } from 'bun:test';
import pg from 'pg';
import { asAnActOfItsOwn, testsOwnTransaction } from './session-order';

const TRAIL = 'insert into "audit_log" ("actor_user_id", "session_id") values ($1, $2)';
const NAMED = ['ada', 's1'];
const HOLD = 'select "id" from "sessions" where "id" = $1 for share';
const WRITE = 'update "channels" set "name" = $1';

/** Queued and never sent: only what is refused before the driver has it matters here. */
const aClient = (): { readonly send: (...query: readonly unknown[]) => void } => {
  const client = new pg.Client();
  const query = client.query.bind(client) as (...given: readonly unknown[]) => unknown;
  return {
    send: (...given): void => {
      query(...given, () => undefined);
    },
  };
};

const refusalOf = async (act: () => Promise<void>): Promise<string> =>
  await asAnActOfItsOwn(act).then(
    () => 'nothing',
    (error: unknown) => String(error),
  );

describe('the watch over the driver', () => {
  test('refuses the trail of a transaction that has not taken the session, and says what to use', () => {
    const { send } = aClient();
    send('begin');
    expect(() => {
      send(TRAIL, NAMED);
    }).toThrow('atomicallyAs');
  });

  test('lets it through once the session is held, in either shape of a statement', () => {
    const { send } = aClient();
    send('begin');
    send({ text: HOLD, values: ['s1'] });
    send({ text: TRAIL, values: NAMED });
    send(TRAIL, NAMED);
  });

  test('forgets what a transaction held when it ends', () => {
    const { send } = aClient();
    send('begin');
    send(HOLD, ['s1']);
    send('commit');
    expect(() => {
      send(TRAIL, NAMED);
    }).toThrow('does not hold');
  });

  test('asks for the order in a transaction, and in a test’s own only that the session is held', () => {
    const tried = (): void => {
      const { send } = aClient();
      send('begin');
      send(WRITE, ['x']);
      send(HOLD, ['s1']);
      send(TRAIL, NAMED);
    };
    expect(tried).toThrow('after another lock');
    testsOwnTransaction.run(true, tried);
  });

  test('judges each act of a test’s own transaction by itself: what the one before held does not count', async () => {
    await testsOwnTransaction.run(true, async () => {
      const { send } = aClient();
      send('begin');
      const proper = async (): Promise<void> => {
        send(HOLD, ['s1']);
        // What joins inside of an act is part of it.
        await asAnActOfItsOwn(async () => {
          await Promise.resolve();
          send(TRAIL, NAMED);
        });
      };
      const breach = async (): Promise<void> => {
        await Promise.resolve();
        send(TRAIL, NAMED);
      };
      const late = async (): Promise<void> => {
        send(WRITE, ['x']);
        await proper();
      };
      await asAnActOfItsOwn(proper);
      expect(await refusalOf(breach)).toContain('does not hold');
      expect(await refusalOf(late)).toContain('after another lock');
    });
  });

  test('leaves alone what has no statement of its own', () => {
    const { send } = aClient();
    send({ name: 'a cursor', submit: (): void => undefined });
  });
});
