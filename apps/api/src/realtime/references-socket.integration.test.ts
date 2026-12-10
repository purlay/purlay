/**
 * A message sent over a real socket that refers to a work item is held to the workspace's grant of projects (D-391, D-289): the
 * socket's frames carry the workspace's grants as a request does, so where the operator granted projects the send is taken, and
 * where projects is not granted it is refused on its words, as the HTTP send is.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { messageId, type ServerFrame } from '@purlay/types';
import { compositionFor } from '../composition';
import { createApp, type HttpApplication } from '../ingress/http/app';
import { fixedClock } from '../platform/clock';
import { anItem } from '../testing/item-references';
import { testConfig, testDependencies } from '../testing/doubles';
import { aSignedInUser } from '../testing/signed-in';
import { aUniqueSlug } from '../testing/users';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const clock = fixedClock(NOW);
const origin = 'https://purlay.test';
let cloned: ClonedDatabase;
let db: Executor;
let app: HttpApplication;
let url = '';

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  app = createApp(
    testDependencies({
      database: db,
      clock,
      config: testConfig({ APP_URL: origin }),
      composition: compositionFor(undefined, 'managed'),
    }),
  );
  url = `ws://localhost:${String(app.listen(0))}/ws`;
}, CLONE_HOOK_MS);

afterAll(async () => {
  await app.stop(true);
  await cloned.drop();
}, DROP_HOOK_MS);

/** A workspace of `userId`'s with one channel they are in, granted projects or not, and an item of it. */
const aWorkspace = async (
  userId: string,
  projects: boolean,
): Promise<{ readonly channelId: string; readonly item: string }> => {
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Soket', slug: aUniqueSlug('refsock') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'owner' })
    .execute();
  if (projects)
    await db
      .insertInto('workspace_modules')
      .values({
        workspace_id: workspaceId,
        module: 'projects',
        state: 'on',
        valid_until: null,
        source: 'operator',
        changed_at: NOW,
      })
      .execute();
  const { id: channelId } = await db
    .insertInto('channels')
    .values({ workspace_id: workspaceId, name: 'genel', type: 'public', created_by: userId })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('channel_members')
    .values({ channel_id: channelId, user_id: userId, joined_at: new Date(0) })
    .execute();
  return { channelId, item: await anItem(db, workspaceId, NOW) };
};

const answerTo = async (
  cookie: string,
  frame: { readonly id: string; readonly op: string; readonly payload: unknown },
): Promise<ServerFrame | undefined> => {
  const socket = new WebSocket(url, { headers: { cookie, origin } } as unknown as string[]);
  const seen: ServerFrame[] = [];
  socket.addEventListener('message', (event) => {
    seen.push(JSON.parse(String(event.data)) as ServerFrame);
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => {
      resolve();
    });
    socket.addEventListener('error', () => {
      reject(new Error('the socket did not open'));
    });
  });
  socket.send(JSON.stringify(frame));
  const deadline = Date.now() + 5_000;
  while (!seen.some((answer) => answer.refId === frame.id) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 10));
  socket.close();
  return seen.find((answer) => answer.refId === frame.id);
};

describe('integration: a socket send that refers to a work item, under the workspace’s grants', () => {
  test('is taken where projects is granted and refused on its words where it is not', async () => {
    const ada = await aSignedInUser(db, clock, 'refsock');
    const send = async (where: { channelId: string; item: string }): Promise<unknown> => {
      const id = messageId(NOW);
      return await answerTo(ada.cookie, {
        id,
        op: 'MESSAGE_SEND',
        payload: { channelId: where.channelId, content: itemReferenceMarkdown(where.item, 'W-1') },
      });
    };
    expect(await send(await aWorkspace(ada.userId, true))).toMatchObject({ event: 'ACK' });
    expect(await send(await aWorkspace(ada.userId, false))).toMatchObject({
      event: 'ERROR',
      data: { code: 'VALIDATION_FAILED' },
    });
  }, 30_000);
});
