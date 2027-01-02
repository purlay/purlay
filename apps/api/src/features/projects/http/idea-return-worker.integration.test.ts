/**
 * Sonra's return, as projects runs it in the background (D-450 §7, plan PR 4): `return:later` brings an idea back to evaluating on
 * its day in its workspace's time zone, with its old reason on a `returned` line that has no actor, and tells its author once;
 * two workspaces whose days turn at different instants are each returned on their own; a second pass returns nothing again and
 * tells nobody again; a returned idea counts again on a decider's rail. The worker is the build's own, started as `index.ts`
 * starts it with the build's seams; time is the test's.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { markLifted, suspendedOnceListed } from '../../../testing/suspension-world';
import { messageId, type IdeaChange, type IdeaDetailAnswer } from '@purlay/types';
import { composition } from '../../../composition';
import { RETURN_BATCH_MAX } from '../ideas/idea-return';
import { createApp } from '../../../ingress/http/app';
import { seamsOfModules } from '../../../module-seams-wiring';
import { createMetricsRegistry } from '../../../platform/metrics';
import type { EventBus } from '../../../platform/events';
import type { RunningWorker } from '../../../modules/workers/module-workers';
import { aMovableClock, aRecordingLogger, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { runOnePass } from '../../../testing/worker-pass';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const QUARTER_HOUR_MS = 15 * 60_000;

const bus: EventBus = {
  publish: () => Promise.resolve(),
  subscribe: () => true,
  unsubscribe: () => undefined,
  forget: () => undefined,
};
const registry = createMetricsRegistry();
const metrics = {
  outboxDropped: registry.counter('rl_dropped', 'rl_dropped', ['module', 'fact']),
  outboxRefused: registry.counter('rl_refused', 'rl_refused', ['module', 'fact']),
  inboxEntries: registry.counter('rl_entries', 'rl_entries', ['module', 'kind']),
  inboxCollapsed: registry.counter('rl_collapsed', 'rl_collapsed', ['module', 'kind']),
};

const returnLater = (): RunningWorker => {
  const worker = composition.workers.find(
    ({ module, name }) => module === 'projects' && name === 'return:later',
  );
  if (worker === undefined) throw new Error('the build carries no return of Sonra');
  return worker;
};

type Clock = ReturnType<typeof aMovableClock>;

/** One whole pass of the loop, as the build starts it, with the build's seams. */
const runOnce = async (
  db: Executor,
  clock: Clock,
  entitledFor = composition.entitledFor,
): Promise<readonly unknown[]> =>
  await runOnePass(returnLater(), {
    database: db,
    clock,
    log: aRecordingLogger().log,
    bus,
    portsFor: composition.portsFor,
    entitledFor,
    seamsFor: seamsOfModules({
      composition,
      clock,
      bus,
      log: aRecordingLogger().log,
      metrics,
      outboxPendingMax: 1000,
      deliveriesPerMinuteMax: null,
    }),
  });

interface Place {
  readonly ideas: string;
  readonly call: (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
  ) => Promise<unknown>;
}

/** A workspace in `zone`, its owner Oz deciding and its member Mel capturing. */
const aPlace = async (
  db: Executor,
  clock: Clock,
  zone: string,
  oz: SignedInUser,
  mel: SignedInUser,
): Promise<Place> => {
  const { id } = await db
    .insertInto('workspaces')
    .values({ name: zone, slug: aUniqueSlug('rl'), time_zone: zone })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: id, user_id: oz.userId, role: 'owner' },
      { workspace_id: id, user_id: mel.userId, role: 'member' },
    ])
    .execute();
  const call = async (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
  ): Promise<unknown> => {
    clock.advance(5);
    const app = createApp(testDependencies({ database: db, clock, composition }));
    const response = await app.handle(
      new Request(`https://purlay.test${path}`, {
        method,
        headers: { cookie: who.cookie, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    expect(response.status).toBeLessThan(300);
    return await response.json();
  };
  return { ideas: `/api/workspaces/${id}/ideas`, call };
};

/** An idea Mel captured and Oz put on Sonra for two weeks: its id and the day it returns on. */
const aSonra = async (
  place: Place,
  clock: Clock,
  oz: SignedInUser,
  mel: SignedInUser,
): Promise<{ readonly id: string; readonly revisitOn: string }> => {
  const { id } = (await place.call('POST', place.ideas, mel, {
    id: messageId(clock.now()),
    title: 'Çevrimdışı çalışma',
    detail: { kind: 'idea' },
    source: 'web',
  })) as { id: string };
  const { idea } = (await place.call('POST', `${place.ideas}/${id}/decision`, oz, {
    value: 'later',
    reason: 'Önce eşitleme',
    revisitIn: '2w',
    basedOn: null,
  })) as IdeaChange;
  if (idea.state.status !== 'decided' || idea.state.decision.value !== 'later')
    throw new Error('not a Sonra');
  return { id, revisitOn: idea.state.decision.revisitOn };
};

const returnedLinesOf = async (
  db: Executor,
  ideaId: string,
): Promise<readonly Record<string, unknown>[]> =>
  await db
    .selectFrom('idea_events')
    .select(['actor_id', 'from_value', 'to_value', 'reason', 'dedupe_key'])
    .where('idea_id', '=', ideaId)
    .where('kind', '=', 'returned')
    .execute();

interface Told {
  readonly recipient: string;
  readonly actor: string | null;
}

const noticesOf = async (db: Executor, ideaId: string): Promise<readonly Told[]> =>
  (
    await sql<Told>`
      select user_id::text as recipient, actor_id::text as actor from inbox_entries
       where subject_type = 'idea' and subject_id = ${ideaId} and kind = 'idea_returned'`.execute(
      db,
    )
  ).rows;

const paramsOf = async (db: Executor, ideaId: string): Promise<readonly unknown[]> =>
  (
    await db
      .selectFrom('inbox_entries')
      .select('params')
      .where('subject_type', '=', 'idea')
      .where('subject_id', '=', ideaId)
      .where('kind', '=', 'idea_returned')
      .execute()
  ).map((row) => row.params);

describe('integration: Sonra comes back on its day (return:later)', () => {
  test('looks at least every quarter of an hour', () => {
    expect(returnLater().intervalMs).toBe(QUARTER_HOUR_MS);
  });

  test('on its day in each workspace’s zone, with its old reason and no actor on its line, its author told once by its decider however often it looks', async () => {
    await withRollback(async (db) => {
      // 02:00 UTC on 9 September: 05:00 in Istanbul and 14:00 in Auckland, the same day in both.
      const clock = aMovableClock(new Date('2026-09-09T02:00:00.000Z'));
      const oz = await aSignedInUser(db, clock, 'oz');
      const mel = await aSignedInUser(db, clock, 'mel');
      const istanbul = await aPlace(db, clock, 'Europe/Istanbul', oz, mel);
      const auckland = await aPlace(db, clock, 'Pacific/Auckland', oz, mel);
      const here = await aSonra(istanbul, clock, oz, mel);
      const there = await aSonra(auckland, clock, oz, mel);
      expect([here.revisitOn, there.revisitOn]).toEqual(['2026-09-23', '2026-09-23']);

      // The day before in both: nothing returns.
      clock.advance(Date.parse('2026-09-22T11:00:00.000Z') - clock.now().getTime());
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await returnedLinesOf(db, there.id)).toEqual([]);

      // 13:00 UTC on 22 September: 01:00 on the 23rd in Auckland, 16:00 on the 22nd in Istanbul.
      clock.advance(2 * 60 * 60_000);
      const returnedAt = clock.now().toISOString();
      expect(await runOnce(db, clock)).toEqual([]);
      const line = {
        actor_id: null,
        from_value: 'later',
        to_value: 'evaluating',
        reason: 'Önce eşitleme',
        dedupe_key: `returned:${there.id}:2026-09-23`,
      };
      expect(await returnedLinesOf(db, there.id)).toEqual([line]);
      expect(await returnedLinesOf(db, here.id)).toEqual([]);
      // Said by Oz, who gave the Sonra, not by nobody.
      expect(await noticesOf(db, there.id)).toEqual([{ recipient: mel.userId, actor: oz.userId }]);
      const back = (await auckland.call(
        'GET',
        `${auckland.ideas}/${there.id}`,
        mel,
      )) as IdeaDetailAnswer;
      expect(back.idea.state).toEqual({ status: 'evaluating' });
      expect(back.idea.returnedAt).toBe(returnedAt);
      // A returned idea counts again on the decider's rail.
      expect(await auckland.call('GET', `${auckland.ideas}/summary`, oz)).toEqual({ unseen: 1 });

      // The next look a quarter of an hour on returns nothing again and tells nobody again.
      clock.advance(QUARTER_HOUR_MS);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await returnedLinesOf(db, there.id)).toHaveLength(1);
      expect(await noticesOf(db, there.id)).toHaveLength(1);

      // 21:00 UTC: midnight in Istanbul, its day too.
      clock.advance(Date.parse('2026-09-22T21:00:00.000Z') - clock.now().getTime());
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await returnedLinesOf(db, here.id)).toEqual([
        { ...line, dedupe_key: `returned:${here.id}:2026-09-23` },
      ]);
      expect(await noticesOf(db, here.id)).toEqual([{ recipient: mel.userId, actor: oz.userId }]);
    });
  });

  test('a backlog of more than a batch returns whole in one look, a batch a transaction', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock(new Date('2026-09-09T09:00:00.000Z'));
      const oz = await aSignedInUser(db, clock, 'oz');
      const mel = await aSignedInUser(db, clock, 'mel');
      const place = await aPlace(db, clock, 'Europe/Istanbul', oz, mel);
      const seed = await aSonra(place, clock, oz, mel);
      // The seed's Sonra copied: 201 due on the same day, a full batch and one more.
      const copies = RETURN_BATCH_MAX;
      await sql`
        insert into ideas (id, workspace_id, number, kind, source, title, author_id, status, decision, decision_reason,
                           decided_by, decided_at, revisit_on, created_at, updated_at)
        select gen_random_uuid(), workspace_id, number + n, kind, source, title, author_id, status, decision, decision_reason,
               decided_by, decided_at, revisit_on, created_at, updated_at
          from ideas, generate_series(1, ${copies}::int) as n
         where id = ${seed.id}`.execute(db);
      clock.advance(15 * 24 * 60 * 60_000);
      expect(await runOnce(db, clock)).toEqual([]);
      const workspaceId = place.ideas.split('/')[3] ?? '';
      const left = await db
        .selectFrom('ideas')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('workspace_id', '=', workspaceId)
        .where('decision', '=', 'later')
        .executeTakeFirstOrThrow();
      expect(Number(left.count)).toBe(0);
      const lines = await db
        .selectFrom('idea_events')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('workspace_id', '=', workspaceId)
        .where('kind', '=', 'returned')
        .executeTakeFirstOrThrow();
      expect(Number(lines.count)).toBe(copies + 1);
    });
  });

  test('an idea decided anew before its day is not returned; one whose author left tells nobody', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock(new Date('2026-09-09T09:00:00.000Z'));
      const oz = await aSignedInUser(db, clock, 'oz');
      const mel = await aSignedInUser(db, clock, 'mel');
      const place = await aPlace(db, clock, 'Europe/Istanbul', oz, mel);
      const changed = await aSonra(place, clock, oz, mel);
      const orphan = await aSonra(place, clock, oz, mel);
      const { idea } = (await place.call(
        'GET',
        `${place.ideas}/${changed.id}`,
        mel,
      )) as IdeaDetailAnswer;
      if (idea.state.status !== 'decided') throw new Error('not decided');
      await place.call('POST', `${place.ideas}/${changed.id}/decision`, oz, {
        value: 'no',
        reason: 'Vazgeçtik',
        basedOn: idea.state.decision.eventId,
      });
      await db
        .deleteFrom('workspace_members')
        .where('user_id', '=', mel.userId)
        .where('workspace_id', '=', place.ideas.split('/')[3] ?? '')
        .execute();
      clock.advance(15 * 24 * 60 * 60_000);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await returnedLinesOf(db, changed.id)).toEqual([]);
      expect(await returnedLinesOf(db, orphan.id)).toHaveLength(1);
      expect(await noticesOf(db, orphan.id)).toEqual([]);
    });
  });

  test('an author who gave their own idea its Sonra is reminded of it on its day, as theirs; another author’s notice is not a reminder', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock(new Date('2026-09-09T09:00:00.000Z'));
      const oz = await aSignedInUser(db, clock, 'oz');
      const mel = await aSignedInUser(db, clock, 'mel');
      const place = await aPlace(db, clock, 'Europe/Istanbul', oz, mel);
      const own = await aSonra(place, clock, oz, oz);
      const others = await aSonra(place, clock, oz, mel);
      clock.advance(15 * 24 * 60 * 60_000);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await returnedLinesOf(db, own.id)).toHaveLength(1);
      expect(await noticesOf(db, own.id)).toEqual([{ recipient: oz.userId, actor: oz.userId }]);
      expect(await paramsOf(db, own.id)).toEqual([
        { title: 'Çevrimdışı çalışma', reminder: 'own' },
      ]);
      expect(await paramsOf(db, others.id)).toEqual([{ title: 'Çevrimdışı çalışma' }]);
    });
  });

  test('a Sonra whose decider’s account is gone returns with a notice that has no actor', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock(new Date('2026-09-09T09:00:00.000Z'));
      const oz = await aSignedInUser(db, clock, 'oz');
      const mel = await aSignedInUser(db, clock, 'mel');
      const ada = await aSignedInUser(db, clock, 'ada');
      const place = await aPlace(db, clock, 'Europe/Istanbul', oz, mel);
      const workspaceId = place.ideas.split('/')[3] ?? '';
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: workspaceId, user_id: ada.userId, role: 'admin' })
        .execute();
      const sonra = await aSonra(place, clock, ada, mel);
      await db.deleteFrom('users').where('id', '=', ada.userId).execute();
      clock.advance(15 * 24 * 60 * 60_000);
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await noticesOf(db, sonra.id)).toEqual([{ recipient: mel.userId, actor: null }]);
    });
  });
});

describe('integration: Sonra and a suspended workspace (D-569)', () => {
  test('an idea of a workspace suspended between the listing and its visit does not come back, another’s does, and it does once lifted', async () => {
    await withRollback(async (db) => {
      const clock = aMovableClock(new Date('2026-09-09T02:00:00.000Z'));
      const oz = await aSignedInUser(db, clock, 'oz');
      const mel = await aSignedInUser(db, clock, 'mel');
      const places = [
        await aPlace(db, clock, 'Europe/Istanbul', oz, mel),
        await aPlace(db, clock, 'Europe/Istanbul', oz, mel),
      ] as const;
      const closed = await aSonra(places[0], clock, oz, mel);
      const open = await aSonra(places[1], clock, oz, mel);
      const workspaceId = places[0].ideas.split('/')[3] ?? '';
      clock.advance(21 * 24 * 60 * 60_000);
      const listed = suspendedOnceListed(composition.entitledFor, workspaceId, clock.now());
      expect(await runOnce(db, clock, listed)).toEqual([]);
      expect(await returnedLinesOf(db, closed.id)).toEqual([]);
      expect(await returnedLinesOf(db, open.id)).toHaveLength(1);

      await markLifted(db, workspaceId, clock.now());
      expect(await runOnce(db, clock)).toEqual([]);
      expect(await returnedLinesOf(db, closed.id)).toHaveLength(1);
    });
  });
});
