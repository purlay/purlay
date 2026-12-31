/**
 * A work item's GitHub issue through HTTP (D-454): only the first work of an idea decided Yap, only a decider, through the core's
 * GitHub App connection (D-461); the words are the idea's, in the sender's language, an epic's sub-items listed; a click twice, a
 * lost answer and a second decider are one issue, found by the marker and never posted twice; an issue or pull request that
 * exists is linked; another workspace's item, a server with no App and a workspace with no installation make nothing at GitHub;
 * and the sweep takes what is past its thirty days. Every request is the real application's against GitHub's stand-in.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { Value } from '@sinclair/typebox/value';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  DROP_HOOK_MS,
  sql,
  withRollback,
  type ClonedDatabase,
  type Executor,
  type LeaseConnection,
} from '@purlay/db';
import {
  WorkItemGitHub,
  WorkItemGitHubIssueOutcome,
  WorkItemGitHubLink,
  githubIssueMarker,
  messageId,
  type ConvertedIdea,
  type IdeaChange,
  type DeletedWorkItem,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { compose } from '../../../composition';
import { createApp, type HttpApplication } from '../../../ingress/http/app';
import { projectsModule } from '../module';
import { holdWorkspacesAlone } from '../../../modules/auth/person-locks';
import { keepAuthorization } from '../../../modules/github/app';
import { fixedClock } from '../../../platform/clock';
import { DEVELOPMENT_ENCRYPTION_KEY } from '../../../platform/config';
import { credentialCipher } from '../../../platform/crypto';
import { moduleConnections } from '../../../platform/module-budget';
import { NOW, testConfig, testDependencies } from '../../../testing/doubles';
import {
  aGitHubAppStub,
  GITHUB_APP_STUB,
  type GitHubAppStub,
} from '../../../testing/github-app-stub';
import { meetingAt, type GitHubHold } from '../../../testing/github-hold';
import { aGitHubStub } from '../../../testing/github-stub';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { GITHUB_OPERATIONS_KEPT_DAYS, sweepGitHubOperations } from '../work-item-github';

const clones: ClonedDatabase[] = [];
afterAll(async () => {
  for (const clone of clones.splice(0)) await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const ORIGIN = 'https://purlay.test';
const PERSON = { id: 501, login: 'ayse-dev' };
const API = { id: 77, fullName: 'acme/api', private: true };
const WEB = { id: 78, fullName: 'acme/web', private: false };
const cipher = credentialCipher(DEVELOPMENT_ENCRYPTION_KEY);
/** The shortest deadline a module may have, against projects' statement limit (`deadline.integration.test.ts`). */
const REQUEST_DEADLINE_MS = 1_000;
let idsAt = NOW.getTime();
const anId = (): string => messageId(new Date((idsAt += 1)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Headers;
}

/** How an issue's creation is answered: GitHub's refusal with this status, or made and its answer lost on the way back. */
interface CreateAnswers {
  refusedWith?: number;
  answerLost: boolean;
  /** The creations that reached GitHub. */
  posted: number;
}

interface World {
  readonly db: Executor;
  readonly app: HttpApplication;
  readonly call: (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
  ) => Promise<Answer>;
  readonly github: GitHubAppStub;
  readonly hold: GitHubHold;
  readonly creates: CreateAnswers;
  readonly time: { now: Date };
  /** The owner and an admin decide; a member and a guest do not; the stranger owns another workspace. */
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  readonly mel: SignedInUser;
  readonly gul: SignedInUser;
  readonly stranger: SignedInUser;
  readonly workspaceId: string;
  readonly elsewhereId: string;
  readonly base: string;
  readonly list: ProjectDetail;
  readonly software: ProjectDetail;
}

/** Projects run alone with a request deadline of `ms`, as `deadline.integration.test.ts` runs it. */
const withDeadline = (ms: number): ReturnType<typeof compose> => {
  const quick = { ...projectsModule, manifest: { ...projectsModule.manifest, deadline: { ms } } };
  return compose([quick], [quick]);
};

const aWorld = async (
  db: Executor,
  options: {
    readonly installed?: boolean;
    readonly authorized?: boolean;
    readonly appSettings?: boolean;
    /** The module's request deadline, in place of projects' own. */
    readonly requestDeadlineMs?: number;
    /** The module's lease of the pool, in place of the application's own. */
    readonly moduleShares?: LeaseConnection;
  } = {},
): Promise<World> => {
  idsAt = NOW.getTime();
  const time = { now: NOW };
  const github = aGitHubAppStub(PERSON, { now: () => time.now.getTime() });
  github.install(31, 'acme', [API, WEB]);
  const stub = aGitHubStub({ ...PERSON, name: null, email: 'ayse@example.test' }, {}, undefined, {
    app: github,
  });
  const hold: GitHubHold = {};
  const creates: CreateAnswers = { answerLost: false, posted: 0 };
  // GitHub's calls as the test steers them, with no clock: held by a promise, refused, or answered and the answer lost.
  const appFetch: typeof stub.appFetch = async (url, init) => {
    const call = `${init.method} ${new URL(url).pathname}`;
    await hold.before?.(call);
    const creating = init.method === 'POST' && call.endsWith('/issues');
    if (creating) creates.posted += 1;
    const response =
      creating && creates.refusedWith !== undefined
        ? Response.json({ message: 'No' }, { status: creates.refusedWith })
        : await stub.appFetch(url, init);
    await hold.after?.(call);
    if (creating && creates.answerLost) throw new TypeError('fetch failed');
    return response;
  };
  const { requestDeadlineMs, moduleShares } = options;
  const app = createApp(
    testDependencies({
      database: db,
      clock: { now: () => time.now },
      githubApp: () => (options.appSettings === false ? undefined : GITHUB_APP_STUB),
      githubAppFetch: appFetch,
      ...(requestDeadlineMs === undefined ? {} : { composition: withDeadline(requestDeadlineMs) }),
      ...(moduleShares === undefined ? {} : { moduleShares }),
    }),
  );
  const call: World['call'] = async (method, path, who, body) => {
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: who.cookie,
          origin: ORIGIN,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      headers: response.headers,
    };
  };
  const people = await Promise.all(
    ['oz', 'ada', 'mel', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, fixedClock(NOW), name),
    ),
  );
  const [oz, ada, mel, gul, stranger] = people;
  if (
    oz === undefined ||
    ada === undefined ||
    mel === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('five people');
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'GitHub', slug: aUniqueSlug('gh') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspaceId, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspaceId, user_id: mel.userId, role: 'member' },
      {
        workspace_id: workspaceId,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const { id: elsewhereId } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('gh2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: elsewhereId, user_id: stranger.userId, role: 'owner' })
    .execute();
  if (options.installed !== false) {
    for (const [workspace, by] of [
      [workspaceId, oz.userId],
      [elsewhereId, stranger.userId],
    ] as const)
      await db
        .insertInto('github_app_installations')
        .values({
          id: crypto.randomUUID(),
          workspace_id: workspace,
          installation_id: workspace === workspaceId ? '31' : '32',
          account_login: 'acme',
          account_type: 'Organization',
          connected_by: by,
          connected_at: NOW,
        })
        .execute();
  }
  if (options.authorized !== false) {
    for (const who of [oz, ada, stranger])
      await keepAuthorization(
        db,
        { clock: { now: () => time.now }, cipher },
        who.userId,
        PERSON,
        github.grantUser(),
      );
  }
  const project = async (templateId: string, name: string): Promise<ProjectDetail> => {
    const made = await call('POST', `/api/workspaces/${workspaceId}/projects`, oz, {
      templateId,
      name,
    });
    expect(made.status).toBe(201);
    return made.body as ProjectDetail;
  };
  return {
    db,
    app,
    call,
    github,
    hold,
    creates,
    time,
    oz,
    ada,
    mel,
    gul,
    stranger,
    workspaceId,
    elsewhereId,
    base: `/api/workspaces/${workspaceId}`,
    list: await project('simple-list', 'Liste'),
    software: await project('software-team', 'Yazılım'),
  };
};

/** An idea captured by Mel, decided Yap by the owner, and converted by the owner: the idea and the work it became. */
const aConverted = async (
  world: World,
  options: {
    readonly title?: string;
    readonly detail?: Record<string, unknown>;
    readonly note?: string;
    readonly reason?: string;
    readonly children?: readonly string[];
  } = {},
): Promise<{ readonly yap: IdeaChange; readonly items: readonly WorkItem[] }> => {
  const captured = await world.call('POST', `${world.base}/ideas`, world.mel, {
    id: anId(),
    title: options.title ?? 'Karanlık mod',
    detail: options.detail ?? { kind: 'idea' },
    source: 'web',
    ...(options.note === undefined ? {} : { note: options.note }),
  });
  expect(captured.status).toBe(201);
  const ideaId = (captured.body as { id: string }).id;
  const decided = await world.call('POST', `${world.base}/ideas/${ideaId}/decision`, world.oz, {
    value: 'do',
    basedOn: null,
    ...(options.reason === undefined ? {} : { reason: options.reason }),
  });
  expect(decided.status).toBe(200);
  const { children } = options;
  const converted = await world.call('POST', `${world.base}/ideas/${ideaId}/convert`, world.oz, {
    id: anId(),
    ...(children === undefined
      ? { projectId: world.list.id, shape: 'single' }
      : {
          projectId: world.software.id,
          shape: 'epic',
          children: children.map((title) => ({ title })),
        }),
  });
  expect(converted.status).toBe(201);
  return { yap: decided.body as IdeaChange, items: (converted.body as ConvertedIdea).items };
};

const firstOf = (items: readonly WorkItem[]): WorkItem => {
  const [first] = items;
  if (first === undefined) throw new Error('no work');
  return first;
};

const keyOf = (project: ProjectDetail, item: WorkItem): string =>
  `${project.key}-${String(item.number)}`;

const githubOf = async (
  world: World,
  itemId: string,
  who: SignedInUser = world.mel,
): Promise<WorkItemGitHub> => {
  const answer = await world.call('GET', `${world.base}/work-items/${itemId}/github`, who);
  expect(answer.status).toBe(200);
  expect(Value.Check(WorkItemGitHub, answer.body)).toBe(true);
  return answer.body as WorkItemGitHub;
};

const open = async (
  world: World,
  itemId: string,
  body: unknown,
  who: SignedInUser = world.oz,
): Promise<Answer> =>
  await world.call('POST', `${world.base}/work-items/${itemId}/github`, who, body);

const request = (
  over: Record<string, unknown> = {},
): { clientRequestId: string; repositoryId: number } => ({
  clientRequestId: crypto.randomUUID(),
  repositoryId: API.id,
  ...over,
});

const outcomeOf = (answer: Answer): WorkItemGitHubIssueOutcome => {
  if (!Value.Check(WorkItemGitHubIssueOutcome, answer.body))
    throw new Error(`not an outcome: ${JSON.stringify(answer.body)}`);
  return answer.body;
};

const codeOf = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: (answer.body as { error?: { code?: string } } | null)?.error?.code,
});

const link = async (
  world: World,
  itemId: string,
  url: string,
  who: SignedInUser = world.oz,
): Promise<Answer> =>
  await world.call('POST', `${world.base}/work-items/${itemId}/github/link`, who, { url });

const posts = (world: World): number => world.creates.posted;

/**
 * A world on a pool of its own, so the request's lease is the application's and past the deadline what a handler asks is
 * refused; the deadline the shortest a module may have. GitHub answers a creation only on `answer`, and `refused` is kept once
 * the handler no one waits for is refused the database. The deadline is the one real wait: `withDeadline` runs on the
 * process's timer, and a manifest may not ask for less.
 */
const aLateWorld = async (): Promise<{
  readonly world: World;
  readonly answer: ReturnType<typeof Promise.withResolvers<undefined>>;
  readonly refused: ReturnType<typeof Promise.withResolvers<undefined>>;
}> => {
  const clone = await cloneIntegrationDatabase();
  clones.push(clone);
  const answer = Promise.withResolvers<undefined>();
  const refused = Promise.withResolvers<undefined>();
  const leases = moduleConnections([projectsModule.manifest], testConfig().DATABASE_POOL_MAX);
  const world = await aWorld(clone.db, {
    requestDeadlineMs: REQUEST_DEADLINE_MS,
    moduleShares: async () => {
      try {
        return await leases();
      } catch (error) {
        refused.resolve(undefined);
        throw error;
      }
    },
  });
  world.hold.before = async (call): Promise<void> => {
    if (call === CREATE) await answer.promise;
  };
  return { world, answer, refused };
};

/** An issue of `acme/api` that GitHub has, as the stub keeps it. */
const aStubIssue = (number: number, body: string): GitHubAppStub['items'][number] => ({
  id: 9_500 + number,
  number,
  kind: 'issue',
  repositoryId: API.id,
  title: `Sorun ${String(number)}`,
  body,
  state: 'open',
  merged: false,
  creator: PERSON.login,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
});

/**
 * A transaction-level advisory lock on `key`, held by a connection of the test's own until `open()`: what waits on it is seen
 * at the server, in `pg_locks`, and not assumed.
 */
const anAdvisoryGate = async (
  db: ClonedDatabase['db'],
  key: number,
): Promise<{ waitedOnBy: (count: number) => Promise<void>; open: () => Promise<void> }> => {
  const held = Promise.withResolvers<undefined>();
  const taken = Promise.withResolvers<undefined>();
  const transaction = db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(${key})`.execute(trx);
    taken.resolve(undefined);
    await held.promise;
  });
  await taken.promise;
  const waiting = async (): Promise<number> =>
    (
      await sql<{ n: number }>`select count(*)::int as n from pg_locks
        where locktype = 'advisory' and not granted and objid::bigint = ${key}
          and database = (select oid from pg_database where datname = current_database())`.execute(
        db,
      )
    ).rows[0]?.n ?? 0;
  return {
    waitedOnBy: async (count): Promise<void> => {
      const until = performance.now() + 10_000;
      // A look at the server until the waits are there, as `deadline.integration.test.ts` looks; no wait stands for them.
      while ((await waiting()) < count) {
        if (performance.now() > until) throw new Error('gave up waiting for the claims to wait');
        await Bun.sleep(5);
      }
    },
    open: async (): Promise<void> => {
      held.resolve(undefined);
      await transaction;
    },
  };
};

const REPOSITORIES = 'GET /user/installations/31/repositories';
const CREATE = `POST /repos/${API.fullName}/issues`;

const operationsOf = async (
  world: World,
): Promise<readonly { status: string; actor_id: string | null; work_item_id: string }[]> =>
  await world.db
    .selectFrom('work_item_github_operations')
    .select(['status', 'actor_id', 'work_item_id'])
    .where('workspace_id', '=', world.workspaceId)
    .execute();

describe('integration: what the item’s GitHub row and the step that opens an issue read', () => {
  test('a bug’s issue in the sender’s language, with its key, its fields and the Yap; any full member reads it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { items } = await aConverted(world, {
        title: 'Giriş düğmesi çalışmıyor',
        detail: {
          kind: 'bug',
          severity: 'high',
          environment: 'Safari 18',
          steps: ['Giriş sayfasını aç', 'Düğmeye bas'],
          expected: 'Oturum açılır',
          actual: 'Hiçbir şey olmaz',
        },
        note: 'Müşteriler şikâyet ediyor.',
        reason: 'Satışı engelliyor',
      });
      const item = firstOf(items);
      await db
        .updateTable('users')
        .set({ locale: 'tr' })
        .where('id', '=', world.mel.userId)
        .execute();
      const turkish = await githubOf(world, item.id);
      expect(turkish.link).toBeNull();
      expect(turkish.defaultRepository).toBeNull();
      expect(turkish.issue?.title).toBe('Giriş düğmesi çalışmıyor');
      const body = turkish.issue?.body ?? '';
      const [head, ...rest] = body.split('\n\n');
      expect(head).toMatch(new RegExp(`^Purlay: ${keyOf(world.list, item)} · Fikir: F-\\d+$`));
      expect(rest).toEqual([
        'Müşteriler şikâyet ediyor.',
        'Ortam: Safari 18',
        'Adımlar:\n1. Giriş sayfasını aç\n2. Düğmeye bas',
        'Beklenen:\nOturum açılır',
        'Olan:\nHiçbir şey olmaz',
        'Karar: Yap\nSatışı engelliyor',
      ]);
      // In English for a person who reads English; the same for the owner, who decides.
      const english = await githubOf(world, item.id, world.oz);
      expect(english.issue?.body).toContain('Environment: Safari 18');
      expect(english.issue?.body).toContain('Steps:\n1. Giriş sayfasını aç');
      expect(english.issue?.body).toContain('Expected:\nOturum açılır');
      expect(english.issue?.body).toContain('Actual:\nHiçbir şey olmaz');
      expect(english.issue?.body).toContain('Decision: Do\nSatışı engelliyor');
      // A guest never reaches ideas' work here; a stranger is told there is no workspace.
      expect(
        codeOf(await world.call('GET', `${world.base}/work-items/${item.id}/github`, world.gul)),
      ).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(
        codeOf(
          await world.call('GET', `${world.base}/work-items/${item.id}/github`, world.stranger),
        ),
      ).toEqual({ status: 404, code: 'WORKSPACE_NOT_FOUND' });
      expect(world.github.calls).toEqual([]);
    });
  });

  test('an epic’s issue lists its sub-items by key; a sub-item and an item no idea became open none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { items } = await aConverted(world, { children: ['Tasarım', 'Uygulama'] });
      const [epic, design, build] = items;
      if (epic === undefined || design === undefined || build === undefined)
        throw new Error('three');
      const read = await githubOf(world, epic.id);
      expect(read.issue?.body.split('\n\n').at(-1)).toBe(
        `Sub-items:\n- ${keyOf(world.software, design)} Tasarım\n- ${keyOf(world.software, build)} Uygulama`,
      );
      expect((await githubOf(world, design.id)).issue).toBeNull();
      const plain = await world.call('POST', `${world.base}/work-items`, world.oz, {
        title: 'Bir iş',
        projectId: world.list.id,
      });
      expect(plain.status).toBe(201);
      expect((await githubOf(world, (plain.body as WorkItem).id)).issue).toBeNull();
    });
  });

  test('a server with no App answers none of it; another workspace’s item and an id that is none are not found', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, { appSettings: false });
      const item = firstOf((await aConverted(world)).items);
      expect(
        codeOf(await world.call('GET', `${world.base}/work-items/${item.id}/github`, world.oz)),
      ).toEqual({
        status: 404,
        code: 'ROUTE_NOT_FOUND',
      });
      expect(codeOf(await open(world, item.id, request()))).toEqual({
        status: 404,
        code: 'ROUTE_NOT_FOUND',
      });
    });
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const elsewhere = `/api/workspaces/${world.elsewhereId}/work-items/${item.id}/github`;
      for (const answer of [
        await world.call('GET', elsewhere, world.stranger),
        await world.call('POST', elsewhere, world.stranger, request()),
        await world.call('POST', `${elsewhere}/link`, world.stranger, {
          url: 'https://github.com/acme/api/issues/1',
        }),
        await world.call('GET', `${world.base}/work-items/not-an-id/github`, world.oz),
      ])
        expect(codeOf(answer)).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      expect(world.github.calls).toEqual([]);
      expect(await operationsOf(world)).toEqual([]);
    });
  });
});

describe('integration: a decider opens the item’s issue', () => {
  test('sends the idea’s words and the marker as the person, links the item, audits by identifier, and offers that repository next', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world, { note: 'Gece kullanımı' })).items);
      const preview = await githubOf(world, item.id, world.oz);
      const body = request();
      const made = await open(world, item.id, body);
      expect(made.status).toBe(201);
      const outcome = outcomeOf(made);
      if (outcome.status !== 'created') throw new Error('not created');
      expect(Value.Check(WorkItemGitHubLink, outcome.link)).toBe(true);
      expect(outcome.link).toEqual({
        workItemId: item.id,
        repository: API.fullName,
        kind: 'issue',
        number: 1,
        title: item.title,
        state: 'open',
        origin: 'created',
        url: 'https://github.com/acme/api/issues/1',
      });
      // The words the review showed, and the marker of the request's id, posted as the person.
      expect(world.github.items).toHaveLength(1);
      expect(world.github.items[0]?.body).toBe(
        `${preview.issue?.body ?? ''}\n\n${githubIssueMarker(body.clientRequestId)}`,
      );
      expect(world.github.callers[world.github.calls.indexOf('POST /repos/acme/api/issues')]).toBe(
        'user',
      );
      const stored = await db
        .selectFrom('work_item_github_links')
        .select(['created_by', 'repository_id', 'origin'])
        .where('work_item_id', '=', item.id)
        .executeTakeFirstOrThrow();
      expect(stored).toEqual({
        created_by: world.oz.userId,
        repository_id: '77',
        origin: 'created',
      });
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'target_type', 'target_id', 'metadata', 'actor_user_id'])
        .where('workspace_id', '=', world.workspaceId)
        .where('action', '=', 'work_item.issue_created')
        .execute();
      expect(trail).toEqual([
        {
          action: 'work_item.issue_created',
          target_type: 'work_item',
          target_id: item.id,
          metadata: { repository: 'acme/api', number: '1', kind: 'issue' },
          actor_user_id: world.oz.userId,
        },
      ]);
      // Read again: the link, no issue to open, and the repository the next idea's work in this project is offered.
      const after = await githubOf(world, item.id);
      expect(after.link).toEqual(outcome.link);
      expect(after.issue).toBeNull();
      const next = firstOf((await aConverted(world, { title: 'Başka fikir' })).items);
      expect((await githubOf(world, next.id)).defaultRepository).toEqual({
        id: API.id,
        fullName: API.fullName,
      });
      // Another issue for an item that has one is refused, and makes nothing.
      expect(codeOf(await open(world, item.id, request()))).toEqual({
        status: 409,
        code: 'WORK_ITEM_GITHUB_LINKED',
      });
      expect(world.github.items).toHaveLength(1);
      // The same request again is the same issue, answered from the record; its id with another repository is a conflict.
      const again = await open(world, item.id, body);
      expect([again.status, outcomeOf(again).status]).toEqual([201, 'created']);
      expect(codeOf(await open(world, item.id, { ...body, repositoryId: WEB.id }))).toEqual({
        status: 409,
        code: 'GITHUB_REQUEST_CONFLICT',
      });
      expect(world.github.items).toHaveLength(1);
    });
  });

  test('a double click is one issue: the one that claimed it posts, and the other is told it is being made', async () => {
    // Two connections that see each other, so the two requests are really at the database at once.
    const clone = await cloneIntegrationDatabase();
    clones.push(clone);
    const world = await aWorld(clone.db);
    const item = firstOf((await aConverted(world)).items);
    // Both clicks are past the look before GitHub before either claims; the issue is made only once one has been answered.
    const answered = Promise.withResolvers<undefined>();
    const meet = meetingAt(REPOSITORIES, 2);
    world.hold.before = async (call): Promise<void> => {
      await meet(call);
      if (call === CREATE) await answered.promise;
    };
    const body = request();
    const clicks = [open(world, item.id, body), open(world, item.id, body)];
    await Promise.race(clicks);
    answered.resolve(undefined);
    const [one, two] = await Promise.all(clicks);
    if (one === undefined || two === undefined) throw new Error('two clicks');
    expect(world.github.items).toHaveLength(1);
    expect([one.status, two.status].sort()).toEqual([201, 202]);
    expect([outcomeOf(one).status, outcomeOf(two).status].sort()).toEqual(['created', 'pending']);
    expect(outcomeOf(await open(world, item.id, body)).status).toBe('created');
    expect(world.github.items).toHaveLength(1);
  });

  test('an issue asked for while an erasure holds the workspace and who asked waits before it holds the item, and is then made', async () => {
    const clone = await cloneIntegrationDatabase();
    clones.push(clone);
    const world = await aWorld(clone.db);
    const item = firstOf((await aConverted(world)).items);
    // Past everything that is asked before the claim, which is the first to hold anything.
    const reached = Promise.withResolvers<undefined>();
    const held = Promise.withResolvers<undefined>();
    world.hold.before = async (call): Promise<void> => {
      if (call !== REPOSITORIES) return;
      reached.resolve(undefined);
      await held.promise;
    };
    const opening = open(world, item.id, request());
    await reached.promise;
    await clone.db.transaction().execute(async (holding) => {
      await holdWorkspacesAlone(holding, [world.workspaceId]);
      await holding
        .selectFrom('workspaces')
        .select('id')
        .where('id', '=', world.workspaceId)
        .forUpdate()
        .execute();
      // The claim names who asked: this is where it would wait, were the workspace not taken first.
      await holding
        .selectFrom('users')
        .select('id')
        .where('id', '=', world.oz.userId)
        .forUpdate()
        .execute();
      held.resolve(undefined);
      const waiting = async (): Promise<boolean> =>
        (
          await sql`select 1 from pg_stat_activity
            where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(
            clone.db,
          )
        ).rows.length > 0;
      while (!(await waiting()));
      // Refused at once were it held: an erasure would wait here for what waits for it.
      const { rows } =
        await sql`select id from work_items where id = ${item.id} for update nowait`.execute(
          holding,
        );
      expect(rows).toEqual([{ id: item.id }]);
    });
    expect((await opening).status).toBe(201);
  });

  test('a lost answer is found by its marker when asked again, and nothing is posted twice', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      world.creates.answerLost = true;
      const body = request();
      const lost = await open(world, item.id, body);
      expect([lost.status, outcomeOf(lost).status]).toEqual([202, 'unknown']);
      expect(world.github.items).toHaveLength(1);
      world.creates.answerLost = false;
      const found = await open(world, item.id, body);
      expect([found.status, outcomeOf(found).status]).toEqual([201, 'created']);
      expect(world.github.items).toHaveLength(1);
      expect(posts(world)).toBe(1);
      expect(outcomeOf(await open(world, item.id, body)).status).toBe('created');
      expect(posts(world)).toBe(1);
    });
  });

  /** How the session of who asked ends while GitHub makes the issue, and whether the trail can still name it. */
  const ENDED: Readonly<
    Record<string, { end: (world: World) => Promise<unknown>; named: boolean }>
  > = {
    'signed out': {
      end: async (world) =>
        await world.db.deleteFrom('sessions').where('user_id', '=', world.oz.userId).execute(),
      named: false,
    },
    expired: {
      end: async (world) =>
        await world.db
          .updateTable('sessions')
          .set({ expires_at: new Date(NOW.getTime() - 1) })
          .where('user_id', '=', world.oz.userId)
          .execute(),
      named: true,
    },
  };

  test.each(Object.entries(ENDED))(
    'who asked is %s while GitHub makes the issue: it is the item’s, and the trail says who asked',
    async (_how, { end, named }) => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        const item = firstOf((await aConverted(world)).items);
        world.hold.after = async (call): Promise<void> => {
          if (call === CREATE) await end(world);
        };
        const made = await open(world, item.id, request());
        expect([made.status, outcomeOf(made).status]).toEqual([201, 'created']);
        expect((await operationsOf(world)).map((row) => row.status)).toEqual(['created']);
        expect((await githubOf(world, item.id, world.ada)).link).toMatchObject({
          number: 1,
          origin: 'created',
        });
        const trail = await db
          .selectFrom('audit_log')
          .select(['actor_user_id', 'target_id', 'session_id'])
          .where('workspace_id', '=', world.workspaceId)
          .where('action', '=', 'work_item.issue_created')
          .execute();
        expect(
          trail.map(({ session_id, ...line }) => ({ ...line, named: session_id !== null })),
        ).toEqual([
          {
            actor_user_id: world.oz.userId,
            target_id: item.id,
            named,
          },
        ]);
        // Nothing else is theirs to do any more.
        expect((await open(world, item.id, request())).status).toBe(401);
      });
    },
  );

  test('GitHub answering after the request’s deadline: 504, the issue made but its write refused and the attempt left pending; two minutes on, the same request finds it by its marker, posted once', async () => {
    const { world, answer, refused } = await aLateWorld();
    const item = firstOf((await aConverted(world)).items);
    const body = request();
    expect(codeOf(await open(world, item.id, body))).toEqual({
      status: 504,
      code: 'REQUEST_TIMEOUT',
    });
    // GitHub makes the issue and answers the handler no one waits for: its write of the link is refused.
    answer.resolve(undefined);
    await refused.promise;
    expect(world.github.items).toHaveLength(1);
    expect((await operationsOf(world)).map((row) => row.status)).toEqual(['pending']);
    // Sent again at once: it is being made, and nothing is posted.
    const told = await open(world, item.id, body);
    expect([told.status, outcomeOf(told).status]).toEqual([202, 'pending']);
    // Two minutes on, the attempt is stale and looked for: the issue GitHub made is the item's.
    world.time.now = new Date(NOW.getTime() + 2 * 60_000);
    const found = await open(world, item.id, body);
    expect([found.status, outcomeOf(found).status]).toEqual([201, 'created']);
    expect(posts(world)).toBe(1);
    expect(world.github.items).toHaveLength(1);
    expect((await operationsOf(world)).map((row) => row.status)).toEqual(['created']);
  });

  test('GitHub’s refusal after the request’s deadline is not written: the attempt stays undecided, is looked for, and ends refused as not created, posted once', async () => {
    const { world, answer, refused } = await aLateWorld();
    const item = firstOf((await aConverted(world)).items);
    world.creates.refusedWith = 422;
    const body = request();
    expect(codeOf(await open(world, item.id, body)).status).toBe(504);
    answer.resolve(undefined);
    await refused.promise;
    // The accepted limit (`work-item-github.ts`): the refusal came too late to be written.
    expect((await operationsOf(world)).map((row) => row.status)).toEqual(['pending']);
    expect(outcomeOf(await open(world, item.id, body)).status).toBe('pending');
    world.time.now = new Date(NOW.getTime() + 2 * 60_000);
    expect(outcomeOf(await open(world, item.id, body)).status).toBe('unknown');
    world.time.now = new Date(NOW.getTime() + 15 * 60_000);
    expect(outcomeOf(await open(world, item.id, body))).toEqual({
      status: 'refused',
      reason: 'not-created',
    });
    expect(posts(world)).toBe(1);
    expect(world.github.items).toHaveLength(0);
  });

  test('an answer lost with nothing made is looked for a bounded time, and ends as not created; the item may then open one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      // A 502: whether it was made is not known, and here nothing was.
      world.github.behaviour.create = 'fails';
      const body = request();
      expect(outcomeOf(await open(world, item.id, body)).status).toBe('unknown');
      expect(outcomeOf(await open(world, item.id, body)).status).toBe('unknown');
      // While it is not known, another request for the item looks for it rather than posting, and nothing is linked to it.
      expect(
        outcomeOf(await open(world, item.id, request({ repositoryId: WEB.id }), world.ada)).status,
      ).toBe('unknown');
      expect(codeOf(await link(world, item.id, 'https://github.com/acme/web/issues/1'))).toEqual({
        status: 409,
        code: 'WORK_ITEM_GITHUB_LINKED',
      });
      world.time.now = new Date(NOW.getTime() + 15 * 60_000);
      expect(outcomeOf(await open(world, item.id, body))).toEqual({
        status: 'refused',
        reason: 'not-created',
      });
      expect(posts(world)).toBe(1);
      world.github.behaviour.create = 'creates';
      expect(outcomeOf(await open(world, item.id, request())).status).toBe('created');
      expect(world.github.items).toHaveLength(1);
    });
  });

  test('another decider’s click while one is being made is told it is; once it is stale it is found, made by the first', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const first = request();
      // The owner's request, claimed by a process that died before GitHub answered: GitHub did make it.
      const words = (await githubOf(world, item.id, world.oz)).issue;
      world.github.items.push({
        id: 1,
        number: 1,
        kind: 'issue',
        repositoryId: API.id,
        title: words?.title ?? '',
        body: `${words?.body ?? ''}\n\n${githubIssueMarker(first.clientRequestId)}`,
        state: 'open',
        merged: false,
        creator: PERSON.login,
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      });
      await db
        .insertInto('work_item_github_operations')
        .values({
          id: crypto.randomUUID(),
          workspace_id: world.workspaceId,
          work_item_id: item.id,
          actor_id: world.oz.userId,
          client_request_id: first.clientRequestId,
          content_digest: createHash('sha256')
            .update(JSON.stringify([item.id, API.id]))
            .digest('hex'),
          repository_id: API.id,
          repository_full_name: API.fullName,
          marker: githubIssueMarker(first.clientRequestId),
          status: 'pending',
          created_at: NOW,
          updated_at: NOW,
        })
        .execute();
      const second = request({ repositoryId: WEB.id });
      const told = await open(world, item.id, second, world.ada);
      expect([told.status, outcomeOf(told).status]).toEqual([202, 'pending']);
      world.time.now = new Date(NOW.getTime() + 2 * 60_000);
      const found = await open(world, item.id, second, world.ada);
      expect([found.status, outcomeOf(found).status]).toEqual([201, 'created']);
      expect(posts(world)).toBe(0);
      const stored = await db
        .selectFrom('work_item_github_links')
        .select(['created_by', 'repository_full_name'])
        .where('work_item_id', '=', item.id)
        .executeTakeFirstOrThrow();
      expect(stored).toEqual({ created_by: world.oz.userId, repository_full_name: API.fullName });
      // The second decider's own request made nothing of its own.
      expect((await operationsOf(world)).map((row) => row.actor_id)).toEqual([world.oz.userId]);
    });
  });

  test('an issue found by its marker after it was linked to another item is said so, and the item may open another', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const other = firstOf((await aConverted(world, { title: 'Diğer' })).items);
      world.creates.answerLost = true;
      const body = request();
      expect(outcomeOf(await open(world, item.id, body)).status).toBe('unknown');
      expect((await link(world, other.id, 'https://github.com/acme/api/issues/1')).status).toBe(
        201,
      );
      world.creates.answerLost = false;
      expect(codeOf(await open(world, item.id, body))).toEqual({
        status: 409,
        code: 'GITHUB_WORK_LINKED_ELSEWHERE',
      });
      expect(codeOf(await open(world, item.id, body))).toEqual({
        status: 409,
        code: 'GITHUB_WORK_LINKED_ELSEWHERE',
      });
      expect(outcomeOf(await open(world, item.id, request())).status).toBe('created');
      expect(world.github.items).toHaveLength(2);
    });
  });

  test('a look that found nothing does not undo the issue another request found and linked meanwhile', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      world.github.behaviour.create = 'fails';
      const body = request();
      expect(outcomeOf(await open(world, item.id, body)).status).toBe('unknown');
      // The first look has read GitHub's list, empty, and waits; GitHub then lists the issue, and a second look links it.
      const listed = Promise.withResolvers<undefined>();
      const looked = { ...Promise.withResolvers<undefined>(), resolved: false };
      world.hold.after = async (call): Promise<void> => {
        if (call !== `GET /repos/${API.fullName}/issues` || looked.resolved) return;
        looked.resolved = true;
        looked.resolve(undefined);
        await listed.promise;
      };
      const first = open(world, item.id, body);
      await looked.promise;
      world.github.items.push(aStubIssue(1, `\n\n${githubIssueMarker(body.clientRequestId)}`));
      const second = await open(world, item.id, body);
      expect([second.status, outcomeOf(second).status]).toEqual([201, 'created']);
      listed.resolve(undefined);
      const late = await first;
      expect([late.status, outcomeOf(late).status]).toEqual([202, 'unknown']);
      expect((await operationsOf(world)).map((row) => row.status)).toEqual(['created']);
      expect(outcomeOf(await open(world, item.id, body)).status).toBe('created');
      expect(posts(world)).toBe(1);
    });
  });

  test('one request id sent for two items at once is one claim: the other is a conflict, and one issue is made', async () => {
    // Two connections, and both claims held at their insert until both are there: each has looked for the id and found none.
    const clone = await cloneIntegrationDatabase();
    clones.push(clone);
    await sql`
      create function hold_the_claim() returns trigger language plpgsql as
      $$ begin perform pg_advisory_xact_lock_shared(4242); return new; end $$
    `.execute(clone.db);
    await sql`
      create trigger hold_the_claim before insert on work_item_github_operations
      for each row execute function hold_the_claim()
    `.execute(clone.db);
    const world = await aWorld(clone.db);
    const item = firstOf((await aConverted(world)).items);
    const other = firstOf((await aConverted(world, { title: 'Diğer' })).items);
    const gate = await anAdvisoryGate(clone.db, 4242);
    const body = request();
    const both = Promise.all([open(world, item.id, body), open(world, other.id, body)]);
    try {
      await gate.waitedOnBy(2);
    } finally {
      await gate.open();
    }
    const answers = await both;
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(answers.map((answer) => codeOf(answer).code)).toContain('GITHUB_REQUEST_CONFLICT');
    expect(world.github.items).toHaveLength(1);
    expect(posts(world)).toBe(1);
  });

  test('linking the item’s issue again after its repository was renamed is the same link', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      world.github.items.push(aStubIssue(1, 'Var olan'));
      const url = 'https://github.com/acme/api/issues/1';
      expect((await link(world, item.id, url)).status).toBe(201);
      // Linked when the repository had its old name; GitHub knows it by its new one, the same id.
      await db
        .updateTable('work_item_github_links')
        .set({ repository_full_name: 'acme/old-api' })
        .where('work_item_id', '=', item.id)
        .execute();
      const again = await link(world, item.id, url);
      expect(again.status).toBe(200);
      expect(await operationsOf(world)).toEqual([]);
      // Another number is other work, said before GitHub is asked, whether or not GitHub has it.
      const asked = world.github.calls.length;
      expect(codeOf(await link(world, item.id, 'https://github.com/acme/api/issues/99'))).toEqual({
        status: 409,
        code: 'WORK_ITEM_GITHUB_LINKED',
      });
      expect(world.github.calls).toHaveLength(asked);
    });
  });

  test('a repository GitHub does not list for the person is refused as no access, and nothing is claimed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const refused = await open(world, item.id, request({ repositoryId: 999 }));
      expect([refused.status, refused.body]).toEqual([
        200,
        { status: 'refused', reason: 'no-access' },
      ]);
      expect(await operationsOf(world)).toEqual([]);
      expect(posts(world)).toBe(0);
    });
  });

  test('no installation, no authorization, a limit and GitHub down are each said as themselves, and nothing is claimed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, { installed: false });
      const item = firstOf((await aConverted(world)).items);
      expect(codeOf(await open(world, item.id, request()))).toEqual({
        status: 409,
        code: 'GITHUB_NOT_CONNECTED',
      });
    });
    await withRollback(async (db) => {
      const world = await aWorld(db, { authorized: false });
      const item = firstOf((await aConverted(world)).items);
      expect(codeOf(await open(world, item.id, request()))).toEqual({
        status: 409,
        code: 'GITHUB_AUTHORIZATION_REQUIRED',
      });
    });
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      world.github.behaviour.limit = { times: 1, retryAfter: 30 };
      const limited = await open(world, item.id, request());
      expect(codeOf(limited)).toEqual({ status: 429, code: 'RATE_LIMITED' });
      expect(limited.headers.get('retry-after')).toBe('30');
      world.github.behaviour.unreachable = true;
      expect(codeOf(await open(world, item.id, request()))).toEqual({
        status: 503,
        code: 'GITHUB_UNAVAILABLE',
      });
      expect(await operationsOf(world)).toEqual([]);
    });
  });

  test('only a decider, and only the idea’s first work decided Yap, before anything is read or sent', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { yap, items } = await aConverted(world, { children: ['Alt'] });
      const [epic, child] = items;
      if (epic === undefined || child === undefined) throw new Error('two');
      // A member and a guest are refused whatever the body says; a stranger is told there is no workspace.
      for (const [who, code, status] of [
        [world.mel, 'IDEA_DECIDERS_ONLY', 403],
        [world.gul, 'FORBIDDEN', 403],
        [world.stranger, 'WORKSPACE_NOT_FOUND', 404],
      ] as const) {
        expect(codeOf(await open(world, epic.id, { nonsense: true }, who))).toEqual({
          status,
          code,
        });
        expect(codeOf(await link(world, epic.id, 'not a url', who))).toEqual({ status, code });
      }
      // A sub-item, and an item no idea became.
      expect(codeOf(await open(world, child.id, request()))).toEqual({
        status: 409,
        code: 'WORK_ITEM_NOT_IDEA_WORK',
      });
      const plain = await world.call('POST', `${world.base}/work-items`, world.oz, {
        title: 'Bir iş',
        projectId: world.list.id,
      });
      expect(codeOf(await open(world, (plain.body as WorkItem).id, request()))).toEqual({
        status: 409,
        code: 'WORK_ITEM_NOT_IDEA_WORK',
      });
      // An idea whose Yap was changed after its work was made sends nothing.
      const changed = await world.call(
        'POST',
        `${world.base}/ideas/${yap.idea.id}/decision`,
        world.oz,
        { value: 'no', reason: 'Vazgeçtik', basedOn: yap.eventId },
      );
      expect(changed.status).toBe(200);
      expect(codeOf(await open(world, epic.id, request()))).toEqual({
        status: 409,
        code: 'WORK_ITEM_NOT_IDEA_WORK',
      });
      expect(codeOf(await link(world, epic.id, 'https://github.com/acme/api/issues/1'))).toEqual({
        status: 409,
        code: 'WORK_ITEM_NOT_IDEA_WORK',
      });
      expect(world.github.calls).toEqual([]);
      expect(await operationsOf(world)).toEqual([]);
    });
  });
});

describe('integration: a decider links an issue or pull request that exists', () => {
  const anIssue = (world: World, number: number, kind: 'issue' | 'pull', merged = false): void => {
    world.github.items.push({
      id: 9000 + number,
      number,
      kind,
      repositoryId: API.id,
      title: kind === 'pull' ? 'Karanlık mod ekle' : 'Karanlık mod',
      body: '',
      state: merged ? 'closed' : 'open',
      merged,
      creator: 'octocat',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  };

  test('an issue and a merged pull request are stored as GitHub says them, read as the installation, and audited', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const pullItem = firstOf((await aConverted(world, { title: 'PR için' })).items);
      anIssue(world, 5, 'issue');
      anIssue(world, 6, 'pull', true);
      const linked = await link(world, item.id, 'https://github.com/acme/api/issues/5');
      expect(linked.status).toBe(201);
      expect(linked.body).toMatchObject({
        kind: 'issue',
        number: 5,
        state: 'open',
        origin: 'linked',
      });
      expect(world.github.callers[world.github.calls.indexOf('GET /repos/acme/api/issues/5')]).toBe(
        'installation',
      );
      const pull = await link(world, pullItem.id, 'https://github.com/ACME/api/pull/6');
      expect(pull.status).toBe(201);
      expect(pull.body).toEqual({
        workItemId: pullItem.id,
        repository: API.fullName,
        kind: 'pull',
        number: 6,
        title: 'Karanlık mod ekle',
        state: 'merged',
        origin: 'linked',
        url: 'https://github.com/acme/api/pull/6',
      });
      // The same again is the same link; another address for a linked item is refused.
      expect((await link(world, item.id, 'https://github.com/acme/api/issues/5')).status).toBe(200);
      expect(codeOf(await link(world, item.id, 'https://github.com/acme/api/issues/6'))).toEqual({
        status: 409,
        code: 'WORK_ITEM_GITHUB_LINKED',
      });
      const trail = await db
        .selectFrom('audit_log')
        .select(['metadata'])
        .where('workspace_id', '=', world.workspaceId)
        .where('action', '=', 'work_item.github_linked')
        .execute();
      const byNumber = (row: { metadata: unknown }): string =>
        (row.metadata as { number: string }).number;
      expect(
        trail
          .toSorted((one, two) => byNumber(one).localeCompare(byNumber(two)))
          .map((row) => row.metadata),
      ).toEqual([
        { repository: 'acme/api', number: '5', kind: 'issue' },
        { repository: 'acme/api', number: '6', kind: 'pull' },
      ]);
      // A linked issue is not what is offered next: only an opened one says where ideas' issues go.
      expect((await githubOf(world, item.id)).defaultRepository).toBeNull();
      expect(posts(world)).toBe(0);
    });
  });

  test('a GitHub item linked to an item in the trash is free for one in use, and the item put back comes without it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const other = firstOf((await aConverted(world, { title: 'Diğer' })).items);
      anIssue(world, 5, 'issue');
      const url = 'https://github.com/acme/api/issues/5';
      expect((await link(world, item.id, url)).status).toBe(201);
      const gone = await world.call('DELETE', `${world.base}/work-items/${item.id}`, world.oz);
      expect(gone.status).toBe(200);
      const { deletionId } = gone.body as DeletedWorkItem;
      const restore = `${world.base}/trash/${deletionId}/restore`;

      expect((await link(world, other.id, url)).status).toBe(201);
      expect((await world.call('POST', restore, world.oz)).status).toBe(200);
      expect((await githubOf(world, item.id)).link).toBeNull();
      expect((await githubOf(world, other.id)).link).toMatchObject({ number: 5 });
    });
  });

  test('a GitHub item linked to another item is refused; one neither the person nor the App reaches is not there', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const other = firstOf((await aConverted(world, { title: 'Diğer' })).items);
      anIssue(world, 5, 'issue');
      expect((await link(world, item.id, 'https://github.com/acme/api/issues/5')).status).toBe(201);
      expect(codeOf(await link(world, other.id, 'https://github.com/acme/api/issues/5'))).toEqual({
        status: 409,
        code: 'GITHUB_WORK_LINKED_ELSEWHERE',
      });
      for (const url of [
        'https://github.com/acme/api/issues/404',
        'https://github.com/someone/private/issues/1',
      ])
        expect(codeOf(await link(world, other.id, url))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      expect(codeOf(await link(world, other.id, 'https://example.com/acme/api/issues/1'))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    });
  });
});

describe('integration: the sweep of the attempts to open an issue', () => {
  test('takes a workspace’s attempts past thirty days since their last change, and nothing else', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = firstOf((await aConverted(world)).items);
      const old = new Date(NOW.getTime() - (GITHUB_OPERATIONS_KEPT_DAYS + 1) * 86_400_000);
      const recent = new Date(NOW.getTime() - (GITHUB_OPERATIONS_KEPT_DAYS - 1) * 86_400_000);
      for (const [at, status, issue] of [
        [old, 'created', 1],
        [old, 'refused', null],
        [recent, 'refused', null],
      ] as const) {
        const requestId = crypto.randomUUID();
        await db
          .insertInto('work_item_github_operations')
          .values({
            id: crypto.randomUUID(),
            workspace_id: world.workspaceId,
            work_item_id: item.id,
            actor_id: world.oz.userId,
            client_request_id: requestId,
            content_digest: 'a'.repeat(64),
            repository_id: API.id,
            repository_full_name: API.fullName,
            marker: githubIssueMarker(requestId),
            status,
            reason: status === 'refused' ? 'no-access' : null,
            issue_number: issue,
            created_at: at,
            updated_at: at,
          })
          .execute();
      }
      const clock = fixedClock(NOW);
      // Another workspace's turn takes none of this one's.
      expect(await sweepGitHubOperations(db, clock, world.elsewhereId)).toBe(0);
      expect(await sweepGitHubOperations(db, clock, world.workspaceId)).toBe(2);
      expect((await operationsOf(world)).map((row) => row.status)).toEqual(['refused']);
      expect(await sweepGitHubOperations(db, clock, world.workspaceId)).toBe(0);
    });
  });
});
