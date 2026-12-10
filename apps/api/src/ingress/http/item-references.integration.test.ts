/**
 * Item references across the two modules, through the real composition (D-388): a message sent over HTTP that refers to a work
 * item is asked of projects through chat's port and indexed, and the item's readers find it on chat's `record-mentions`; an item
 * of another workspace is chat's `404` there.
 *
 * @needs-modules chat, projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { MessageMentionPage, messageId, type WorkItem } from '@purlay/types';
import { composition } from '../../composition';
import { fixedClock } from '../../platform/clock';
import { NOW, testDependencies } from '../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../testing/signed-in';
import { aUniqueSlug } from '../../testing/users';
import { createApp } from './app';

afterAll(closeIntegrationDatabase);

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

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

const aWorkspaceOf = async (db: Executor, owner: SignedInUser, prefix: string): Promise<string> => {
  const { id } = await db
    .insertInto('workspaces')
    .values({ name: 'Atıf', slug: aUniqueSlug(prefix) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: id, user_id: owner.userId, role: 'owner' })
    .execute();
  return id;
};

describe('integration: chat’s messages that mention an item, through the composition', () => {
  test('a message refers to an item over HTTP, its readers find it, and another workspace’s item is a 404', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const oz = await aSignedInUser(db, nextClock(), 'refx-oz');
      const stranger = await aSignedInUser(db, nextClock(), 'refx-stranger');
      const workspace = await aWorkspaceOf(db, oz, 'refx');
      const elsewhere = await aWorkspaceOf(db, stranger, 'refx2');
      const item = async (where: string, who: SignedInUser, title: string): Promise<WorkItem> => {
        const made = await call('POST', `/api/workspaces/${where}/work-items`, who, { title });
        expect(made.status).toBe(201);
        return made.body as WorkItem;
      };
      const target = await item(workspace, oz, 'Sohbette anılan');
      const foreign = await item(elsewhere, stranger, 'Yabancı');
      const channel = await call('POST', `/api/workspaces/${workspace}/channels`, oz, {
        name: 'genel-atif',
        type: 'public',
      });
      expect(channel.status).toBe(201);
      const channelId = (channel.body as { id: string }).id;
      const sent = await call('POST', `/api/channels/${channelId}/messages`, oz, {
        id: messageId(new Date(NOW.getTime() + (tick += 5))),
        content: `bakın ${itemReferenceMarkdown(target.id, 'X-1')}`,
      });
      expect(outcome(sent)).toEqual({ status: 201, code: undefined });
      const refused = await call('POST', `/api/channels/${channelId}/messages`, oz, {
        id: messageId(new Date(NOW.getTime() + (tick += 5))),
        content: `bakın ${itemReferenceMarkdown(foreign.id, 'Y-1')}`,
      });
      expect(outcome(refused)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      const listed = await call(
        'GET',
        `/api/workspaces/${workspace}/record-mentions?module=projects&type=work_item&id=${target.id}`,
        oz,
      );
      expect(outcome(listed)).toEqual({ status: 200, code: undefined });
      if (!Value.Check(MessageMentionPage, listed.body))
        throw new Error('not a MessageMentionPage');
      expect(listed.body.data.map((line) => line.content)).toEqual([
        `bakın ${itemReferenceMarkdown(target.id, 'X-1')}`,
      ]);
      const across = await call(
        'GET',
        `/api/workspaces/${workspace}/record-mentions?module=projects&type=work_item&id=${foreign.id}`,
        oz,
      );
      expect(outcome(across)).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
    });
  });
});
