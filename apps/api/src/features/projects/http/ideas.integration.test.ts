/**
 * Fikirler through HTTP (D-450, plan PR 3): who may read and write ideas (owners, admins and members alike; never a guest, never a
 * stranger), a capture's number and its idempotence by the client's id, the limits of what is captured, a view's page in each
 * order with its keyset cursor, an idea by its id or its key with its notes and history, the work it became as `ideaStage` reads
 * it, a person's own vote, follow and seen mark, notes, the rail's count, and that a page is read in the same number of
 * statements for one idea as for fifty. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  IDEA_NOTE_MAX,
  IDEA_STEP_MAX,
  IDEA_STEPS_MAX,
  IDEA_TITLE_MAX,
  Idea,
  IdeaDetailAnswer,
  IdeaNote,
  IdeaPage,
  IdeaSummary,
  ideaKey,
  ideaScore,
  ideaStage,
  messageId,
  type IdeaLevel,
  type IdeaSort,
  type IdeaWork,
  type ProjectDetail,
  type WorkItem,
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
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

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
  /** The owner and an admin: they decide, and the rail counts for them. */
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  /** Two members. */
  readonly mel: SignedInUser;
  readonly may: SignedInUser;
  /** A guest let into projects: never into its ideas. */
  readonly gul: SignedInUser;
  /** The owner of another workspace. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly elsewhere: string;
  /** `/api/workspaces/:workspace/ideas`. */
  readonly ideas: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Fikir', slug: aUniqueSlug('id') })
    .returning('id')
    .executeTakeFirstOrThrow();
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
    .values({ name: 'Başka', slug: aUniqueSlug('id2') })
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
    workspace,
    elsewhere,
    ideas: `/api/workspaces/${workspace}/ideas`,
  };
};

const aCapture = (title: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: anId(),
  title,
  detail: { kind: 'idea' },
  source: 'web',
  ...extra,
});

/** Captures an idea as `who` and answers it; the capture must make it. */
const captured = async (
  world: World,
  title: string,
  who: SignedInUser = world.mel,
  extra: Record<string, unknown> = {},
  path: string = world.ideas,
): Promise<Idea> => {
  const answer = await world.call('POST', path, who, aCapture(title, extra));
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  expect(Value.Check(Idea, answer.body)).toBe(true);
  return answer.body as Idea;
};

const page = async (
  world: World,
  query: string,
  who: SignedInUser = world.mel,
): Promise<IdeaPage> => {
  const answer = await world.call('GET', `${world.ideas}?${query}`, who);
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  expect(Value.Check(IdeaPage, answer.body)).toBe(true);
  return answer.body as IdeaPage;
};

/** Every idea of a view in an order, read a page of `limit` at a time through the cursor. */
const allPages = async (world: World, query: string, limit: number): Promise<Idea[]> => {
  const read: Idea[] = [];
  let cursor: string | null = null;
  do {
    const next: IdeaPage = await page(
      world,
      `${query}&limit=${String(limit)}${cursor === null ? '' : `&cursor=${cursor}`}`,
    );
    read.push(...next.data);
    cursor = next.nextCursor;
  } while (cursor !== null);
  return read;
};

const summaryOf = async (world: World, who: SignedInUser): Promise<number> => {
  const answer = await world.call('GET', `${world.ideas}/summary`, who);
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  expect(Value.Check(IdeaSummary, answer.body)).toBe(true);
  return (answer.body as IdeaSummary).unseen;
};

const detailOf = async (
  world: World,
  name: string,
  who: SignedInUser = world.mel,
): Promise<IdeaDetailAnswer> => {
  const answer = await world.call('GET', `${world.ideas}/${name}`, who);
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  expect(Value.Check(IdeaDetailAnswer, answer.body)).toBe(true);
  return answer.body as IdeaDetailAnswer;
};

/** An idea's stored decision, written as the decisions' change (PR 4) will: the columns and the history line. */
const decide = async (
  world: World,
  ideaId: string,
  value: 'do' | 'later' | 'no',
  at: Date = NOW,
): Promise<string> => {
  const eventId = anId();
  await world.db
    .updateTable('ideas')
    .set({
      status: 'decided',
      decision: value,
      decision_reason: value === 'do' ? null : 'Şimdilik değil',
      decided_by: world.oz.userId,
      decided_at: at,
      revisit_on: value === 'later' ? '2027-01-20' : null,
    })
    .where('id', '=', ideaId)
    .execute();
  await world.db
    .insertInto('idea_events')
    .values({
      id: eventId,
      workspace_id: world.workspace,
      idea_id: ideaId,
      kind: 'decided',
      actor_id: world.oz.userId,
      to_value: value,
      occurred_at: at,
    })
    .execute();
  return eventId;
};

describe('integration: who may reach Fikirler', () => {
  type Asked = readonly [method: string, path: string, body: unknown];
  const routesOf = (world: World, idea: Idea): readonly Asked[] => [
    ['GET', `${world.ideas}?view=awaiting`, undefined],
    ['GET', `${world.ideas}/summary`, undefined],
    ['GET', `${world.ideas}/${idea.id}`, undefined],
    ['GET', `${world.ideas}/${ideaKey(idea.number)}`, undefined],
    ['PUT', `${world.ideas}/${idea.id}/vote`, undefined],
    ['DELETE', `${world.ideas}/${idea.id}/vote`, undefined],
    ['PUT', `${world.ideas}/${idea.id}/follow`, undefined],
    ['DELETE', `${world.ideas}/${idea.id}/follow`, undefined],
    ['PUT', `${world.ideas}/${idea.id}/seen`, undefined],
  ];
  const ideasKept = async (world: World): Promise<number> => {
    const { count } = await world.db
      .selectFrom('ideas')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('workspace_id', '=', world.workspace)
      .executeTakeFirstOrThrow();
    return Number(count);
  };

  test.each([
    ['the owner', 'oz'],
    ['an admin', 'ada'],
    ['a member, the idea’s author', 'mel'],
    ['another member', 'may'],
  ] as const)('%s reads and writes', async (_who, name) => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Koyu tema');
      const who = world[name];
      for (const [method, path, body] of routesOf(world, idea))
        expect([method, path, (await world.call(method, path, who, body)).status < 300]).toEqual([
          method,
          path,
          true,
        ]);
      await captured(world, 'Herkes yakalar', who);
      const note = await world.call('POST', `${world.ideas}/${idea.id}/notes`, who, {
        id: anId(),
        body: 'Bir not',
      });
      expect(note.status).toBe(201);
      expect(await ideasKept(world)).toBe(2);
    });
  });

  test.each([
    ['a guest is refused every route before its body is read', 'gul', 403, 'FORBIDDEN'],
    ['a stranger finds no workspace', 'stranger', 404, 'WORKSPACE_NOT_FOUND'],
  ] as const)('%s', async (_what, name, status, code) => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Koyu tema');
      // The same refusal for a good body, a broken one, a query that breaks the contract and an id that names nothing.
      const refusals: readonly Asked[] = [
        ...routesOf(world, idea),
        ['GET', `${world.ideas}?view=everything`, undefined],
        ['GET', `${world.ideas}/F-0`, undefined],
        ['POST', world.ideas, aCapture('Misafir')],
        ['POST', world.ideas, { title: '' }],
        ['POST', `${world.ideas}/${idea.id}/notes`, { id: anId(), body: 'Misafir' }],
        ['POST', `${world.ideas}/${idea.id}/notes`, 'not json'],
      ];
      for (const [method, path, body] of refusals)
        expect([method, path, outcome(await world.call(method, path, world[name], body))]).toEqual([
          method,
          path,
          { status, code },
        ]);
      expect(await ideasKept(world)).toBe(1);
    });
  });

  test('another workspace’s idea, by its id or its key, is no idea here, read or marked', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const theirs = await captured(
        world,
        'Onların fikri',
        world.stranger,
        {},
        `/api/workspaces/${world.elsewhere}/ideas`,
      );
      for (const [method, path, body] of [
        ['GET', `${world.ideas}/${theirs.id}`, undefined],
        ['GET', `${world.ideas}/${ideaKey(theirs.number)}`, undefined],
        ['PUT', `${world.ideas}/${theirs.id}/vote`, undefined],
        ['PUT', `${world.ideas}/${theirs.id}/follow`, undefined],
        ['PUT', `${world.ideas}/${theirs.id}/seen`, undefined],
        ['POST', `${world.ideas}/${theirs.id}/notes`, { id: anId(), body: 'Sızma' }],
        ['GET', `${world.ideas}/not-an-id`, undefined],
        ['GET', `${world.ideas}/F-01`, undefined],
        ['GET', `${world.ideas}/f-1`, undefined],
        ['PUT', `${world.ideas}/F-1/vote`, undefined],
      ] as const)
        expect([method, path, outcome(await world.call(method, path, world.oz, body))]).toEqual([
          method,
          path,
          { status: 404, code: 'IDEA_NOT_FOUND' },
        ]);
      const marks = await db
        .selectFrom('idea_votes')
        .select('user_id')
        .where('idea_id', '=', theirs.id)
        .execute();
      expect(marks).toEqual([]);
    });
  });
});

describe('integration: capturing an idea', () => {
  test('is new, numbered by the workspace one after another, with its first history line; Turkish and emoji come back as sent', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const first = await captured(world, '  İzmir’de ılık ışık 🌅  ');
      const second = await captured(world, 'Iğdır', world.oz);
      const theirs = await captured(
        world,
        'Başka yerde',
        world.stranger,
        {},
        `/api/workspaces/${world.elsewhere}/ideas`,
      );
      expect([first.number, second.number, theirs.number]).toEqual([1, 2, 1]);
      expect(first).toMatchObject({
        title: 'İzmir’de ılık ışık 🌅',
        note: null,
        detail: { kind: 'idea' },
        origin: { source: 'web' },
        state: { status: 'new' },
        score: null,
        authorId: world.mel.userId,
        voteCount: 0,
        noteCount: 0,
        voted: false,
        // Its author follows it from the first (spec: "yazan otomatik izler"); another person does not.
        following: true,
        works: [],
        milestones: [],
      });
      expect((await detailOf(world, first.id, world.may)).idea.following).toBe(false);
      const detail = await detailOf(world, ideaKey(first.number));
      expect(detail.idea).toEqual(first);
      expect(detail.events.map((event) => [event.kind, event.actorId])).toEqual([
        ['captured', world.mel.userId],
      ]);
    });
  });

  test('a bug keeps its fields, steps trimmed; an idea cannot carry them', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const bug = await captured(world, 'Yazdırınca çöküyor', world.may, {
        source: 'phone',
        note: 'İki kez gördüm',
        detail: {
          kind: 'bug',
          severity: 'high',
          environment: ' Safari 19 ',
          steps: [' Aç ', 'Yazdır'],
          expected: 'Sayfa çıkar',
          actual: 'Uygulama kapanır',
        },
      });
      expect(bug.detail).toEqual({
        kind: 'bug',
        severity: 'high',
        environment: 'Safari 19',
        steps: ['Aç', 'Yazdır'],
        expected: 'Sayfa çıkar',
        actual: 'Uygulama kapanır',
      });
      expect(bug.origin).toEqual({ source: 'phone' });
      const wrong = await world.call(
        'POST',
        world.ideas,
        world.mel,
        aCapture('Fikir', { detail: { kind: 'idea', severity: 'high' } }),
      );
      expect(outcome(wrong)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    });
  });

  test('the same id again: 200 with the same idea and no new number; other content, another person or another workspace: 409, nothing written', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const body = aCapture('Tekrar', { note: 'Aynı' });
      const made = await world.call('POST', world.ideas, world.mel, body);
      expect(made.status).toBe(201);
      // A repeat whose title has other edges is the same content as kept.
      const again = await world.call('POST', world.ideas, world.mel, {
        ...body,
        title: ' Tekrar ',
      });
      expect(again).toEqual({ status: 200, body: made.body });
      for (const [who, sent, path] of [
        [world.mel, { ...body, title: 'Başka' }, world.ideas],
        [world.mel, { ...body, note: undefined }, world.ideas],
        [world.mel, { ...body, source: 'phone' }, world.ideas],
        [world.may, body, world.ideas],
        [world.stranger, body, `/api/workspaces/${world.elsewhere}/ideas`],
      ] as const)
        expect(outcome(await world.call('POST', path, who, sent))).toEqual({
          status: 409,
          code: 'IDEA_ID_REUSED',
        });
      const next = await captured(world, 'Sonraki');
      expect(next.number).toBe(2);
      const counter = await db
        .selectFrom('idea_counters')
        .select('last_number')
        .where('workspace_id', '=', world.workspace)
        .executeTakeFirstOrThrow();
      expect(counter.last_number).toBe(2);
      const theirs = await db
        .selectFrom('ideas')
        .select('id')
        .where('workspace_id', '=', world.elsewhere)
        .execute();
      expect(theirs).toEqual([]);
    });
  });

  test('a bug sent again is the same bug when its steps are, step by step as kept; other steps are another capture', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const bug = (steps: readonly string[]): Record<string, unknown> => ({
        kind: 'bug',
        severity: 'low',
        environment: 'Firefox',
        steps,
      });
      const body = aCapture('Adımlı', { detail: bug(['Aç', 'Kapat']) });
      expect((await world.call('POST', world.ideas, world.mel, body)).status).toBe(201);
      expect(
        (
          await world.call('POST', world.ideas, world.mel, {
            ...body,
            detail: bug([' Aç ', 'Kapat']),
          })
        ).status,
      ).toBe(200);
      for (const steps of [['Aç', 'Yenile'], ['Aç'], ['Kapat', 'Aç']])
        expect([
          steps,
          outcome(
            await world.call('POST', world.ideas, world.mel, { ...body, detail: bug(steps) }),
          ),
        ]).toEqual([steps, { status: 409, code: 'IDEA_ID_REUSED' }]);
    });
  });

  test('another workspace’s id is refused as any other holder, and the refusal leaves its number untaken', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const body = aCapture('Onların');
      expect(
        (await world.call('POST', `/api/workspaces/${world.elsewhere}/ideas`, world.stranger, body))
          .status,
      ).toBe(201);
      expect(outcome(await world.call('POST', world.ideas, world.mel, body))).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      expect((await captured(world, 'Bizim')).number).toBe(1);
    });
  });

  test('limits: a title of 1 to 200 characters counted as characters, a note to 10 000, 1 to 20 steps of at most 500; chat is not taken yet', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // 200 characters outside the basic plane: 400 UTF-16 units, which a schema check alone would count (`IN_CHARACTERS`).
      const wide = await world.call(
        'POST',
        world.ideas,
        world.mel,
        aCapture('🌅'.repeat(IDEA_TITLE_MAX)),
      );
      expect(wide.status).toBe(201);
      expect(Array.from((wide.body as Idea).title)).toHaveLength(IDEA_TITLE_MAX);
      await captured(world, 'ş'.repeat(IDEA_TITLE_MAX), world.mel, {
        note: 'ğ'.repeat(IDEA_NOTE_MAX),
      });
      await captured(world, 'Adımlar', world.mel, {
        detail: {
          kind: 'bug',
          steps: Array.from({ length: IDEA_STEPS_MAX }, () => 'ı'.repeat(IDEA_STEP_MAX)),
        },
      });
      const refused: readonly [Record<string, unknown>, string][] = [
        [aCapture(''), 'title'],
        [aCapture('   '), 'title'],
        [aCapture('🌅'.repeat(IDEA_TITLE_MAX + 1)), 'title'],
        [aCapture('İki\nsatır'), 'title'],
        [aCapture('Not', { note: '' }), 'note'],
        [aCapture('Not', { note: 'ğ'.repeat(IDEA_NOTE_MAX + 1) }), 'note'],
        [aCapture('Adım', { detail: { kind: 'bug', steps: [] } }), 'detail'],
        [
          aCapture('Adım', {
            detail: { kind: 'bug', steps: Array.from({ length: IDEA_STEPS_MAX + 1 }, () => 'a') },
          }),
          'detail',
        ],
        [
          aCapture('Adım', { detail: { kind: 'bug', steps: ['ı'.repeat(IDEA_STEP_MAX + 1)] } }),
          'detail',
        ],
        [aCapture('Adım', { detail: { kind: 'bug', steps: [''] } }), 'detail'],
        [aCapture('Kimlik', { id: 'not-a-uuid' }), 'id'],
        [aCapture('Kaynak', { source: 'cli' }), 'source'],
        [aCapture('Sohbet', { source: 'chat', messageId: anId() }), 'source'],
      ];
      for (const [body, field] of refused) {
        const answer = await world.call('POST', world.ideas, world.mel, body);
        expect([field, outcome(answer)]).toEqual([
          field,
          { status: 400, code: 'VALIDATION_FAILED' },
        ]);
        expect([field, fieldOf(answer)]).toEqual([field, field]);
      }
      const { count } = await db
        .selectFrom('ideas')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('workspace_id', '=', world.workspace)
        .executeTakeFirstOrThrow();
      expect(Number(count)).toBe(3);
    });
  });
});

describe('integration: reading ideas', () => {
  test('each view holds its statuses; kind and source narrow it; the lookup by message finds none it was not given', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const fresh = await captured(world, 'Yeni');
      const bug = await captured(world, 'Hata', world.may, {
        source: 'phone',
        detail: { kind: 'bug', severity: 'critical' },
      });
      const yes = await captured(world, 'Yap');
      const later = await captured(world, 'Sonra');
      const no = await captured(world, 'Hayır');
      const yesEvent = await decide(world, yes.id, 'do');
      await decide(world, later.id, 'later');
      await decide(world, no.id, 'no');
      await world.db
        .updateTable('ideas')
        .set({ status: 'merged', merged_into_id: fresh.id })
        .where('id', '=', (await captured(world, 'Birleşti')).id)
        .execute();
      const numbers = async (query: string): Promise<number[]> =>
        (await page(world, query)).data.map((idea) => idea.number);
      expect(await numbers('view=awaiting')).toEqual([bug.number, fresh.number]);
      expect(await numbers('view=decided')).toEqual([no.number, later.number, yes.number]);
      expect(await numbers('view=lifecycle')).toEqual([6, 5, 4, 3, 2, 1]);
      expect(await numbers('view=lifecycle&kind=bug')).toEqual([bug.number]);
      expect(await numbers('view=awaiting&source=phone')).toEqual([bug.number]);
      expect(await numbers('view=decided&kind=bug')).toEqual([]);
      const decided = (await page(world, 'view=decided')).data;
      const decisionOf = (idea: Idea | undefined): unknown =>
        idea?.state.status === 'decided' ? idea.state.decision : null;
      expect(decisionOf(decided[0])).toMatchObject({ value: 'no', reason: 'Şimdilik değil' });
      expect(decisionOf(decided[1])).toMatchObject({
        value: 'later',
        reason: 'Şimdilik değil',
        revisitOn: '2027-01-20',
      });
      expect(decisionOf(decided[2])).toEqual({
        value: 'do',
        reason: null,
        eventId: yesEvent,
        decidedBy: world.oz.userId,
        decidedAt: NOW.toISOString(),
      });
      expect((await page(world, `messageId=${anId()}`)).data).toEqual([]);
      for (const query of [
        '',
        'view=awaiting&messageId=' + anId(),
        'view=awaiting&sort=stage',
        'view=awaiting&cursor=5',
        'view=awaiting&limit=101',
        'view=awaiting&view=decided',
      ])
        expect([
          query,
          outcome(await world.call('GET', `${world.ideas}?${query}`, world.mel)),
        ]).toEqual([query, { status: 400, code: 'VALIDATION_FAILED' }]);
    });
  });

  test('a cursor whose key is past what the order key can hold is refused as a request that did not match, not read as a server fault', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      for (const sort of ['newest', 'severity', 'score', 'votes'])
        for (const cursor of ['2147483648:7', '9999999999:7'])
          expect([
            `${sort} ${cursor}`,
            outcome(
              await world.call(
                'GET',
                `${world.ideas}?view=awaiting&sort=${sort}&cursor=${cursor}`,
                world.mel,
              ),
            ),
          ]).toEqual([`${sort} ${cursor}`, { status: 400, code: 'VALIDATION_FAILED' }]);
      // The longest key the pattern lets through is read, as an empty page past every idea.
      for (const sort of ['newest', 'severity', 'score', 'votes'])
        expect(
          (await page(world, `view=awaiting&sort=${sort}&cursor=99999999:999999999`)).data,
        ).toEqual([]);
    });
  });

  test('every order pages through the cursor with nothing repeated or skipped, in the order its rule gives', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const severities = [null, 'low', 'critical', 'medium', 'high', null, 'critical'] as const;
      const made: Idea[] = [];
      for (const [at, severity] of severities.entries())
        made.push(
          await captured(world, `Hata ${String(at)}`, world.mel, {
            detail: severity === null ? { kind: 'bug' } : { kind: 'bug', severity },
          }),
        );
      // Votes: idea 2 has two, idea 4 one.
      for (const [idea, who] of [
        [made[2], world.oz],
        [made[2], world.ada],
        [made[4], world.may],
      ] as const)
        expect((await world.call('PUT', `${world.ideas}/${idea?.id ?? ''}/vote`, who)).status).toBe(
          204,
        );
      // Scores: idea 1 and idea 3 tie at 2.0, the medium one first; idea 5 scores 9.
      const score = async (
        idea: Idea | undefined,
        impact: number,
        effort: number,
        confidence: number,
      ): Promise<void> => {
        await world.db
          .updateTable('ideas')
          .set({ impact, effort, confidence, scored_by: world.oz.userId, scored_at: NOW })
          .where('id', '=', idea?.id ?? '')
          .execute();
      };
      await score(made[1], 2, 1, 1);
      await score(made[3], 1, 1, 2);
      await score(made[5], 3, 1, 3);
      const order = async (sort: IdeaSort): Promise<number[]> =>
        (await allPages(world, `view=awaiting&sort=${sort}`, 2)).map((idea) => idea.number);
      expect(await order('newest')).toEqual([7, 6, 5, 4, 3, 2, 1]);
      // The review queue's order (D-450 §5): critical, then high, …, each the oldest first.
      expect(await order('severity')).toEqual([3, 7, 5, 4, 2, 1, 6]);
      expect(await order('votes')).toEqual([3, 5, 7, 6, 4, 2, 1]);
      expect(await order('score')).toEqual([6, 4, 2, 7, 3, 5, 1]);
    });
  });

  test('the order by score is `ideaScore`’s, for each of the 27 scores', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const levels: readonly IdeaLevel[] = [1, 2, 3];
      const scored: { number: number; score: number }[] = [];
      for (const impact of levels)
        for (const effort of levels)
          for (const confidence of levels) {
            const idea = await captured(
              world,
              `${String(impact)}${String(effort)}${String(confidence)}`,
            );
            await world.db
              .updateTable('ideas')
              .set({ impact, effort, confidence, scored_by: world.oz.userId, scored_at: NOW })
              .where('id', '=', idea.id)
              .execute();
            scored.push({ number: idea.number, score: ideaScore(impact, effort, confidence) });
          }
      const expected = [...scored]
        .sort((a, b) => b.score - a.score || b.number - a.number)
        .map((idea) => idea.number);
      const read = await allPages(world, 'view=lifecycle&sort=score', 10);
      expect(read.map((idea) => idea.number)).toEqual(expected);
    });
  });

  test('the work an idea became, and the milestones above it, are what `ideaStage` reads', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = (
        await world.call('POST', `/api/workspaces/${world.workspace}/projects`, world.oz, {
          templateId: 'software-team',
          name: 'Sürüm',
        })
      ).body as ProjectDetail;
      const typeOf = (glyph: string): string =>
        project.types.find((type) => type.glyph === glyph)?.id ?? '';
      // The open statuses in their order: Backlog, To do, In progress, In review.
      const open = [...project.statuses]
        .filter((status) => status.category === 'open')
        .sort((a, b) => a.position - b.position);
      const make = async (body: Record<string, unknown>): Promise<WorkItem> => {
        const answer = await world.call(
          'POST',
          `/api/workspaces/${world.workspace}/work-items`,
          world.oz,
          {
            projectId: project.id,
            ...body,
          },
        );
        expect(answer.status).toBe(201);
        return answer.body as WorkItem;
      };
      const milestone = await make({ title: 'v1', typeId: typeOf('milestone') });
      const waiting = await make({
        title: 'Bekleyen',
        typeId: typeOf('task'),
        parentId: milestone.id,
      });
      const going = await make({
        title: 'Sürüyor',
        typeId: typeOf('task'),
        parentId: milestone.id,
        statusId: open[2]?.id,
      });
      const idea = await captured(world, 'Ürüne giden');
      await decide(world, idea.id, 'do');
      await world.db
        .insertInto('idea_work_items')
        .values(
          [waiting, going].map((item) => ({
            workspace_id: world.workspace,
            idea_id: idea.id,
            work_item_id: item.id,
          })),
        )
        .execute();
      const read = (await detailOf(world, idea.id)).idea;
      const works: IdeaWork[] = [
        { itemId: waiting.id, state: 'open', started: false, finishedAt: null },
        { itemId: going.id, state: 'open', started: true, finishedAt: null },
      ];
      expect(read.works).toEqual(works.sort((a, b) => a.itemId.localeCompare(b.itemId)));
      expect(read.milestones).toEqual(['open']);
      expect(read.release).toEqual({ itemId: milestone.id, title: 'v1', finishedAt: null });
      expect(ideaStage(read, read.works, read.milestones)).toBe('progress');
    });
  });

  test('a shipped idea names its release and when each work was done; work under no milestone has none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const project = (
        await world.call('POST', `/api/workspaces/${world.workspace}/projects`, world.oz, {
          templateId: 'software-team',
          name: 'Sürüm',
        })
      ).body as ProjectDetail;
      const typeOf = (glyph: string): string =>
        project.types.find((type) => type.glyph === glyph)?.id ?? '';
      const done = project.statuses.find((status) => status.category === 'done')?.id;
      const make = async (body: Record<string, unknown>): Promise<WorkItem> => {
        const answer = await world.call(
          'POST',
          `/api/workspaces/${world.workspace}/work-items`,
          world.oz,
          { projectId: project.id, typeId: typeOf('task'), ...body },
        );
        expect(answer.status).toBe(201);
        return answer.body as WorkItem;
      };
      const finish = async (item: WorkItem, at: string): Promise<void> => {
        const answer = await world.call(
          'PATCH',
          `/api/workspaces/${world.workspace}/work-items/${item.id}`,
          world.oz,
          { status: done },
        );
        expect(answer.status).toBe(200);
        // The finish is the database's clock: set it apart, so which release came last is not a matter of milliseconds.
        await world.db
          .updateTable('work_items')
          .set({ completed_at: new Date(at) })
          .where('id', '=', item.id)
          .execute();
      };
      const older = await make({ title: 'v0.15.0', typeId: typeOf('milestone') });
      const newer = await make({ title: 'v0.16.0', typeId: typeOf('milestone') });
      const first = await make({ title: 'Birinci', parentId: older.id });
      const second = await make({ title: 'İkinci', parentId: newer.id });
      const loose = await make({ title: 'Kilometre taşı yok' });
      const shipped = await captured(world, 'İki sürümde');
      const alone = await captured(world, 'Tek başına');
      for (const idea of [shipped, alone]) await decide(world, idea.id, 'do');
      await world.db
        .insertInto('idea_work_items')
        .values([
          { workspace_id: world.workspace, idea_id: shipped.id, work_item_id: first.id },
          { workspace_id: world.workspace, idea_id: shipped.id, work_item_id: second.id },
          { workspace_id: world.workspace, idea_id: alone.id, work_item_id: loose.id },
        ])
        .execute();
      for (const [item, at] of [
        [first, '2026-12-01T09:00:00.000Z'],
        [older, '2026-12-02T09:00:00.000Z'],
        [second, '2026-12-10T09:00:00.000Z'],
      ] as const)
        await finish(item, at);
      // One milestone still open holds the idea back: it is the release named.
      const waiting = (await detailOf(world, shipped.id)).idea;
      expect(waiting.release).toEqual({ itemId: newer.id, title: 'v0.16.0', finishedAt: null });
      expect(ideaStage(waiting, waiting.works, waiting.milestones)).toBe('progress');
      await finish(newer, '2026-12-17T09:00:00.000Z');
      await finish(loose, '2026-12-05T09:00:00.000Z');
      const [read, plain] = await Promise.all(
        [shipped, alone].map(async (idea) => (await detailOf(world, idea.id)).idea),
      );
      // All done: the one finished last shipped it.
      expect(read?.release).toEqual({
        itemId: newer.id,
        title: 'v0.16.0',
        finishedAt: '2026-12-17T09:00:00.000Z',
      });
      expect(read?.works.map((work) => work.finishedAt).sort()).toEqual([
        '2026-12-01T09:00:00.000Z',
        '2026-12-10T09:00:00.000Z',
      ]);
      expect(plain?.release).toBeNull();
      expect(plain?.works).toEqual([
        { itemId: loose.id, state: 'done', started: true, finishedAt: '2026-12-05T09:00:00.000Z' },
      ]);
      // The list reads the same as the idea alone.
      const listed = await allPages(world, 'view=lifecycle', 10);
      expect(listed.find((idea) => idea.id === shipped.id)?.release).toEqual(read?.release);
    });
  });

  test('an idea by its key or its id is the same, with its notes in order and its history', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Not alan');
      for (const body of ['İlk', 'İkinci'])
        await world.call('POST', `${world.ideas}/${idea.id}/notes`, world.may, {
          id: anId(),
          body,
        });
      const byKey = await detailOf(world, ideaKey(idea.number));
      expect(byKey).toEqual(await detailOf(world, idea.id));
      expect(byKey.notes.map((note) => [note.body, note.authorId])).toEqual([
        ['İlk', world.may.userId],
        ['İkinci', world.may.userId],
      ]);
      expect(byKey.idea).toMatchObject({ noteCount: 2, state: { status: 'evaluating' } });
    });
  });

  test('a page and an idea are read in as many statements for fifty ideas as for one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const counted = async (query: string): Promise<number> => {
        const { db: counting, count } = countStatements(db);
        const answer = await caller(counting)('GET', `${world.ideas}${query}`, world.oz);
        expect(answer.status).toBe(200);
        return count();
      };
      const first = await captured(world, 'Tek');
      await world.call('PUT', `${world.ideas}/${first.id}/vote`, world.may);
      // The owner's session is touched on its first request: before the counting, so every count is of the read alone.
      expect((await world.call('GET', `${world.ideas}/summary`, world.oz)).status).toBe(200);
      const sorts: readonly IdeaSort[] = ['newest', 'score', 'severity', 'votes'];
      const forOne = await Promise.all(
        sorts.map(async (sort) => await counted(`?view=lifecycle&sort=${sort}&limit=100`)),
      );
      const detailForOne = await counted(`/${first.id}`);
      // Forty-nine more, written as the API writes them but in a few statements, so the test spends its time on what it counts:
      // each voted and noted, every fifth decided with its history line, the bugs scored.
      const inWorkspace = { workspace_id: world.workspace };
      const more = Array.from({ length: 49 }, (_, at) => ({
        id: anId(),
        number: at + 2,
        bug: at % 3 === 0,
        decided: at % 5 === 0,
      }));
      await db
        .insertInto('ideas')
        .values(
          more.map((idea) => ({
            ...inWorkspace,
            id: idea.id,
            number: idea.number,
            kind: idea.bug ? 'bug' : 'idea',
            title: `Fikir ${String(idea.number)}`,
            severity: idea.bug ? 'medium' : null,
            source: 'web',
            author_id: idea.number % 2 === 0 ? world.mel.userId : world.may.userId,
            ...(idea.bug
              ? { impact: 2, effort: 1, confidence: 3, scored_by: world.oz.userId, scored_at: NOW }
              : {}),
            ...(idea.decided
              ? {
                  status: 'decided',
                  decision: 'no',
                  decision_reason: 'Şimdilik değil',
                  decided_by: world.oz.userId,
                  decided_at: NOW,
                }
              : {}),
          })),
        )
        .execute();
      await db
        .updateTable('idea_counters')
        .set({ last_number: 50 })
        .where('workspace_id', '=', world.workspace)
        .execute();
      await db
        .insertInto('idea_votes')
        .values(
          more.map((idea) => ({ ...inWorkspace, idea_id: idea.id, user_id: world.ada.userId })),
        )
        .execute();
      await db
        .insertInto('idea_notes')
        .values(
          [first, ...more].map((idea) => ({
            ...inWorkspace,
            id: anId(),
            idea_id: idea.id,
            author_id: world.oz.userId,
            body: 'Not',
          })),
        )
        .execute();
      await db
        .insertInto('idea_events')
        .values(
          more
            .filter((idea) => idea.decided)
            .map((idea) => ({
              ...inWorkspace,
              id: anId(),
              idea_id: idea.id,
              kind: 'decided',
              actor_id: world.oz.userId,
              to_value: 'no',
              occurred_at: NOW,
            })),
        )
        .execute();
      expect((await page(world, 'view=lifecycle&limit=100')).data).toHaveLength(50);
      const forFifty = await Promise.all(
        sorts.map(async (sort) => await counted(`?view=lifecycle&sort=${sort}&limit=100`)),
      );
      expect(forFifty).toEqual(forOne);
      expect(await counted(`/${first.id}`)).toBe(detailForOne);
    });
  });
});

describe('integration: a person’s own marks', () => {
  test('a vote and a follow are the caller’s, put and taken off idempotently; the counts are everyone’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Oy');
      const path = `${world.ideas}/${idea.id}`;
      for (const [method, mark, who] of [
        ['PUT', 'vote', world.mel],
        ['PUT', 'vote', world.mel],
        ['PUT', 'vote', world.oz],
        ['PUT', 'follow', world.mel],
        ['PUT', 'follow', world.mel],
      ] as const)
        expect((await world.call(method, `${path}/${mark}`, who)).status).toBe(204);
      expect((await detailOf(world, idea.id, world.mel)).idea).toMatchObject({
        voteCount: 2,
        voted: true,
        following: true,
      });
      expect((await detailOf(world, idea.id, world.may)).idea).toMatchObject({
        voteCount: 2,
        voted: false,
        following: false,
      });
      for (const [mark, who] of [
        ['vote', world.mel],
        ['vote', world.mel],
        ['follow', world.mel],
        ['follow', world.may],
      ] as const)
        expect((await world.call('DELETE', `${path}/${mark}`, who)).status).toBe(204);
      expect((await detailOf(world, idea.id, world.mel)).idea).toMatchObject({
        voteCount: 1,
        voted: false,
        following: false,
      });
    });
  });

  test('a note: 201, the same request again 200, its id under other words or by another 409; a new idea is evaluating after it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Not');
      const decided = await captured(world, 'Karar');
      await decide(world, decided.id, 'no');
      const path = `${world.ideas}/${idea.id}/notes`;
      const body = { id: anId(), body: 'Bence önemli 👍' };
      const made = await world.call('POST', path, world.may, body);
      expect(made.status).toBe(201);
      expect(Value.Check(IdeaNote, made.body)).toBe(true);
      expect(await world.call('POST', path, world.may, body)).toEqual({
        status: 200,
        body: made.body,
      });
      for (const [who, sent, at] of [
        [world.may, { ...body, body: 'Başka' }, path],
        [world.mel, body, path],
        [world.may, body, `${world.ideas}/${decided.id}/notes`],
      ] as const)
        expect(outcome(await world.call('POST', at, who, sent))).toEqual({
          status: 409,
          code: 'IDEA_ID_REUSED',
        });
      // An id another workspace's note holds: the same refusal, met on the key, nothing of theirs read.
      const theirs = await captured(
        world,
        'Onların',
        world.stranger,
        {},
        `/api/workspaces/${world.elsewhere}/ideas`,
      );
      const theirNote = { id: anId(), body: 'Onların notu' };
      expect(
        (
          await world.call(
            'POST',
            `/api/workspaces/${world.elsewhere}/ideas/${theirs.id}/notes`,
            world.stranger,
            theirNote,
          )
        ).status,
      ).toBe(201);
      expect(outcome(await world.call('POST', path, world.may, theirNote))).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      for (const sent of [
        { id: anId(), body: '' },
        { id: anId(), body: 'ğ'.repeat(IDEA_NOTE_MAX + 1) },
      ])
        expect(outcome(await world.call('POST', path, world.may, sent))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      expect((await detailOf(world, idea.id)).idea.state).toEqual({ status: 'evaluating' });
      // A note under a decided idea leaves its decision.
      expect(
        (
          await world.call('POST', `${world.ideas}/${decided.id}/notes`, world.may, {
            id: anId(),
            body: 'Yine de',
          })
        ).status,
      ).toBe(201);
      expect((await detailOf(world, decided.id)).idea.state.status).toBe('decided');
    });
  });

  test('the rail counts, for owners and admins only, the new ideas they did not open or write and those returned from Sonra since they opened them', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await captured(world, 'Benim', world.oz);
      const theirs = await captured(world, 'Onların', world.mel);
      const other = await captured(world, 'Bir başkası', world.may);
      expect(await summaryOf(world, world.oz)).toBe(2);
      expect(await summaryOf(world, world.ada)).toBe(3);
      expect(await summaryOf(world, world.mel)).toBe(0);
      expect((await world.call('PUT', `${world.ideas}/${theirs.id}/seen`, world.oz)).status).toBe(
        204,
      );
      expect((await world.call('PUT', `${world.ideas}/${theirs.id}/seen`, world.oz)).status).toBe(
        204,
      );
      expect(await summaryOf(world, world.oz)).toBe(1);
      // One evaluating (somebody wrote under it) is no longer new, and leaves the count.
      await world.call('POST', `${world.ideas}/${other.id}/notes`, world.mel, {
        id: anId(),
        body: 'Not',
      });
      expect(await summaryOf(world, world.oz)).toBe(0);
      // A Sonra that returned after the owner opened it counts again, as one never opened does; their own included.
      const seenAt = await db
        .selectFrom('idea_views')
        .select('seen_at')
        .where('idea_id', '=', theirs.id)
        .where('user_id', '=', world.oz.userId)
        .executeTakeFirstOrThrow();
      await db
        .updateTable('ideas')
        .set({ status: 'evaluating', returned_at: new Date(seenAt.seen_at.getTime() + 60_000) })
        .where('id', 'in', [theirs.id, mine.id])
        .execute();
      expect(await summaryOf(world, world.oz)).toBe(2);
      expect(await summaryOf(world, world.mel)).toBe(0);
    });
  });
});
