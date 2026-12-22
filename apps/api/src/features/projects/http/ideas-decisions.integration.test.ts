/**
 * Fikirler's decisions through HTTP (D-450 §4, §6, §7, §10, plan PR 4): the shared score, Yap / Sonra / Hayır and a change of
 * one with its reasons and its `basedOn` guard, "reconsider now", a merge, and the toast's Undo of each, with who may do what
 * (owners and admins decide; members score; never a guest or a stranger), who is told, and that a decision is written in as
 * many statements for an idea with twenty people as for one with one. Time is the test's: the server's clock is moved by hand,
 * so the undo's window is crossed without waiting. Every request is the real application's, on the harness's rolled-back
 * transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  IDEA_REASON_MAX,
  IDEA_UNDO_WINDOW_MS,
  Idea,
  IdeaChange,
  IdeaDetailAnswer,
  messageId,
  revisitDay,
  type IdeaEvent,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
const ZONE = 'Europe/Istanbul';
/** The server's clock: each request a few milliseconds after the last, and a test moves it on by hand (`later`). */
let clockAt = NOW.getTime();
const nextClock = (): ReturnType<typeof fixedClock> => fixedClock(new Date((clockAt += 5)));
const later = (ms: number): void => {
  clockAt += ms;
};
const anId = (): string => messageId(new Date((clockAt += 1)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller =
  (db: Executor) =>
  async (method: string, path: string, who: SignedInUser, body?: unknown): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = { cookie: who.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };

const outcome = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: (answer.body as { error?: { code?: string } } | null)?.error?.code,
});

const fieldOf = (answer: Answer): unknown =>
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } } | null)?.error
      ?.details?.fields ?? {},
  ).map((field) => field.split('/')[0])[0];

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  /** The owner and an admin: they decide. */
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  /** Two members: Mel captures, May votes. */
  readonly mel: SignedInUser;
  readonly may: SignedInUser;
  /** A guest let into projects: never into its ideas. */
  readonly gul: SignedInUser;
  /** The owner of another workspace. */
  readonly stranger: SignedInUser;
  readonly ideas: string;
  readonly elsewhere: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  clockAt = NOW.getTime();
  const call = caller(db);
  const [oz, ada, mel, may, gul, stranger] = await Promise.all(
    ['oz', 'ada', 'mel', 'may', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  if (
    oz === undefined ||
    ada === undefined ||
    mel === undefined ||
    may === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('six people');
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Karar', slug: aUniqueSlug('dc'), time_zone: ZONE })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      { workspace_id: workspace, user_id: may.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const { id: elsewhere } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('dc2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: elsewhere, user_id: stranger.userId, role: 'owner' })
    .execute();
  return {
    db,
    call,
    oz,
    ada,
    mel,
    may,
    gul,
    stranger,
    ideas: `/api/workspaces/${workspace}/ideas`,
    elsewhere: `/api/workspaces/${elsewhere}/ideas`,
  };
};

/** Captures an idea as `who` (Mel by default) and answers it. */
const captured = async (
  world: World,
  title: string,
  who: SignedInUser = world.mel,
  path: string = world.ideas,
  detail: Record<string, unknown> = { kind: 'idea' },
): Promise<Idea> => {
  const answer = await world.call('POST', path, who, { id: anId(), title, detail, source: 'web' });
  expect(answer.status).toBe(201);
  return answer.body as Idea;
};

const detailOf = async (world: World, ideaId: string): Promise<IdeaDetailAnswer> => {
  const answer = await world.call('GET', `${world.ideas}/${ideaId}`, world.mel);
  expect(answer.status).toBe(200);
  expect(Value.Check(IdeaDetailAnswer, answer.body)).toBe(true);
  return answer.body as IdeaDetailAnswer;
};

const linesOf = async (world: World, ideaId: string): Promise<IdeaEvent[]> =>
  (await detailOf(world, ideaId)).events;

const decide = async (
  world: World,
  ideaId: string,
  body: Record<string, unknown>,
  who: SignedInUser = world.oz,
): Promise<Answer> => await world.call('POST', `${world.ideas}/${ideaId}/decision`, who, body);

/** A decision that must be taken: its answer, checked against the contract. */
const decided = async (
  world: World,
  ideaId: string,
  body: Record<string, unknown>,
  who: SignedInUser = world.oz,
): Promise<IdeaChange> => {
  const answer = await decide(world, ideaId, body, who);
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  expect(Value.Check(IdeaChange, answer.body)).toBe(true);
  return answer.body as IdeaChange;
};

const undo = async (
  world: World,
  ideaId: string,
  eventId: string,
  who: SignedInUser = world.oz,
): Promise<Answer> => await world.call('POST', `${world.ideas}/${ideaId}/undo`, who, { eventId });

const decisionOf = (idea: Idea): Extract<Idea['state'], { status: 'decided' }>['decision'] => {
  if (idea.state.status !== 'decided') throw new Error(`${idea.title} is ${idea.state.status}`);
  return idea.state.decision;
};

/** The day a Sonra returns on. */
const revisitOnOf = (idea: Idea): string => {
  const decision = decisionOf(idea);
  if (decision.value !== 'later') throw new Error(`${idea.title} is no Sonra`);
  return decision.revisitOn;
};

const noticesOf = async (
  db: Executor,
  ideaId: string,
  kind: string,
): Promise<readonly { recipient: string }[]> =>
  (
    await sql<{ recipient: string }>`
      select user_id::text as recipient from inbox_entries
       where subject_type = 'idea' and subject_id = ${ideaId} and kind = ${kind} order by user_id`.execute(
      db,
    )
  ).rows;

const peopleOf = async (
  db: Executor,
  table: 'idea_votes' | 'idea_followers',
  ideaId: string,
): Promise<string[]> =>
  (await db.selectFrom(table).select('user_id').where('idea_id', '=', ideaId).execute()).map(
    (row) => row.user_id,
  );

const sorted = (ids: readonly string[]): string[] => [...ids].sort();

describe('integration: who may score and decide on ideas (D-450 §2)', () => {
  test('a member scores; only an owner or an admin decides, reconsiders, merges and undoes, refused before the body', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Karanlık tema');
      const other = await captured(world, 'Koyu tema');
      const score = { impact: 3, effort: 1, confidence: 2 };
      expect(
        (await world.call('PUT', `${world.ideas}/${idea.id}/score`, world.may, score)).status,
      ).toBe(200);
      for (const [route, body] of [
        ['decision', { value: 'do', basedOn: null }],
        ['reconsider', undefined],
        ['merge', { into: other.id }],
        ['undo', { eventId: anId() }],
      ] as const) {
        const path = `${world.ideas}/${idea.id}/${route}`;
        // A member is refused whatever is sent, a malformed body included: authority is settled first.
        expect(outcome(await world.call('POST', path, world.mel, body))).toEqual({
          status: 403,
          code: 'IDEA_DECIDERS_ONLY',
        });
        expect(outcome(await world.call('POST', path, world.may, { nonsense: true }))).toEqual({
          status: 403,
          code: 'IDEA_DECIDERS_ONLY',
        });
        expect(outcome(await world.call('POST', path, world.gul, body))).toEqual({
          status: 403,
          code: 'FORBIDDEN',
        });
        expect(outcome(await world.call('POST', path, world.stranger, body))).toEqual({
          status: 404,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      expect(
        outcome(await world.call('PUT', `${world.ideas}/${idea.id}/score`, world.gul, score)),
      ).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      // An admin decides as an owner does; nothing a refusal above was sent was written.
      const yap = await decided(world, idea.id, { value: 'do', basedOn: null }, world.ada);
      expect(decisionOf(yap.idea)).toMatchObject({ value: 'do', decidedBy: world.ada.userId });
      expect((await linesOf(world, idea.id)).map((line) => line.kind)).toEqual([
        'captured',
        'scored',
        'decided',
      ]);
    });
  });

  test('another workspace’s idea, by id or through a crossing path, is 404 IDEA_NOT_FOUND; its line cannot be undone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await captured(world, 'Benim');
      const theirs = await captured(world, 'Onların', world.stranger, world.elsewhere);
      const theirLine = (
        await world.call('POST', `${world.elsewhere}/${theirs.id}/decision`, world.stranger, {
          value: 'do',
          basedOn: null,
        })
      ).body as IdeaChange;
      for (const [method, route, body] of [
        ['PUT', 'score', { impact: 1, effort: 1, confidence: 1 }],
        ['POST', 'decision', { value: 'do', basedOn: null }],
        ['POST', 'reconsider', undefined],
        ['POST', 'merge', { into: mine.id }],
        ['POST', 'undo', { eventId: theirLine.eventId }],
      ] as const)
        expect(
          outcome(await world.call(method, `${world.ideas}/${theirs.id}/${route}`, world.oz, body)),
        ).toEqual({ status: 404, code: 'IDEA_NOT_FOUND' });
      // Into another workspace's idea, and an undo of its line named through one of ours.
      expect(
        outcome(
          await world.call('POST', `${world.ideas}/${mine.id}/merge`, world.oz, {
            into: theirs.id,
          }),
        ),
      ).toEqual({ status: 404, code: 'IDEA_NOT_FOUND' });
      expect(outcome(await undo(world, mine.id, theirLine.eventId))).toEqual({
        status: 409,
        code: 'IDEA_UNDO_UNAVAILABLE',
      });
      const stillTheirs = await world.call(
        'GET',
        `${world.elsewhere}/${theirs.id}`,
        world.stranger,
      );
      expect(decisionOf((stillTheirs.body as IdeaDetailAnswer).idea).value).toBe('do');
    });
  });
});

describe('integration: the shared score (D-450 §4)', () => {
  test('a new idea is evaluating once scored; each change is a line, the same score again none; a merged idea is not scored', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Hızlı arama');
      const path = `${world.ideas}/${idea.id}/score`;
      const first = await world.call('PUT', path, world.may, {
        impact: 3,
        effort: 1,
        confidence: 2,
      });
      expect(first.status).toBe(200);
      expect(Value.Check(Idea, first.body)).toBe(true);
      expect(first.body).toMatchObject({
        state: { status: 'evaluating' },
        score: { impact: 3, effort: 1, confidence: 2, scoredBy: world.may.userId },
      });
      expect(
        (await world.call('PUT', path, world.mel, { impact: 3, effort: 1, confidence: 2 })).status,
      ).toBe(200);
      expect(
        (await world.call('PUT', path, world.oz, { impact: 2, effort: 3, confidence: 1 })).status,
      ).toBe(200);
      const scored = (await linesOf(world, idea.id)).filter((line) => line.kind === 'scored');
      expect(scored.map((line) => [line.from, line.to, line.actorId])).toEqual([
        [null, '3/1/2', world.may.userId],
        ['3/1/2', '2/3/1', world.oz.userId],
      ]);
      for (const bad of [
        { impact: 4, effort: 1, confidence: 1 },
        { impact: 1, effort: 1 },
        { impact: 1, effort: 1, confidence: 1, extra: 1 },
      ])
        expect(outcome(await world.call('PUT', path, world.may, bad)).status).toBe(400);
      const into = await captured(world, 'Arama');
      await world.call('POST', `${world.ideas}/${idea.id}/merge`, world.oz, { into: into.id });
      expect(
        outcome(await world.call('PUT', path, world.may, { impact: 1, effort: 1, confidence: 1 })),
      ).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
    });
  });
});

describe('integration: Yap, Sonra and Hayır (D-450 §6, §7)', () => {
  test('straight from new; a reason on Sonra and Hayır, optional on Yap, at most 500 characters; Sonra has its day in the workspace’s zone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const bug = await captured(world, 'Giriş düğmesi çalışmıyor', world.mel, world.ideas, {
        kind: 'bug',
        severity: 'critical',
      });
      const yap = await decided(world, bug.id, { value: 'do', basedOn: null });
      expect(decisionOf(yap.idea)).toEqual({
        value: 'do',
        reason: null,
        eventId: yap.eventId,
        decidedBy: world.oz.userId,
        decidedAt: yap.idea.updatedAt,
      });
      const [line] = (await linesOf(world, bug.id)).filter((each) => each.kind === 'decided');
      expect(line).toMatchObject({ id: yap.eventId, from: 'new', to: 'do', reason: null });

      const idea = await captured(world, 'Çevrimdışı kip');
      for (const [body, field] of [
        [{ value: 'no', basedOn: null }, 'reason'],
        [{ value: 'later', reason: 'Bekleyebilir', basedOn: null }, 'revisitIn'],
        [{ value: 'later', revisitIn: '1m', basedOn: null }, 'reason'],
        [{ value: 'later', reason: 'Bekleyebilir', revisitIn: '1y', basedOn: null }, 'revisitIn'],
        [{ value: 'no', reason: 'x'.repeat(IDEA_REASON_MAX + 1), basedOn: null }, 'reason'],
        [{ value: 'no', reason: '', basedOn: null }, 'reason'],
        [{ value: 'no', reason: '   ', basedOn: null }, 'reason'],
        [{ value: 'later', reason: '\u200B\n', revisitIn: '2w', basedOn: null }, 'reason'],
        [{ value: 'do', reason: ' ', basedOn: null }, 'reason'],
        [{ value: 'do' }, 'basedOn'],
      ] as const) {
        const answer = await decide(world, idea.id, body);
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(fieldOf(answer)).toBe(field);
      }
      const reason = 'Şimdilik değil: İstanbul ekibi ılık bakıyor 🙂';
      const sonra = await decided(world, idea.id, {
        value: 'later',
        reason,
        revisitIn: '1m',
        basedOn: null,
      });
      const decidedAt = decisionOf(sonra.idea).decidedAt;
      expect(decisionOf(sonra.idea)).toMatchObject({
        value: 'later',
        reason,
        revisitOn: revisitDay(decidedAt, ZONE, '1m'),
      });
      // 2026-09-09 in Istanbul, a month on.
      expect(decisionOf(sonra.idea)).toMatchObject({ revisitOn: '2026-10-09' });
      const hayir = await captured(world, 'Kendi sohbet sunucumuz');
      expect(
        decisionOf(
          (await decided(world, hayir.id, { value: 'no', reason: 'Kapsam dışı', basedOn: null }))
            .idea,
        ),
      ).toMatchObject({ value: 'no', reason: 'Kapsam dışı' });
    });
  });

  test('a change needs a reason and the decision the client saw; it is written as decision_changed, and the work it became is left as it was', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Takvim eşleme');
      const hayir = await decided(world, idea.id, {
        value: 'no',
        reason: 'Gerek yok',
        basedOn: null,
      });
      // A first decision over one the client did not see, and a change naming none.
      for (const basedOn of [null, anId()]) {
        const stale = await decide(
          world,
          idea.id,
          { value: 'do', reason: 'Gerek var', basedOn },
          world.ada,
        );
        expect(outcome(stale)).toEqual({ status: 409, code: 'IDEA_DECISION_CHANGED' });
        expect(
          (stale.body as { error: { details: { eventId: unknown } } }).error.details.eventId,
        ).toBe(hayir.eventId);
      }
      const unexplained = await decide(world, idea.id, { value: 'do', basedOn: hayir.eventId });
      expect(outcome(unexplained)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(unexplained)).toBe('reason');

      // Work the idea became (as a convert will make it, plan PR 5): a change leaves it open.
      const { id: projectId } = (
        await world.call('POST', world.ideas.replace('/ideas', '/projects'), world.oz, {
          templateId: 'simple-list',
          name: 'Fikirden',
        })
      ).body as { id: string };
      const { id: itemId } = (
        await world.call('POST', world.ideas.replace('/ideas', '/work-items'), world.oz, {
          title: 'Eşleme',
          projectId,
        })
      ).body as { id: string };
      const workspaceId = world.ideas.split('/')[3] ?? '';
      await db
        .insertInto('idea_work_items')
        .values({ workspace_id: workspaceId, idea_id: idea.id, work_item_id: itemId })
        .execute();

      const yap = await decided(
        world,
        idea.id,
        { value: 'do', reason: 'Müşteriler istedi', basedOn: hayir.eventId },
        world.ada,
      );
      expect(yap.eventId).not.toBe(hayir.eventId);
      expect(decisionOf(yap.idea)).toMatchObject({
        value: 'do',
        reason: 'Müşteriler istedi',
        eventId: yap.eventId,
      });
      const sonra = await decided(world, idea.id, {
        value: 'later',
        reason: 'Önce ödeme',
        revisitIn: '2w',
        basedOn: yap.eventId,
      });
      expect(sonra.idea.works).toEqual([
        { itemId, state: 'open', started: false, finishedAt: null },
      ]);
      const changes = (await linesOf(world, idea.id)).filter((line) => line.kind !== 'captured');
      expect(changes.map((line) => [line.kind, line.from, line.to, line.reason])).toEqual([
        ['decided', 'new', 'no', 'Gerek yok'],
        ['decision_changed', 'no', 'do', 'Müşteriler istedi'],
        ['decision_changed', 'do', 'later', 'Önce ödeme'],
      ]);
      const item = await db
        .selectFrom('work_items')
        .select('state')
        .where('id', '=', itemId)
        .executeTakeFirstOrThrow();
      expect(item.state).toBe('open');
    });
  });

  test('the same decision sent again after its answer was lost is answered with it, one line; a merged idea is not decided', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Tekrar');
      const body = { value: 'no', reason: 'Gerek yok', basedOn: null };
      const first = await decided(world, idea.id, body);
      const again = await decided(world, idea.id, body);
      expect(again.eventId).toBe(first.eventId);
      expect(
        (await linesOf(world, idea.id)).filter((line) => line.kind === 'decided'),
      ).toHaveLength(1);
      // Another decider sending the same is not the same request.
      expect(outcome(await decide(world, idea.id, body, world.ada))).toEqual({
        status: 409,
        code: 'IDEA_DECISION_CHANGED',
      });
      // Nor is a Sonra sent again with another day.
      const later = await captured(world, 'Sonraki');
      const sonra = { value: 'later', reason: 'Bekleyebilir', revisitIn: '2w', basedOn: null };
      const once = await decided(world, later.id, sonra);
      expect((await decided(world, later.id, sonra)).eventId).toBe(once.eventId);
      expect(outcome(await decide(world, later.id, { ...sonra, revisitIn: '3m' }))).toEqual({
        status: 409,
        code: 'IDEA_DECISION_CHANGED',
      });
      const merged = await captured(world, 'Birleşen');
      const kept = await captured(world, 'Kalan');
      await world.call('POST', `${world.ideas}/${merged.id}/merge`, world.oz, { into: kept.id });
      expect(outcome(await decide(world, merged.id, { value: 'do', basedOn: null }))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
    });
  });

  test('its author, voters and followers are told, but not the decider nor a guest; an undone decision’s notice stays', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Bildirim');
      await world.call('PUT', `${world.ideas}/${idea.id}/vote`, world.may);
      await world.call('PUT', `${world.ideas}/${idea.id}/follow`, world.ada);
      await world.call('PUT', `${world.ideas}/${idea.id}/vote`, world.oz);
      const yap = await decided(world, idea.id, { value: 'do', basedOn: null });
      expect(await noticesOf(db, idea.id, 'idea_decided')).toEqual(
        sorted([world.mel.userId, world.may.userId, world.ada.userId]).map((recipient) => ({
          recipient,
        })),
      );
      expect((await undo(world, idea.id, yap.eventId)).status).toBe(200);
      expect(await noticesOf(db, idea.id, 'idea_decided')).toHaveLength(3);
    });
  });
});

describe('integration: Sonra comes back now (D-450 §7)', () => {
  test('reconsider brings a Sonra back with its old reason, marked returned, its author told; anything but a Sonra is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Sesli not');
      const path = `${world.ideas}/${idea.id}/reconsider`;
      expect(outcome(await world.call('POST', path, world.oz))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      await decided(world, idea.id, {
        value: 'later',
        reason: 'Bütçe yok',
        revisitIn: '3m',
        basedOn: null,
      });
      const answer = await world.call('POST', path, world.ada);
      expect(answer.status).toBe(200);
      expect(Value.Check(IdeaChange, answer.body)).toBe(true);
      const back = answer.body as IdeaChange;
      expect(back.idea.state).toEqual({ status: 'evaluating' });
      expect(back.idea.returnedAt).not.toBeNull();
      const line = (await linesOf(world, idea.id)).at(-1);
      expect(line).toMatchObject({
        id: back.eventId,
        kind: 'reconsidered',
        from: 'later',
        to: 'evaluating',
        reason: 'Bütçe yok',
        actorId: world.ada.userId,
      });
      expect(await noticesOf(db, idea.id, 'idea_returned')).toEqual([
        { recipient: world.mel.userId },
      ]);
      // Sent again after its answer was lost: the same line. The one who brought it back has seen it; the owner has not.
      expect(((await world.call('POST', path, world.ada)).body as IdeaChange).eventId).toBe(
        back.eventId,
      );
      expect((await world.call('GET', `${world.ideas}/summary`, world.ada)).body).toEqual({
        unseen: 0,
      });
      expect((await world.call('GET', `${world.ideas}/summary`, world.oz)).body).toEqual({
        unseen: 1,
      });
      const yap = await decided(world, idea.id, { value: 'do', basedOn: null });
      expect(outcome(await world.call('POST', path, world.ada))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      expect(yap.idea.state.status).toBe('decided');
    });
  });
});

describe('integration: the toast’s Undo (D-450 §6, §10)', () => {
  test('a first decision goes back to where the idea was; an undo sent again is answered with the idea, one undone line', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Geri al');
      await world.call('PUT', `${world.ideas}/${idea.id}/score`, world.may, {
        impact: 2,
        effort: 2,
        confidence: 2,
      });
      const hayir = await decided(world, idea.id, { value: 'no', reason: 'Yanlış', basedOn: null });
      const first = await undo(world, idea.id, hayir.eventId);
      expect(outcome(first)).toEqual({ status: 200, code: undefined });
      expect(Value.Check(Idea, first.body)).toBe(true);
      expect((first.body as Idea).state).toEqual({ status: 'evaluating' });
      const again = await undo(world, idea.id, hayir.eventId);
      expect(again.status).toBe(200);
      const lines = await linesOf(world, idea.id);
      expect(lines.filter((line) => line.kind === 'undone').map((line) => line.from)).toEqual([
        'decided',
      ]);
      // Decided anew from evaluating, as if the undone one never was.
      expect(
        (await decided(world, idea.id, { value: 'do', basedOn: null })).idea.state.status,
      ).toBe('decided');
    });
  });

  test('a change undone puts the decision before it back, and a client that saw the undone one is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Değişen karar');
      const sonra = await decided(world, idea.id, {
        value: 'later',
        reason: 'Sonra bakarız',
        revisitIn: '2w',
        basedOn: null,
      });
      const yap = await decided(world, idea.id, {
        value: 'do',
        reason: 'Fikrim değişti',
        basedOn: sonra.eventId,
      });
      const undone = await undo(world, idea.id, yap.eventId);
      expect(undone.status).toBe(200);
      const restored = decisionOf(undone.body as Idea);
      expect(restored).toMatchObject({
        value: 'later',
        reason: 'Sonra bakarız',
        revisitOn: revisitOnOf(sonra.idea),
        decidedAt: decisionOf(sonra.idea).decidedAt,
      });
      // The decision held now was written back by the undo: that line is the one to name.
      const undoLine = (await linesOf(world, idea.id)).at(-1);
      expect(undoLine).toMatchObject({ kind: 'undone', from: 'decision_changed' });
      expect(restored.eventId).toBe(undoLine?.id ?? '');
      for (const basedOn of [yap.eventId, sonra.eventId])
        expect(
          outcome(await decide(world, idea.id, { value: 'no', reason: 'Hayır', basedOn })),
        ).toEqual({ status: 409, code: 'IDEA_DECISION_CHANGED' });
      expect(
        (await decided(world, idea.id, { value: 'no', reason: 'Hayır', basedOn: restored.eventId }))
          .idea.state.status,
      ).toBe('decided');
    });
  });

  test('a "reconsider now" undone is a Sonra again on its day', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Geri gelen');
      const sonra = await decided(world, idea.id, {
        value: 'later',
        reason: 'Bekle',
        revisitIn: '1m',
        basedOn: null,
      });
      const back = (await world.call('POST', `${world.ideas}/${idea.id}/reconsider`, world.oz))
        .body as IdeaChange;
      const undone = await undo(world, idea.id, back.eventId);
      expect(undone.status).toBe(200);
      expect(decisionOf(undone.body as Idea)).toMatchObject({
        value: 'later',
        reason: 'Bekle',
        revisitOn: revisitOnOf(sonra.idea),
      });
      expect((undone.body as Idea).returnedAt).toBeNull();
    });
  });

  test('only the latest line, by whoever wrote it, within the window by the server’s clock; anything else changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Pencere');
      const yap = await decided(world, idea.id, { value: 'do', basedOn: null });
      // Somebody else's.
      expect(outcome(await undo(world, idea.id, yap.eventId, world.ada))).toEqual({
        status: 409,
        code: 'IDEA_UNDO_UNAVAILABLE',
      });
      // A line no undo belongs to (the capture), and a line that is not there.
      const captureLine = (await linesOf(world, idea.id))[0]?.id ?? '';
      expect(outcome(await undo(world, idea.id, captureLine)).code).toBe('IDEA_UNDO_UNAVAILABLE');
      expect(outcome(await undo(world, idea.id, anId())).code).toBe('IDEA_UNDO_UNAVAILABLE');
      // Just inside the window: undone.
      later(IDEA_UNDO_WINDOW_MS - 100);
      expect((await undo(world, idea.id, yap.eventId)).status).toBe(200);

      const sonra = await decided(world, idea.id, {
        value: 'later',
        reason: 'Bekle',
        revisitIn: '2w',
        basedOn: null,
      });
      later(IDEA_UNDO_WINDOW_MS + 1);
      expect(outcome(await undo(world, idea.id, sonra.eventId))).toEqual({
        status: 409,
        code: 'IDEA_UNDO_UNAVAILABLE',
      });

      const other = await captured(world, 'Sonradan puanlanan');
      const hayir = await decided(world, other.id, { value: 'no', reason: 'Yok', basedOn: null });
      await world.call('PUT', `${world.ideas}/${other.id}/score`, world.may, {
        impact: 1,
        effort: 1,
        confidence: 1,
      });
      expect(outcome(await undo(world, other.id, hayir.eventId))).toEqual({
        status: 409,
        code: 'IDEA_UNDO_UNAVAILABLE',
      });
      expect(decisionOf((await detailOf(world, other.id)).idea).value).toBe('no');
      expect(decisionOf((await detailOf(world, idea.id)).idea).value).toBe('later');
    });
  });
});

describe('integration: merging an idea into another (D-450 §10)', () => {
  test('voters and followers united, notes left where they are, both histories written; its undo takes back exactly what it added', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const merged = await captured(world, 'Koyu mod');
      const kept = await captured(world, 'Karanlık tema', world.may);
      await world.call('POST', `${world.ideas}/${merged.id}/notes`, world.ada, {
        id: anId(),
        body: 'Gözü yormasın',
      });
      for (const who of [world.may, world.ada])
        await world.call('PUT', `${world.ideas}/${merged.id}/vote`, who);
      await world.call('PUT', `${world.ideas}/${kept.id}/vote`, world.may);
      const keptVotesBefore = await peopleOf(db, 'idea_votes', kept.id);
      const keptFollowersBefore = await peopleOf(db, 'idea_followers', kept.id);

      const answer = await world.call('POST', `${world.ideas}/${merged.id}/merge`, world.oz, {
        into: kept.id,
      });
      expect(answer.status).toBe(200);
      expect(Value.Check(IdeaChange, answer.body)).toBe(true);
      const merge = answer.body as IdeaChange;
      expect(merge.idea.id).toBe(kept.id);
      expect(merge.idea.voteCount).toBe(2);
      expect(sorted(await peopleOf(db, 'idea_votes', kept.id))).toEqual(
        sorted([world.may.userId, world.ada.userId]),
      );
      expect(sorted(await peopleOf(db, 'idea_followers', kept.id))).toEqual(
        sorted([world.may.userId, world.mel.userId]),
      );
      const mergedNow = await detailOf(world, merged.id);
      expect(mergedNow.idea.state).toEqual({ status: 'merged', mergedIntoId: kept.id });
      expect(mergedNow.notes).toHaveLength(1);
      expect(mergedNow.events.at(-1)).toMatchObject({
        kind: 'merged_into',
        from: 'evaluating',
        to: 'merged',
        otherIdeaId: kept.id,
      });
      expect((await linesOf(world, kept.id)).at(-1)).toMatchObject({
        id: merge.eventId,
        kind: 'merged_from',
        otherIdeaId: merged.id,
      });
      // Sent again after its answer was lost: the same merge.
      const again = await world.call('POST', `${world.ideas}/${merged.id}/merge`, world.oz, {
        into: kept.id,
      });
      expect((again.body as IdeaChange).eventId).toBe(merge.eventId);

      const undone = await undo(world, kept.id, merge.eventId);
      expect(undone.status).toBe(200);
      expect(sorted(await peopleOf(db, 'idea_votes', kept.id))).toEqual(sorted(keptVotesBefore));
      expect(sorted(await peopleOf(db, 'idea_followers', kept.id))).toEqual(
        sorted(keptFollowersBefore),
      );
      const mergedBack = await detailOf(world, merged.id);
      expect(mergedBack.idea.state).toEqual({ status: 'evaluating' });
      expect(mergedBack.idea.voteCount).toBe(2);
      expect(mergedBack.events.at(-1)).toMatchObject({ kind: 'undone', from: 'merged_into' });
      expect((await linesOf(world, kept.id)).at(-1)).toMatchObject({
        kind: 'undone',
        from: 'merged_from',
      });
    });
  });

  test('only an idea awaiting a decision is merged, never into itself, a merged idea or in a cycle', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const first = await captured(world, 'Bir');
      const second = await captured(world, 'İki');
      const third = await captured(world, 'Üç');
      const merge = async (from: Idea, into: string): Promise<Answer> =>
        await world.call('POST', `${world.ideas}/${from.id}/merge`, world.oz, { into });
      const intoItself = await merge(first, first.id);
      expect(outcome(intoItself)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(intoItself)).toBe('into');
      expect(outcome(await merge(first, anId())).code).toBe('IDEA_NOT_FOUND');
      expect((await merge(first, second.id)).status).toBe(200);
      // Back the other way: the idea it would go into is merged.
      expect(outcome(await merge(second, first.id))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      expect(outcome(await merge(third, first.id))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      // A decided idea is not merged, but an idea may be merged into a decided one.
      await decided(world, third.id, { value: 'do', basedOn: null });
      expect(outcome(await merge(third, second.id))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      const fourth = await captured(world, 'Dört');
      expect((await merge(fourth, third.id)).status).toBe(200);
      // A merged idea's undo is on the idea kept: through the merged one there is none.
      const mergedLine = (await linesOf(world, fourth.id)).at(-1)?.id ?? '';
      expect(outcome(await undo(world, fourth.id, mergedLine)).code).toBe('IDEA_UNDO_UNAVAILABLE');
    });
  });
});

describe('integration: a decision is written in a fixed number of statements', () => {
  test('as many for an idea with twenty voters and followers as for one with one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const workspaceId = world.ideas.split('/')[3] ?? '';
      const counted = async (ideaId: string): Promise<number> => {
        const { db: counting, count } = countStatements(db);
        const answer = await caller(counting)(
          'POST',
          `${world.ideas}/${ideaId}/decision`,
          world.oz,
          {
            value: 'do',
            basedOn: null,
          },
        );
        expect(answer.status).toBe(200);
        return count();
      };
      // The owner's session is touched on its first request: before the counting.
      expect((await world.call('GET', `${world.ideas}/summary`, world.oz)).status).toBe(200);
      const small = await captured(world, 'Az kişi');
      await world.call('PUT', `${world.ideas}/${small.id}/vote`, world.may);
      const crowded = await captured(world, 'Çok kişi');
      const people = await Promise.all(
        Array.from(
          { length: 20 },
          async (_, at) => await aSignedInUser(db, nextClock(), `kalabalik${String(at)}`),
        ),
      );
      await db
        .insertInto('workspace_members')
        .values(
          people.map((person) => ({
            workspace_id: workspaceId,
            user_id: person.userId,
            role: 'member',
          })),
        )
        .execute();
      for (const table of ['idea_votes', 'idea_followers'] as const)
        await db
          .insertInto(table)
          .values(
            people.map((person) => ({
              workspace_id: workspaceId,
              idea_id: crowded.id,
              user_id: person.userId,
            })),
          )
          .execute();
      const forOne = await counted(small.id);
      const forTwenty = await counted(crowded.id);
      expect(forTwenty).toBe(forOne);
      expect(await noticesOf(db, crowded.id, 'idea_decided')).toHaveLength(21);
    });
  });
});
