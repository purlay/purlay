/**
 * A block across the whole API (D-478): every `GET` the application documents is asked as the person who blocks, and the
 * blocked person's words may be in none of them. The list of endpoints is `CROSS_TENANT`'s, so a read added later is asked
 * too, without anybody remembering to.
 *
 * What shows the words before the block is the control: an endpoint that never showed them proves nothing, so the ones
 * that must are named, and lifting the block has to bring back exactly what there was.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { messageId, type Message, type ServerFrame } from '@purlay/types';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { userTopic } from '../../../platform/events';
import { inProcessBackplane, type Backplane } from '../../../realtime/bus';
import {
  CROSS_TENANT,
  documentedEndpoints,
  endpointKey,
  pathFor,
  queryFor,
  requestInit,
  type Ids,
} from '../../../testing/cross-tenant';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aMemoryStore } from '../../../testing/storage';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = fixedClock(NOW);
/** In every word the blocked person writes, in the name of the file they send, and in what an edit replaced. */
const CANARY = 'zanzibar';

type Call = (method: string, path: string, who: SignedInUser, body?: unknown) => Promise<Response>;

const caller = (db: Executor, backplane?: Backplane): Call => {
  const app = createApp(
    testDependencies({
      database: db,
      clock,
      storage: aMemoryStore(),
      ...(backplane === undefined ? {} : { backplane }),
    }),
  );
  return async (method, path, who, body) =>
    await app.handle(
      new Request(`https://purlay.test${path}`, requestInit(method, who.cookie, body)),
    );
};

const json = async <Shape>(response: Response, status = 200): Promise<Shape> => {
  const text = await response.text();
  expect({ status: response.status, text }).toMatchObject({ status });
  return JSON.parse(text) as Shape;
};

interface World {
  readonly workspaceId: string;
  readonly channelId: string;
  /** Reads everything: the owner, so no endpoint is closed to them by their role. */
  readonly reader: SignedInUser;
  readonly author: SignedInUser;
  readonly directId: string;
  /** The author's root in the channel, carrying their file and an earlier version. */
  readonly rootId: string;
  /** The reader's question, whose accepted answer is the author's. */
  readonly questionId: string;
  readonly answerId: string;
  readonly fileId: string;
}

const aWorld = async (db: Executor, call: Call): Promise<World> => {
  const reader = await aSignedInUser(db, clock, 'reader');
  const author = await aSignedInUser(db, clock, 'author');
  const { id: workspaceId } = await json<{ id: string }>(
    await call('POST', '/api/workspaces', reader, { name: 'Talk', slug: aUniqueSlug('talk') }),
    201,
  );
  const { id: channelId } = await json<{ id: string }>(
    await call('POST', `/api/workspaces/${workspaceId}/channels`, reader, { name: 'ops' }),
    201,
  );
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: author.userId, role: 'member', joined_at: NOW })
    .execute();
  await db
    .insertInto('channel_members')
    .values({ channel_id: channelId, user_id: author.userId })
    .execute();
  const { id: directId } = await json<{ id: string }>(
    await call('POST', `/api/workspaces/${workspaceId}/dms`, author, { userId: reader.userId }),
    201,
  );

  const fileId = messageId(new Date(NOW.getTime() - 1_000));
  await json(
    await call(
      'POST',
      `/api/workspaces/${workspaceId}/uploads?id=${fileId}&name=${CANARY}.txt`,
      author,
      new TextEncoder().encode('plain'),
    ),
    201,
  );
  const say = async (
    who: SignedInUser,
    where: string,
    body: Record<string, unknown>,
  ): Promise<string> =>
    (
      await json<{ id: string }>(
        await call('POST', `/api/channels/${where}/messages`, who, { id: messageId(NOW), ...body }),
        201,
      )
    ).id;
  const rootId = await say(author, channelId, {
    content: `question ${CANARY} before @${reader.username}`,
    attachmentIds: [fileId],
  });
  await json(
    await call('PATCH', `/api/messages/${rootId}`, author, {
      content: `question ${CANARY} @${reader.username} [${CANARY}](https://example.test/${CANARY})`,
    }),
  );
  await say(reader, channelId, { content: 'an answer of mine', parentId: rootId });
  const questionId = await say(reader, channelId, { content: 'my own question' });
  const answerId = await say(author, channelId, {
    content: `question answered ${CANARY}`,
    parentId: questionId,
  });
  await say(author, directId, { content: `question ${CANARY} in private` });
  await json(
    await call('PUT', `/api/messages/${questionId}/knowledge`, reader, {
      version: 0,
      isQuestion: true,
      assigneeId: null,
      acceptedAnswerId: answerId,
      decisionNote: '',
      decisionUrl: null,
    }),
  );
  for (const id of [rootId, questionId]) {
    for (const [what, body] of [
      ['pin', undefined],
      ['saved', { state: 'in_progress' }],
      ['reminder', { remindAt: new Date(NOW.getTime() + 3_600_000).toISOString() }],
    ] as const) {
      const done = await call('PUT', `/api/messages/${id}/${what}`, reader, body);
      expect({ what, ok: done.ok }).toEqual({ what, ok: true });
    }
    expect(
      (await call('PUT', `/api/messages/${id}/follow`, reader, { following: true })).status,
    ).toBe(200);
  }
  return {
    workspaceId,
    channelId,
    reader,
    author,
    directId,
    rootId,
    questionId,
    answerId,
    fileId,
  };
};

/** The endpoints whose answer to the reader holds the author's words, asked about both of the threads and the pair. */
const endpointsShowing = async (call: Call, world: World): Promise<string[]> => {
  const never = crypto.randomUUID();
  const showing = new Set<string>();
  const asked = [
    [world.channelId, world.rootId],
    [world.channelId, world.questionId],
    [world.channelId, world.answerId],
    [world.directId, world.rootId],
  ] as const;
  for (const endpoint of documentedEndpoints()) {
    const key = endpointKey(endpoint);
    const crossing = CROSS_TENANT[key];
    if (endpoint.method !== 'GET' || crossing === undefined) continue;
    for (const [channelId, message] of asked) {
      const ids = new Proxy(
        {
          workspaceId: world.workspaceId,
          channelId,
          messageId: message,
          memberId: world.author.userId,
          attachmentId: world.fileId,
        } as unknown as Ids,
        { get: (known, name): unknown => (Reflect.get(known, name) as unknown) ?? never },
      );
      const query = queryFor(crossing).replace('q=question', `q=${CANARY}`);
      const answer = await call('GET', pathFor(`${endpoint.path}${query}`, ids), world.reader);
      expect({ key, broke: answer.status >= 500 }).toEqual({ key, broke: false });
      const heard = `${await answer.text()} ${answer.headers.get('content-disposition') ?? ''}`;
      if (heard.includes(CANARY)) showing.add(key);
    }
  }
  return [...showing].sort();
};

/** The reads that show a colleague's words to anybody in the channel: each is a control for the sweep. */
const MUST_SHOW = [
  'GET /api/channels/:channelId/changes',
  'GET /api/channels/:channelId/files',
  'GET /api/channels/:channelId/messages',
  'GET /api/channels/:channelId/pins',
  'GET /api/messages/:messageId',
  'GET /api/messages/:messageId/around',
  'GET /api/messages/:messageId/thread',
  'GET /api/messages/:messageId/versions',
  'GET /api/notifications',
  'GET /api/workspaces/:workspaceId/followed-threads',
  'GET /api/workspaces/:workspaceId/reminders',
  'GET /api/workspaces/:workspaceId/saved',
  'GET /api/workspaces/:workspaceId/search',
  'GET /api/workspaces/:workspaceId/shared',
  'GET /api/workspaces/:workspaceId/unresolved',
];

/** A file is fetched by its id alone, which nothing the reader is sent holds any more (D-478, `API.md`). */
const BY_ID_ALONE = ['GET /api/attachments/:attachmentId'];

const blockOf = async (call: Call, who: SignedInUser, whom: string): Promise<Response> =>
  await call('PUT', `/api/me/blocks/${whom}`, who);

describe('integration: a block across the API', () => {
  test('no read shows the blocked person’s words, and lifting the block brings back every one', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db, call);
      const before = await endpointsShowing(call, world);
      expect(MUST_SHOW.filter((key) => !before.includes(key))).toEqual([]);

      expect((await blockOf(call, world.reader, world.author.userId)).status).toBe(200);
      expect(
        (await endpointsShowing(call, world)).filter((key) => !BY_ID_ALONE.includes(key)),
      ).toEqual([]);

      const lifted = await call('DELETE', `/api/me/blocks/${world.author.userId}`, world.reader);
      expect(lifted.status).toBe(204);
      expect(await endpointsShowing(call, world)).toEqual(before);
    });
  }, 60_000);

  test('the message keeps its place in the conversation, says who wrote it and not what', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db, call);
      await blockOf(call, world.reader, world.author.userId);

      const { data } = await json<{ data: Message[] }>(
        await call('GET', `/api/channels/${world.channelId}/messages`, world.reader),
      );
      const placeholder = data.find((message) => message.id === world.rootId);
      expect(placeholder).toMatchObject({
        blockedSender: true,
        sender: { id: world.author.userId },
        content: '',
        attachments: [],
        mentions: [],
        reactions: [],
        thread: { replyCount: 1 },
      });
      // A client older than the field draws a message that is gone, and not an empty one.
      expect(placeholder?.deletedAt).toBe(placeholder?.createdAt ?? '');
      expect(placeholder?.hiddenForMe).toBeUndefined();
      // The answer keeps its id: saving the question again must not take the accepted answer off it.
      const question = data.find((message) => message.id === world.questionId);
      expect(question?.blockedSender).toBeUndefined();
      expect(question?.thread?.knowledge?.acceptedAnswer).toEqual({
        id: world.answerId,
        content: '',
      });
      // Nor is the reader's own question found by words in that answer, which they are not shown.
      const found = await json<{ data: Message[] }>(
        await call('GET', `/api/workspaces/${world.workspaceId}/search?q=${CANARY}`, world.reader),
      );
      expect(found.data).toEqual([]);
    });
  });

  test('nobody else’s reading changes, and the blocked person is told nothing', async () => {
    await withRollback(async (db) => {
      const told: { topic: string; frame: ServerFrame }[] = [];
      const own = inProcessBackplane();
      const heard: Backplane = {
        ...own,
        node: (deliver, log) => ({
          ...own.node(deliver, log),
          publish: (topic, frame): Promise<void> => {
            told.push({ topic, frame });
            return Promise.resolve();
          },
        }),
      };
      const call = caller(db, heard);
      const world = await aWorld(db, call);
      const seen = async (): Promise<string> =>
        await (await call('GET', `/api/channels/${world.channelId}/messages`, world.author)).text();
      const before = await seen();
      told.length = 0;
      await blockOf(call, world.reader, world.author.userId);
      expect(await seen()).toBe(before);
      expect(new Set(told.map((each) => each.topic))).toEqual(
        new Set([userTopic(world.reader.userId)]),
      );
      expect(told[0]?.frame).toMatchObject({
        event: 'BLOCKS_UPDATED',
        data: { userId: world.author.userId, blocked: true },
      });
      expect(told.some((each) => each.frame.event === 'CHANNEL_STATE')).toBe(true);
      // Their own list, their own view of the reader, and what they hold of themselves say nothing.
      expect(await json(await call('GET', '/api/me/blocks', world.author))).toEqual([]);
      told.length = 0;
      await blockOf(call, world.reader, world.author.userId);
      expect(told).toEqual([]);
    });
  });

  test('a write to the blocker is refused as one to a suspended person is, to the byte', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const world = await aWorld(db, call);
      const [mine] = (
        await json<{ data: Message[] }>(
          await call('GET', `/api/channels/${world.directId}/messages`, world.author),
        )
      ).data;
      const attempts = [
        ['POST', `/api/channels/${world.directId}/messages`, { id: messageId(NOW), content: 'hi' }],
        ['POST', `/api/workspaces/${world.workspaceId}/dms`, { userId: world.reader.userId }],
        ['PATCH', `/api/messages/${mine?.id ?? ''}`, { content: 'changed' }],
        ['PUT', `/api/messages/${mine?.id ?? ''}/pin`, undefined],
        ['PUT', `/api/messages/${mine?.id ?? ''}/reactions/${encodeURIComponent('👍')}`, undefined],
        [
          'PUT',
          `/api/channels/${world.directId}/scheduled/${crypto.randomUUID()}`,
          { content: 'later', sendAt: new Date(NOW.getTime() + 3_600_000).toISOString() },
        ],
      ] as const;
      const refusals = async (): Promise<unknown[]> => {
        const answers: unknown[] = [];
        for (const [method, path, body] of attempts) {
          const answer = await call(method, path, world.author, body);
          // The id of the request is its own; everything else of the two refusals has to be the same.
          const { error } = (await answer.json()) as { error: Record<string, unknown> };
          answers.push({ status: answer.status, code: error['code'], message: error['message'] });
        }
        return answers;
      };
      await blockOf(call, world.reader, world.author.userId);
      const blocked = await refusals();
      await call('DELETE', `/api/me/blocks/${world.author.userId}`, world.reader);
      await db
        .updateTable('users')
        .set({ suspended_at: NOW })
        .where('id', '=', world.reader.userId)
        .execute();
      expect(await refusals()).toEqual(blocked);
      expect(blocked).toEqual(
        attempts.map(() => ({
          status: 403,
          code: 'CONVERSATION_UNAVAILABLE',
          message: 'This person cannot receive messages in this conversation right now.',
        })),
      );
    });
  });
});
