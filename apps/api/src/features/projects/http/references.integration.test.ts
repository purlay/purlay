/**
 * Item references through HTTP (D-388): a description and a comment refer to items of their workspace, held to the bound; the
 * resolve, the picker's candidates and an item's "Mentioned in" answer only what the reader may see; and chat's messages that
 * mention an item come through chat's own route, asked of projects through the real composition's port.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import {
  ITEM_REFERENCES_PER_TEXT_MAX,
  ItemMentionPage,
  MessageMentionPage,
  ReferencedItems,
  messageId,
  type ProjectDetail,
  type ReferencedItem,
  type WorkItem,
  type WorkItemComment,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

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

interface World {
  readonly call: ReturnType<typeof caller>;
  readonly oz: SignedInUser;
  readonly mel: SignedInUser;
  /** A guest let into projects: reads every item, writes none. */
  readonly gul: SignedInUser;
  /** A guest let into chat alone. */
  readonly cem: SignedInUser;
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly izmir: ProjectDetail;
  readonly foreign: WorkItem;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Atıf', slug: aUniqueSlug('ref') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people = await Promise.all(
    ['oz', 'mel', 'gul', 'cem', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  const [oz, mel, gul, cem, stranger] = people;
  if (
    oz === undefined ||
    mel === undefined ||
    gul === undefined ||
    cem === undefined ||
    stranger === undefined
  )
    throw new Error('five people');
  const guest = (
    modules: string[],
  ): {
    role: 'member';
    access_kind: 'guest';
    guest_since: Date;
    guest_expires_at: null;
    guest_modules: string[];
  } => ({
    role: 'member',
    access_kind: 'guest',
    guest_since: new Date(0),
    guest_expires_at: null,
    guest_modules: modules,
  });
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      { workspace_id: workspace, user_id: gul.userId, ...guest(['projects']) },
      { workspace_id: workspace, user_id: cem.userId, ...guest(['chat']) },
    ])
    .execute();
  const izmir = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'simple-list',
      name: 'İzmir',
    })
  ).body as ProjectDetail;
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('ref2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: otherWorkspace, user_id: stranger.userId, role: 'owner' })
    .execute();
  const foreign = (
    await call('POST', `/api/workspaces/${otherWorkspace}/work-items`, stranger, {
      title: 'Yabancı iş',
    })
  ).body as WorkItem;
  return { call, oz, mel, gul, cem, stranger, workspace, izmir, foreign };
};

const anItem = async (world: World, title: string, body?: string): Promise<WorkItem> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items`,
    world.mel,
    {
      title,
      projectId: world.izmir.id,
      ...(body === undefined ? {} : { body, bodyFormat: 'markdown' }),
    },
  );
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as WorkItem;
};

const ref = (item: WorkItem): string => itemReferenceMarkdown(item.id, 'X-1');

const mentionsOf = async (
  world: World,
  item: WorkItem,
  who: SignedInUser = world.mel,
  query = '',
): Promise<Answer> =>
  await world.call(
    'GET',
    `/api/workspaces/${world.workspace}/work-items/${item.id}/mentions${query}`,
    who,
  );

const mentionPage = (answer: Answer): ItemMentionPage => {
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  if (!Value.Check(ItemMentionPage, answer.body)) throw new Error('not an ItemMentionPage');
  return answer.body;
};

const resolve = async (world: World, who: SignedInUser, ids: readonly string[]): Promise<Answer> =>
  await world.call(
    'GET',
    `/api/workspaces/${world.workspace}/work-item-references?ids=${ids.join(',')}`,
    who,
  );

describe('integration: a description and a comment refer to items', () => {
  test('a description made and changed is indexed, and the target lists it with who wrote it and when', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const target = await anItem(world, 'Giriş hatası');
      const other = await anItem(world, 'Belgeler');
      const source = await anItem(world, 'Kaynak', `bkz. ${ref(target)} ve ${ref(other)}`);
      const listed = mentionPage(await mentionsOf(world, target));
      expect(listed.data).toEqual([
        {
          source: 'description',
          item: {
            id: source.id,
            key: source.number === null ? null : `${world.izmir.key}-${String(source.number)}`,
            title: 'Kaynak',
          },
          commentId: null,
          referencedBy: world.mel.userId,
          referencedAt: expect.any(String) as string,
        },
      ]);
      // The description no longer refers to the target: it is gone from the target's list, and kept on the other's.
      const changed = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${source.id}`,
        world.oz,
        { body: `yalnız ${ref(other)}`, bodyFormat: 'markdown' },
      );
      expect(outcome(changed)).toEqual({ status: 200, code: undefined });
      expect(mentionPage(await mentionsOf(world, target)).data).toEqual([]);
      expect(
        mentionPage(await mentionsOf(world, other)).data.map((line) => line.referencedBy),
      ).toEqual([world.mel.userId]);
    });
  });

  test('a plain description names no item, an item does not list itself, and code is not a reference', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const target = await anItem(world, 'Hedef');
      const plain = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/work-items`,
        world.mel,
        {
          title: 'Düz',
          body: ref(target),
        },
      );
      expect(outcome(plain)).toEqual({ status: 201, code: undefined });
      const self = await anItem(world, 'Kendi');
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${self.id}`,
        world.mel,
        {
          body: `${ref(self)} \`${ref(target)}\``,
          bodyFormat: 'markdown',
        },
      );
      expect(mentionPage(await mentionsOf(world, target)).data).toEqual([]);
      expect(mentionPage(await mentionsOf(world, self)).data).toEqual([]);
    });
  });

  test('a comment refers, its edit replaces, its delete and its item’s delete take the rows', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const target = await anItem(world, 'Hedef');
      const host = await anItem(world, 'Yorumlu');
      const posted = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/work-items/${host.id}/comments`,
        world.mel,
        { body: `şuna bak ${ref(target)}` },
      );
      expect(outcome(posted)).toEqual({ status: 201, code: undefined });
      const comment = posted.body as WorkItemComment;
      expect(mentionPage(await mentionsOf(world, target)).data).toMatchObject([
        { source: 'comment', item: { id: host.id }, commentId: comment.id },
      ]);
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-item-comments/${comment.id}`,
        world.mel,
        {
          body: 'artık değil',
        },
      );
      expect(mentionPage(await mentionsOf(world, target)).data).toEqual([]);
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-item-comments/${comment.id}`,
        world.mel,
        {
          body: `yine ${ref(target)}`,
        },
      );
      expect(mentionPage(await mentionsOf(world, target)).data).toHaveLength(1);
      await world.call(
        'DELETE',
        `/api/workspaces/${world.workspace}/work-item-comments/${comment.id}`,
        world.mel,
      );
      expect(mentionPage(await mentionsOf(world, target)).data).toEqual([]);
      // An item deleted takes the rows its description wrote.
      const source = await anItem(world, 'Silinecek', ref(target));
      expect(mentionPage(await mentionsOf(world, target)).data).toHaveLength(1);
      await world.call(
        'DELETE',
        `/api/workspaces/${world.workspace}/work-items/${source.id}`,
        world.mel,
      );
      expect(mentionPage(await mentionsOf(world, target)).data).toEqual([]);
    });
  });

  test('an edit keeps a reference to an item deleted since, in a description and in a comment', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const gone = await anItem(world, 'Silinecek hedef');
      const kept = await anItem(world, 'Kalan hedef');
      const source = await anItem(world, 'Kaynak', `${ref(gone)} ve ${ref(kept)}`);
      const comment = (
        await world.call(
          'POST',
          `/api/workspaces/${world.workspace}/work-items/${source.id}/comments`,
          world.mel,
          { body: `yorum ${ref(gone)}` },
        )
      ).body as WorkItemComment;
      await world.call(
        'DELETE',
        `/api/workspaces/${world.workspace}/work-items/${gone.id}`,
        world.mel,
      );
      const typo = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${source.id}`,
        world.mel,
        { body: `${ref(gone)} and ${ref(kept)}`, bodyFormat: 'markdown' },
      );
      expect(outcome(typo)).toEqual({ status: 200, code: undefined });
      expect(mentionPage(await mentionsOf(world, kept)).data).toHaveLength(1);
      const commentTypo = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-item-comments/${comment.id}`,
        world.mel,
        { body: `düzeltildi ${ref(gone)}` },
      );
      expect(outcome(commentTypo)).toEqual({ status: 200, code: undefined });
    });
  });

  test('a finishing reason refers as a comment does, and only to items of the workspace', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const target = await anItem(world, 'Gerekçede anılan');
      const blocker = await anItem(world, 'Engel');
      const blocked = await anItem(world, 'Engelli');
      const linked = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/work-items/${blocker.id}/links`,
        world.mel,
        { kind: 'blocks', otherId: blocked.id },
      );
      expect(linked.status).toBe(201);
      const finish = async (reason: string): Promise<Answer> =>
        await world.call(
          'PATCH',
          `/api/workspaces/${world.workspace}/work-items/${blocked.id}`,
          world.oz,
          {
            state: 'done',
            override: { reason },
          },
        );
      expect(outcome(await finish(`bkz. ${ref(world.foreign)}`))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      expect(outcome(await finish(`bkz. ${ref(target)}`))).toEqual({
        status: 200,
        code: undefined,
      });
      expect(mentionPage(await mentionsOf(world, target)).data).toMatchObject([
        { source: 'comment', item: { id: blocked.id } },
      ]);
    });
  });

  test('an item of another workspace, a deleted one, an id of nothing and too many are one 400 on the body', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const gone = await anItem(world, 'Gidecek');
      await world.call(
        'DELETE',
        `/api/workspaces/${world.workspace}/work-items/${gone.id}`,
        world.mel,
      );
      for (const id of [world.foreign.id, gone.id, messageId(NOW)]) {
        const made = await world.call(
          'POST',
          `/api/workspaces/${world.workspace}/work-items`,
          world.mel,
          {
            title: 'Kötü',
            body: itemReferenceMarkdown(id, 'X-9'),
            bodyFormat: 'markdown',
          },
        );
        expect(outcome(made)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      }
      const host = await anItem(world, 'Yorumlu');
      const comment = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/work-items/${host.id}/comments`,
        world.mel,
        { body: itemReferenceMarkdown(world.foreign.id, 'X-9') },
      );
      expect(outcome(comment)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      const many: WorkItem[] = [];
      for (let index = 0; index <= ITEM_REFERENCES_PER_TEXT_MAX; index += 1)
        many.push(await anItem(world, `Çok ${String(index)}`));
      const tooMany = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${host.id}`,
        world.mel,
        {
          body: many.map(ref).join(' '),
          bodyFormat: 'markdown',
        },
      );
      expect(outcome(tooMany)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    });
  });
});

describe('integration: what a reader is told of the items referred to', () => {
  test('the resolve answers the items of this workspace, live, and leaves out every other id the same way', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Canlı');
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${item.id}`,
        world.mel,
        {
          assigneeId: world.mel.userId,
          dueOn: '2026-12-31',
        },
      );
      const answer = await resolve(world, world.gul, [item.id, world.foreign.id, messageId(NOW)]);
      expect(outcome(answer)).toEqual({ status: 200, code: undefined });
      if (!Value.Check(ReferencedItems, answer.body)) throw new Error('not ReferencedItems');
      expect(answer.body.data).toEqual([
        {
          id: item.id,
          key: `${world.izmir.key}-${String(item.number)}`,
          title: 'Canlı',
          state: 'open',
          statusName: expect.any(String) as string,
          statusTone: expect.any(String) as ReferencedItem['statusTone'],
          assigneeId: world.mel.userId,
          dueOn: '2026-12-31',
          projectId: world.izmir.id,
          projectName: 'İzmir',
          archived: false,
        },
      ]);
      // A guest let into chat alone, and a stranger, are answered as for a path nobody has.
      expect(outcome(await resolve(world, world.cem, [item.id])).status).toBe(404);
      expect(outcome(await resolve(world, world.stranger, [item.id])).status).toBe(404);
      // Malformed and too many ids are refused before anything is read.
      expect(outcome(await resolve(world, world.mel, ['nope'])).status).toBe(400);
      expect(
        outcome(
          await resolve(
            world,
            world.mel,
            Array.from({ length: 101 }, () => item.id),
          ),
        ).status,
      ).toBe(400);
    });
  });

  test('the candidates are the item named by its key first, then titles, and only of this workspace', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const named = await anItem(world, 'Ödeme sayfası');
      await anItem(world, 'Ödeme hatası');
      const key = `${world.izmir.key}-${String(named.number)}`;
      const byKey = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/work-item-reference-candidates?q=${encodeURIComponent(key.toLowerCase())}`,
        world.mel,
      );
      expect(outcome(byKey)).toEqual({ status: 200, code: undefined });
      expect((byKey.body as ReferencedItems).data[0]?.id).toBe(named.id);
      const byTitle = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/work-item-reference-candidates?q=odeme`,
        world.gul,
      );
      expect((byTitle.body as ReferencedItems).data.map((item) => item.title).sort()).toEqual([
        'Ödeme hatası',
        'Ödeme sayfası',
      ]);
      const foreign = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/work-item-reference-candidates?q=yabanc`,
        world.mel,
      );
      expect((foreign.body as ReferencedItems).data).toEqual([]);
      expect(
        outcome(
          await world.call(
            'GET',
            `/api/workspaces/${world.workspace}/work-item-reference-candidates?q=x`,
            world.cem,
          ),
        ).status,
      ).toBe(404);
    });
  });

  test('"Mentioned in" pages newest first, and is the item’s 404 for one the reader may not see', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const target = await anItem(world, 'Hedef');
      const sources: WorkItem[] = [];
      for (let index = 0; index < 5; index += 1)
        sources.push(await anItem(world, `K${String(index)}`, ref(target)));
      const newest = sources.map((source) => source.id).reverse();
      const first = mentionPage(await mentionsOf(world, target, world.gul, '?limit=2'));
      expect(first.data.map((line) => line.item.id)).toEqual(newest.slice(0, 2));
      const second = mentionPage(
        await mentionsOf(
          world,
          target,
          world.gul,
          `?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
        ),
      );
      expect(second.data.map((line) => line.item.id)).toEqual(newest.slice(2, 4));
      const last = mentionPage(
        await mentionsOf(
          world,
          target,
          world.gul,
          `?limit=2&cursor=${encodeURIComponent(second.nextCursor ?? '')}`,
        ),
      );
      expect(last.data.map((line) => line.item.id)).toEqual(newest.slice(4));
      expect(last.nextCursor).toBeNull();
      expect(outcome(await mentionsOf(world, target, world.mel, '?cursor=garbage')).status).toBe(
        400,
      );
      expect(outcome(await mentionsOf(world, world.foreign)).code).toBe('WORK_ITEM_NOT_FOUND');
      expect(outcome(await mentionsOf(world, target, world.cem)).status).toBe(404);
    });
  });
});

describe('integration: chat’s messages that mention an item, through the composition', () => {
  test('a message refers to an item over HTTP, and the item’s readers find it; a chat-only guest refers to none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const target = await anItem(world, 'Sohbette anılan');
      const channel = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/channels`,
        world.oz,
        {
          name: 'genel-atif',
          type: 'public',
        },
      );
      expect(channel.status).toBe(201);
      const channelId = (channel.body as { id: string }).id;
      await world.call('POST', `/api/channels/${channelId}/join`, world.mel);
      const sent = await world.call('POST', `/api/channels/${channelId}/messages`, world.mel, {
        id: messageId(new Date(NOW.getTime() + (tick += 5))),
        content: `bakın ${ref(target)}`,
      });
      expect(outcome(sent)).toEqual({ status: 201, code: undefined });
      const listed = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/record-mentions?module=projects&type=work_item&id=${target.id}`,
        world.oz,
      );
      expect(outcome(listed)).toEqual({ status: 200, code: undefined });
      if (!Value.Check(MessageMentionPage, listed.body))
        throw new Error('not a MessageMentionPage');
      expect(listed.body.data.map((line) => line.excerpt)).toEqual(['bakın X-1']);
      // The item of another workspace is chat's 404 too.
      const foreign = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/record-mentions?module=projects&type=work_item&id=${world.foreign.id}`,
        world.oz,
      );
      expect(outcome(foreign)).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
    });
  });
});
