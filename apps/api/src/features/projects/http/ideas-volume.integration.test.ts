/**
 * Fikirler at its limit (D-450 §3, #2068): a workspace of `IDEAS_PER_WORKSPACE_MAX` ideas, made by SQL on a database of the test's
 * own. The capture after the last is `409 IDEAS_LIMIT`; a capture repeated after its answer was lost is still `200`; two captures
 * at the last place take turns, one made and one refused; a delete gives the room back. Every order of every view, a deep page
 * and "similar" are then read with every idea awaiting and with every idea decided and voted on, the two worst cases of the
 * reads, and are answered inside the module's statement timeout. Each time is printed; the bound is a loaded machine's, not the
 * reference run's (#1683: no row of `budget:latency` holds the ideas' reads until the owner names a number). Measured on a
 * developer's machine at the limit: a page 6 to 62 ms (the votes order, deep, the slowest), "similar" 460 ms with every title
 * sharing its eight words (#2062).
 *
 * The tests run in order and share the one workspace: each leaves it as the next one begins.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  IDEA_SORTS,
  IDEAS_PER_WORKSPACE_MAX,
  messageId,
  type IdeaPage,
  type IdeaSort,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { analyzed } from '../../../testing/planner-statistics';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { PROJECTS_STATEMENT_TIMEOUT_MS } from '../budget';

const ORIGIN = 'https://purlay.test';
const BUILD_HOOK_MS = 300_000;
/** The reads' bound on a shared, loaded machine: the module's own statement timeout, which a read past it would be refused by. */
const READ_BUDGET_MS = PROJECTS_STATEMENT_TIMEOUT_MS;
const PAGE = 100;
/** Words every title shares, so "similar" has the most rows to weigh. */
const SHARED_WORDS = 'alpha beta gamma delta epsilon zeta eta theta';
/** The views a list is read in, the three it has. */
const VIEWS = ['awaiting', 'decided', 'lifecycle'] as const;

let cloned: ClonedDatabase;
let app: ReturnType<typeof createApp>;
let workspaceId: string;
let owner: SignedInUser;
let voters: SignedInUser[];
let tick = 0;

const call = async (
  method: string,
  path: string,
  who: SignedInUser,
  body?: unknown,
): Promise<{ readonly status: number; readonly body: unknown }> => {
  const response = await app.handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        cookie: who.cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
};

const ideasPath = (): string => `/api/workspaces/${workspaceId}/ideas`;

const aCapture = (
  title: string,
  id = messageId(new Date(NOW.getTime() + (tick += 1))),
): object => ({
  id,
  title,
  detail: { kind: 'idea' },
  source: 'web',
});

const codeOf = (answer: { readonly body: unknown }): unknown =>
  (answer.body as { error?: { code?: string } } | null)?.error?.code;

/** What each read of the run in hand took, so the run prints its slowest and not every page. */
const timings: { readonly what: string; readonly took: number }[] = [];

/** A request answered `200` within the bound. */
const read = async (what: string, path: string): Promise<unknown> => {
  const started = performance.now();
  const answer = await call('GET', path, owner);
  const took = performance.now() - started;
  timings.push({ what, took });
  expect([what, answer.status]).toEqual([what, 200]);
  expect(took).toBeLessThan(READ_BUDGET_MS);
  return answer.body;
};

/** The first page of an order, and two more by its cursor: the deep pages are the ones that weigh the cursor in the WHERE. */
const readPages = async (view: string, sort: IdeaSort): Promise<void> => {
  let cursor: string | null = null;
  for (let pageNumber = 1; pageNumber <= 3; pageNumber += 1) {
    const query: string = `view=${view}&sort=${sort}&limit=${String(PAGE)}${cursor === null ? '' : `&cursor=${cursor}`}`;
    const body = (await read(
      `${view} by ${sort}, page ${String(pageNumber)}`,
      `${ideasPath()}?${query}`,
    )) as IdeaPage;
    expect(body.data).toHaveLength(PAGE);
    cursor = body.nextCursor;
    expect(cursor).not.toBeNull();
  }
};

const readEveryOrder = async (views: readonly (typeof VIEWS)[number][]): Promise<void> => {
  for (const view of views) for (const sort of IDEA_SORTS) await readPages(view, sort);
  await read(
    'similar, eight words',
    `${ideasPath()}/similar?title=${encodeURIComponent(SHARED_WORDS)}`,
  );
  await read('the rail', `${ideasPath()}/summary`);
  const slowest = timings.toSorted((a, b) => b.took - a.took)[0];
  process.stdout.write(
    `${String(timings.length)} reads at ${String(IDEAS_PER_WORKSPACE_MAX)} ideas; the slowest, ${slowest?.what ?? ''}: ${(slowest?.took ?? 0).toFixed(1)} ms\n`,
  );
  timings.length = 0;
};

/** `count` ideas awaiting a decision, each with the first history line, and the counter at the last number: what captures leave. */
const seedIdeas = async (count: number): Promise<void> => {
  await sql`
    insert into ideas (id, workspace_id, number, kind, title, source, author_id)
    select gen_random_uuid(), ${workspaceId}::uuid, n, 'idea', 'Fikir ' || n || ' ${sql.raw(SHARED_WORDS)}', 'web', ${owner.userId}::uuid
    from generate_series(1, ${count}::int) as n`.execute(cloned.db);
  await sql`
    insert into idea_events (id, workspace_id, idea_id, kind, actor_id)
    select gen_random_uuid(), workspace_id, id, 'captured', ${owner.userId}::uuid
    from ideas where workspace_id = ${workspaceId}::uuid`.execute(cloned.db);
  await sql`
    insert into idea_counters (workspace_id, last_number) values (${workspaceId}::uuid, ${count}::int)`.execute(
    cloned.db,
  );
};

/** Every idea decided Yap with its line, and voted on by about half of the voters: the heaviest the decided view and the votes order read. */
const decideEveryIdea = async (): Promise<void> => {
  await sql`
    update ideas set status = 'decided', decision = 'do', decided_by = ${owner.userId}::uuid, decided_at = now()
    where workspace_id = ${workspaceId}::uuid`.execute(cloned.db);
  await sql`
    insert into idea_events (id, workspace_id, idea_id, kind, actor_id)
    select gen_random_uuid(), workspace_id, id, 'decided', ${owner.userId}::uuid
    from ideas where workspace_id = ${workspaceId}::uuid`.execute(cloned.db);
  for (const [index, voter] of voters.entries())
    await sql`
      insert into idea_votes (workspace_id, idea_id, user_id)
      select workspace_id, id, ${voter.userId}::uuid from ideas
      where workspace_id = ${workspaceId}::uuid and (number + ${index}::int) % 2 = 0`.execute(
      cloned.db,
    );
  await analyzed(cloned.db, ['ideas', 'idea_votes', 'idea_events']);
};

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  const db = cloned.db;
  const clock = fixedClock(NOW);
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Fikir hacmi', slug: aUniqueSlug('ideas-volume') })
    .returning('id')
    .executeTakeFirstOrThrow();
  workspaceId = workspace.id;
  owner = await aSignedInUser(db, clock, 'ideas-volume-owner');
  voters = await Promise.all(
    ['ideas-volume-a', 'ideas-volume-b', 'ideas-volume-c'].map(
      async (name) => await aSignedInUser(db, clock, name),
    ),
  );
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: owner.userId, role: 'owner' },
      ...voters.map((voter) => ({
        workspace_id: workspaceId,
        user_id: voter.userId,
        role: 'member' as const,
      })),
    ])
    .execute();
  await seedIdeas(IDEAS_PER_WORKSPACE_MAX - 2);
  await analyzed(db, ['ideas', 'idea_events']);
  app = createApp(testDependencies({ database: db, clock, composition }));
}, BUILD_HOOK_MS + CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: a workspace of ideas at its limit', () => {
  test('two captures at the last two places are both made; a capture at the limit is refused, a repeat of one made is not, and a delete gives the room back', async () => {
    const [first, second] = [aCapture('Sonuncu bir'), aCapture('Sonuncu iki')] as [
      { id: string },
      { id: string },
    ];
    expect(await call('POST', ideasPath(), voters[0] ?? owner, first)).toMatchObject({
      status: 201,
    });
    expect(await call('POST', ideasPath(), voters[1] ?? owner, second)).toMatchObject({
      status: 201,
    });
    const held = await sql<{ count: string }>`
      select count(*)::text as count from ideas where workspace_id = ${workspaceId}`.execute(
      cloned.db,
    );
    expect(held.rows[0]?.count).toBe(String(IDEAS_PER_WORKSPACE_MAX));
    const refused = await call('POST', ideasPath(), owner, aCapture('Fazla'));
    expect([refused.status, codeOf(refused)]).toEqual([409, 'IDEAS_LIMIT']);
    // Its answer lost, the same person sends the same capture again: found, not refused for room.
    expect(await call('POST', ideasPath(), voters[0] ?? owner, first)).toMatchObject({
      status: 200,
    });
    // Another person's capture of that id is the id's refusal, whatever the room.
    const reused = await call('POST', ideasPath(), owner, first);
    expect([reused.status, codeOf(reused)]).toEqual([409, 'IDEA_ID_REUSED']);
    expect(await call('DELETE', `${ideasPath()}/${first.id}`, voters[0] ?? owner)).toMatchObject({
      status: 204,
    });
    expect(await call('POST', ideasPath(), owner, aCapture('Yer açıldı'))).toMatchObject({
      status: 201,
    });
  }, 60_000);

  test('two captures at the one place left are made once and refused once, whoever is first', async () => {
    // One idea out, so one place is left; the number counter is not given back, so the next capture is numbered past the limit.
    const gone = await cloned.db
      .selectFrom('ideas')
      .select('id')
      .where('workspace_id', '=', workspaceId)
      .where('title', 'like', 'Sonuncu iki%')
      .executeTakeFirstOrThrow();
    expect(await call('DELETE', `${ideasPath()}/${gone.id}`, voters[1] ?? owner)).toMatchObject({
      status: 204,
    });
    const answers = await Promise.all([
      call('POST', ideasPath(), voters[0] ?? owner, aCapture('Yarış bir')),
      call('POST', ideasPath(), voters[1] ?? owner, aCapture('Yarış iki')),
    ]);
    expect(answers.map((answer) => answer.status).toSorted((a, b) => a - b)).toEqual([201, 409]);
    expect(answers.map(codeOf).filter((code) => code !== undefined)).toEqual(['IDEAS_LIMIT']);
    const held = await sql<{ count: string }>`
      select count(*)::text as count from ideas where workspace_id = ${workspaceId}`.execute(
      cloned.db,
    );
    expect(held.rows[0]?.count).toBe(String(IDEAS_PER_WORKSPACE_MAX));
  }, 60_000);

  test('at the limit, with every idea awaiting a decision, every order and "similar" are read inside the statement timeout', async () => {
    await analyzed(cloned.db, ['ideas', 'idea_events']);
    await readEveryOrder(['awaiting', 'lifecycle']);
  }, 120_000);

  test('at the limit, with every idea decided and voted on, every order is read inside the statement timeout, and the whole list is paged through', async () => {
    await decideEveryIdea();
    await readEveryOrder(['decided', 'lifecycle']);
    const seen = new Set<number>();
    let cursor: string | null = null;
    do {
      const query: string = `view=decided&limit=${String(PAGE)}${cursor === null ? '' : `&cursor=${cursor}`}`;
      const answer = await call('GET', `${ideasPath()}?${query}`, owner);
      expect(answer.status).toBe(200);
      const body = answer.body as IdeaPage;
      for (const idea of body.data) seen.add(idea.number);
      cursor = body.nextCursor;
    } while (cursor !== null);
    expect(seen.size).toBe(IDEAS_PER_WORKSPACE_MAX);
  }, 300_000);
});
