/**
 * An item's comments, mentions and followers over HTTP (D-366, design §6.16, §6.21): who writes, edits and deletes a comment;
 * who is told of a mention, a comment and a finish, and who is not (the actor, a guest whose access no longer reaches
 * projects); the bounds of a comment's mentions, an item's comments and its followers; following and unfollowing, twice.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  COMMENTS_PER_ITEM_MAX,
  FOLLOWERS_PER_ITEM_MAX,
  MENTIONS_PER_COMMENT_MAX,
  WORK_ITEM_COMMENT_MAX,
  type DeletedWorkItem,
  type ProjectDetail,
  type ProjectSnapshot,
  type UserRole,
  type WorkItem,
  type WorkItemComment,
  type WorkItemCommentPage,
} from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';
import { CORE_MEMBER_LEFT } from '@purlay/types';
import type { ModulePorts } from '../../../platform/ports/module-ports';
import type { WorkspaceSeam } from '../../../platform/ports/module-seams';
import { projectsFactConsumers } from '../facts';
import { projectsModule } from '../module';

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

const caller = (db: Executor) => {
  return async (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
  ): Promise<Answer> => {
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
};

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } } | null)?.error?.code;

interface World {
  readonly call: ReturnType<typeof caller>;
  readonly workspaceId: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
  readonly item: WorkItem;
  readonly comments: string;
  readonly follow: string;
  readonly items: string;
}

/** A workspace of ada (owner, the project's lead), bob and cem (members), and an item bob made and nobody holds. */
const aWorld = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>> = {},
): Promise<World> => {
  const call = caller(db);
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Yorumlar', slug: aUniqueSlug('cm') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people: Record<string, SignedInUser> = {};
  for (const [name, role] of Object.entries({
    ada: 'owner',
    bob: 'member',
    cem: 'member',
    ...roles,
  } as Record<string, UserRole>)) {
    const person = await aSignedInUser(db, nextClock(), name);
    people[name] = person;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: person.userId, role })
      .execute();
  }
  const ada = people['ada']!;
  const bob = people['bob']!;
  const project = (
    await call('POST', `/api/workspaces/${workspace.id}/projects`, ada, {
      templateId: 'simple-list',
      name: 'Proje',
      leadId: ada.userId,
    })
  ).body as ProjectDetail;
  const items = `/api/workspaces/${workspace.id}/work-items`;
  const item = (await call('POST', items, bob, { title: 'İş 1', projectId: project.id }))
    .body as WorkItem;
  return {
    call,
    workspaceId: workspace.id,
    people,
    item,
    items,
    comments: `${items}/${item.id}/comments`,
    follow: `${items}/${item.id}/follow`,
  };
};

const who = (world: World, name: string): SignedInUser => {
  const found = world.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

/** The notices of the item, by kind, each to whom. */
const noticesOf = async (
  db: Executor,
  itemId: string,
): Promise<readonly { kind: string; recipient: string }[]> =>
  (
    await sql<{ kind: string; recipient: string }>`
      select kind, user_id::text as recipient from inbox_entries
      where subject_id = ${itemId} order by kind, user_id`.execute(db)
  ).rows;

const followersOf = async (db: Executor, itemId: string): Promise<readonly string[]> =>
  (
    await db
      .selectFrom('work_item_followers')
      .select('user_id')
      .where('item_id', '=', itemId)
      .orderBy('user_id')
      .execute()
  ).map((row) => row.user_id);

const mention = (person: SignedInUser): string => `<@${person.userId}>`;

describe('integration: an item’s comments', () => {
  test('a member comments; the list reads oldest first in pages; the maker of the item follows it from the start', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => who(world, name));
      if (ada === undefined || bob === undefined || cem === undefined) throw new Error('no people');
      expect(await followersOf(db, world.item.id)).toEqual([bob.userId]);
      const made: WorkItemComment[] = [];
      for (const [person, body] of [
        [cem, 'İlk yorum 🚀'],
        [ada, 'ışık testi tamam'],
        [cem, 'Üçüncü'],
      ] as const) {
        const answer = await world.call('POST', world.comments, person, { body });
        expect(answer.status).toBe(201);
        made.push(answer.body as WorkItemComment);
      }
      expect(made[0]).toMatchObject({
        itemId: world.item.id,
        kind: 'comment',
        authorId: cem.userId,
        body: 'İlk yorum 🚀',
        editedAt: null,
      });
      const first = (await world.call('GET', `${world.comments}?limit=2`, bob))
        .body as WorkItemCommentPage;
      expect(first.data.map((comment) => comment.body)).toEqual([
        'İlk yorum 🚀',
        'ışık testi tamam',
      ]);
      const second = (
        await world.call('GET', `${world.comments}?limit=2&after=${first.nextCursor ?? ''}`, bob)
      ).body as WorkItemCommentPage;
      expect([second.data.map((comment) => comment.body), second.nextCursor]).toEqual([
        ['Üçüncü'],
        null,
      ]);
      // Those who comment follow too.
      expect(await followersOf(db, world.item.id)).toEqual(
        [ada.userId, bob.userId, cem.userId].toSorted(),
      );
    });
  });

  test('an empty comment, one too long, and one not valid text are refused on the body; the length is counted in code points', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const bob = who(world, 'bob');
      for (const body of ['', 'ş'.repeat(WORK_ITEM_COMMENT_MAX + 1), 'a\u0000b']) {
        const answer = await world.call('POST', world.comments, bob, { body });
        expect([answer.status, code(answer)]).toEqual([400, 'VALIDATION_FAILED']);
      }
      expect(
        (
          await world.call('POST', world.comments, bob, {
            body: '🚀'.repeat(WORK_ITEM_COMMENT_MAX),
          })
        ).status,
      ).toBe(201);
    });
  });

  test('a mention of a member tells them once and makes them follow; of a stranger, or more than the bound, is refused on the body', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => who(world, name));
      if (ada === undefined || bob === undefined || cem === undefined) throw new Error('no people');
      const said = await world.call('POST', world.comments, ada, {
        body: `${mention(cem)} bakar mısın? ${mention(cem)} ve ${mention(ada)}`,
      });
      expect(said.status).toBe(201);
      expect(await followersOf(db, world.item.id)).toEqual(
        [ada.userId, bob.userId, cem.userId].toSorted(),
      );
      const told = await noticesOf(db, world.item.id);
      // Cem is told once of the mention, and not again of the comment; bob, who follows, of the comment; ada, the actor, of nothing.
      expect(told).toEqual(
        [
          { kind: 'work_item_commented', recipient: bob.userId },
          { kind: 'work_item_mentioned', recipient: cem.userId },
        ].toSorted((a, b) => (a.kind + a.recipient).localeCompare(b.kind + b.recipient)),
      );
      const stranger = await aSignedInUser(db, nextClock(), 'stranger');
      const refused = await world.call('POST', world.comments, ada, {
        body: `${mention(stranger)} merhaba`,
      });
      expect([refused.status, code(refused)]).toEqual([400, 'VALIDATION_FAILED']);
      expect(JSON.stringify(refused.body)).toContain('body');
      const many = Array.from({ length: MENTIONS_PER_COMMENT_MAX + 1 }, () => crypto.randomUUID())
        .map((id) => `<@${id}>`)
        .join(' ');
      const tooMany = await world.call('POST', world.comments, ada, { body: many });
      expect([tooMany.status, code(tooMany)]).toEqual([400, 'VALIDATION_FAILED']);
    });
  });

  test('one comment tells each person once, by the strongest reason: a follower who is mentioned is told of the mention only; a later comment is a notice of its own', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => who(world, name));
      if (ada === undefined || bob === undefined || cem === undefined) throw new Error('no people');
      // Bob made the item and follows it; cem follows it too.
      expect((await world.call('PUT', world.follow, cem)).status).toBe(200);
      const said = await world.call('POST', world.comments, ada, {
        body: `${mention(bob)} ve ${mention(cem)} bakar mısınız?`,
      });
      expect(said.status).toBe(201);
      expect(await noticesOf(db, world.item.id)).toEqual(
        [
          { kind: 'work_item_mentioned', recipient: bob.userId },
          { kind: 'work_item_mentioned', recipient: cem.userId },
        ].toSorted((a, b) => (a.kind + a.recipient).localeCompare(b.kind + b.recipient)),
      );
      // A second comment that names nobody is one more notice each, as a comment: two comments, two lines.
      expect((await world.call('POST', world.comments, ada, { body: 'Bir daha' })).status).toBe(
        201,
      );
      const told = await noticesOf(db, world.item.id);
      expect(told.filter((notice) => notice.recipient === bob.userId).map((n) => n.kind)).toEqual([
        'work_item_commented',
        'work_item_mentioned',
      ]);
    });
  });

  test('a guest follower whose access no longer reaches projects is told nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, { gul: 'member' });
      const gul = who(world, 'gul');
      // A guest let into chat alone.
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: new Date(0),
          guest_expires_at: null,
          guest_modules: ['chat'],
        })
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', gul.userId)
        .execute();
      await db
        .insertInto('work_item_followers')
        .values({ workspace_id: world.workspaceId, item_id: world.item.id, user_id: gul.userId })
        .execute();
      await world.call('POST', world.comments, who(world, 'ada'), { body: 'Bir yorum' });
      const told = await noticesOf(db, world.item.id);
      expect(told.map((notice) => notice.recipient)).not.toContain(gul.userId);
      expect(told.map((notice) => notice.recipient)).toContain(who(world, 'bob').userId);
    });
  });

  test('its author edits it, nobody else may; its author or an admin deletes it, and an admin’s delete is on the trail', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => who(world, name));
      if (ada === undefined || bob === undefined || cem === undefined) throw new Error('no people');
      const comment = (await world.call('POST', world.comments, cem, { body: 'Yazım hatası' }))
        .body as WorkItemComment;
      const path = `/api/workspaces/${world.workspaceId}/work-item-comments/${comment.id}`;
      const edited = await world.call('PATCH', path, cem, { body: 'Yazım hatası yok' });
      expect(edited.status).toBe(200);
      expect((edited.body as WorkItemComment).editedAt).not.toBeNull();
      // The same words again change nothing, and say so by keeping the time it was edited.
      const again = await world.call('PATCH', path, cem, { body: 'Yazım hatası yok' });
      expect((again.body as WorkItemComment).editedAt).toBe(
        (edited.body as WorkItemComment).editedAt,
      );
      for (const other of [bob, ada]) {
        const refused = await world.call('PATCH', path, other, { body: 'Benim sözüm' });
        expect([refused.status, code(refused)]).toEqual([403, 'FORBIDDEN']);
      }
      expect((await world.call('DELETE', path, bob)).status).toBe(403);
      expect((await world.call('DELETE', path, ada)).status).toBe(204);
      expect((await world.call('DELETE', path, ada)).status).toBe(404);
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'target_type', 'target_id', 'actor_user_id'])
        .where('workspace_id', '=', world.workspaceId)
        .where('action', '=', 'comment.deleted')
        .execute();
      expect(trail).toEqual([
        {
          action: 'comment.deleted',
          target_type: 'comment',
          target_id: comment.id,
          actor_user_id: ada.userId,
        },
      ]);
      // Its author's own delete is not on the trail.
      const own = (await world.call('POST', world.comments, cem, { body: 'Geri alıyorum' }))
        .body as WorkItemComment;
      expect(
        (
          await world.call(
            'DELETE',
            `/api/workspaces/${world.workspaceId}/work-item-comments/${own.id}`,
            cem,
          )
        ).status,
      ).toBe(204);
      expect(
        await db.selectFrom('audit_log').select('id').where('target_id', '=', own.id).execute(),
      ).toEqual([]);
    });
  });

  test('its author fixes a comment that mentions somebody who has since left: the old mention stays, a new one is checked', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => who(world, name));
      if (ada === undefined || bob === undefined || cem === undefined) throw new Error('no people');
      const comment = (
        await world.call('POST', world.comments, cem, { body: `${mention(bob)} bakar mısn?` })
      ).body as WorkItemComment;
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', bob.userId)
        .execute();
      const path = `/api/workspaces/${world.workspaceId}/work-item-comments/${comment.id}`;
      const fixed = await world.call('PATCH', path, cem, { body: `${mention(bob)} bakar mısın?` });
      expect(fixed.status).toBe(200);
      // A newly added mention of somebody who is not here is still refused.
      const stranger = await aSignedInUser(db, nextClock(), 'stranger2');
      const refused = await world.call('PATCH', path, cem, {
        body: `${mention(bob)} ve ${mention(stranger)} bakar mısın?`,
      });
      expect([refused.status, code(refused)]).toEqual([400, 'VALIDATION_FAILED']);
      expect(ada.userId).toBeDefined();
    });
  });

  test('a finishing reason is neither edited nor deleted on its own, and is not counted against the item’s comments', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const ada = who(world, 'ada');
      const reason = crypto.randomUUID();
      await db
        .insertInto('work_item_comments')
        .values({
          id: reason,
          workspace_id: world.workspaceId,
          item_id: world.item.id,
          kind: 'override_reason',
          author_id: ada.userId,
          body: 'Tedarikçi onayı gelmeden bitirildi',
        })
        .execute();
      const path = `/api/workspaces/${world.workspaceId}/work-item-comments/${reason}`;
      expect((await world.call('PATCH', path, ada, { body: 'Başka bir şey' })).status).toBe(403);
      expect((await world.call('DELETE', path, ada)).status).toBe(403);
      // An item at its bound of comments, one reason among them, still takes the last comment.
      await sql`insert into work_item_comments (id, workspace_id, item_id, author_id, body)
                select gen_random_uuid(), ${world.workspaceId}, ${world.item.id}, ${ada.userId}, 'Dolgu ' || n
                from generate_series(1, ${COMMENTS_PER_ITEM_MAX - 1}) as n`.execute(db);
      expect((await world.call('POST', world.comments, ada, { body: 'Bininci' })).status).toBe(201);
      const refused = await world.call('POST', world.comments, ada, { body: 'Bin birinci' });
      expect([refused.status, code(refused)]).toEqual([409, 'COMMENTS_LIMIT']);
      // Deleted for good with its item, as every comment is.
      const gone = await world.call('DELETE', `${world.items}/${world.item.id}`, who(world, 'bob'));
      const { deletionId } = gone.body as DeletedWorkItem;
      const trash = `/api/workspaces/${world.workspaceId}/trash/${deletionId}`;
      expect((await world.call('DELETE', trash, ada)).status).toBe(204);
      expect(
        await db
          .selectFrom('work_item_comments')
          .select('id')
          .where('item_id', '=', world.item.id)
          .execute(),
      ).toEqual([]);
    });
  });

  test('an item counts the comments people write on it, made and deleted, not its finishing reasons; a comment is no change of the item (design §6.26)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = [who(world, 'ada'), who(world, 'bob'), who(world, 'cem')];
      const counted = async (): Promise<unknown> =>
        (await world.call('GET', `${world.items}/${world.item.id}`, ada)).body;
      const first = (await world.call('POST', world.comments, bob, { body: 'Bir' })).body as {
        id: string;
      };
      await world.call('POST', world.comments, cem, { body: 'İki 🚀' });
      expect(await counted()).toMatchObject({
        commentCount: 2,
        // Neither moved the item's time or author of change.
        updatedAt: world.item.updatedAt,
        updatedBy: world.item.updatedBy,
      });
      // A finishing reason is not counted; an edit is no new comment; a delete is one fewer.
      await db
        .insertInto('work_item_comments')
        .values({
          id: crypto.randomUUID(),
          workspace_id: world.workspaceId,
          item_id: world.item.id,
          kind: 'override_reason',
          author_id: ada.userId,
          body: 'Onay beklenmeden bitirildi',
        })
        .execute();
      const comment = `/api/workspaces/${world.workspaceId}/work-item-comments/${first.id}`;
      await world.call('PATCH', comment, bob, { body: 'Bir, düzeltildi' });
      expect(await counted()).toMatchObject({ commentCount: 2 });
      expect((await world.call('DELETE', comment, bob)).status).toBe(204);
      expect(await counted()).toMatchObject({ commentCount: 1 });
      // The snapshot carries it, and a comment answers it `200` where nothing else changed.
      const project = world.item.projectId ?? '';
      const snapshot = `/api/workspaces/${world.workspaceId}/projects/${project}/items`;
      const before = await world.call('GET', snapshot, ada);
      expect(
        (before.body as ProjectSnapshot).items.find((item) => item.id === world.item.id),
      ).toMatchObject({ commentCount: 1 });
      await world.call('POST', world.comments, ada, { body: 'Üç' });
      const after = await world.call('GET', snapshot, ada);
      expect(
        (after.body as ProjectSnapshot).items.find((item) => item.id === world.item.id),
      ).toMatchObject({ commentCount: 2 });
    });
  });

  test('a comment of another workspace, or none, is not found; a stranger to the workspace finds no item to comment on', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const other = await aWorld(db);
      const theirs = (
        await other.call('POST', other.comments, who(other, 'bob'), { body: 'Onların' })
      ).body as WorkItemComment;
      const path = `/api/workspaces/${world.workspaceId}/work-item-comments/${theirs.id}`;
      for (const [method, body] of [
        ['PATCH', { body: 'x' }],
        ['DELETE', undefined],
      ] as const) {
        const answer = await world.call(method, path, who(world, 'ada'), body);
        expect([answer.status, code(answer)]).toEqual([404, 'COMMENT_NOT_FOUND']);
      }
      const crossed = await world.call(
        'POST',
        `${world.items}/${other.item.id}/comments`,
        who(world, 'ada'),
        {
          body: 'x',
        },
      );
      expect([crossed.status, code(crossed)]).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
    });
  });
});

describe('integration: following an item', () => {
  test('follow and unfollow are idempotent; the answer says whether the caller follows', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const cem = who(world, 'cem');
      expect((await world.call('GET', world.follow, cem)).body).toEqual({ following: false });
      for (let twice = 0; twice < 2; twice += 1) {
        expect((await world.call('PUT', world.follow, cem)).body).toEqual({ following: true });
      }
      expect(await followersOf(db, world.item.id)).toContain(cem.userId);
      for (let twice = 0; twice < 2; twice += 1) {
        expect((await world.call('DELETE', world.follow, cem)).body).toEqual({ following: false });
      }
      expect(await followersOf(db, world.item.id)).not.toContain(cem.userId);
    });
  });

  test('the assignee follows; a move between open statuses tells nobody, finishing and reopening tell the followers but the actor', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => who(world, name));
      if (ada === undefined || bob === undefined || cem === undefined) throw new Error('no people');
      const path = `${world.items}/${world.item.id}`;
      await world.call('PATCH', path, ada, { assigneeId: cem.userId });
      expect(await followersOf(db, world.item.id)).toEqual([bob.userId, cem.userId].toSorted());
      await db.deleteFrom('inbox_entries').where('subject_id', '=', world.item.id).execute();
      await world.call('PATCH', path, cem, { state: 'done' });
      expect(await noticesOf(db, world.item.id)).toEqual([
        { kind: 'work_item_status_changed', recipient: bob.userId },
      ]);
      await world.call('PATCH', path, bob, { state: 'open' });
      expect(
        (await noticesOf(db, world.item.id)).filter((notice) => notice.recipient === cem.userId),
      ).toEqual([{ kind: 'work_item_status_changed', recipient: cem.userId }]);
      // Each notice says which of the two happened, so its sentence is "finished" or "reopened", never "finished or reopened".
      const params = await db
        .selectFrom('inbox_entries')
        .select(['user_id', 'params'])
        .where('subject_id', '=', world.item.id)
        .orderBy('id')
        .execute();
      expect(params.map((row) => [row.user_id, (row.params as { state?: string }).state])).toEqual([
        [bob.userId, 'done'],
        [cem.userId, 'open'],
      ]);
    });
  });

  test(`the follower past ${String(FOLLOWERS_PER_ITEM_MAX)} who asks is refused; one the product would add is skipped`, async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const ada = who(world, 'ada');
      await sql`
        with people as (
          insert into users (id, email, username, display_name)
          select gen_random_uuid(), 'f' || n || '-' || ${world.workspaceId} || '@example.test',
                 'f' || n || '-' || left(${world.workspaceId}, 8), 'Takipçi ' || n
          from generate_series(1, ${FOLLOWERS_PER_ITEM_MAX - 1}) as n
          returning id
        )
        insert into work_item_followers (workspace_id, item_id, user_id)
        select ${world.workspaceId}, ${world.item.id}, id from people`.execute(db);
      expect((await followersOf(db, world.item.id)).length).toBe(FOLLOWERS_PER_ITEM_MAX);
      const refused = await world.call('PUT', world.follow, who(world, 'cem'));
      expect([refused.status, code(refused)]).toEqual([409, 'FOLLOWERS_LIMIT']);
      // Ada comments: she is not added, and her comment is made all the same.
      expect((await world.call('POST', world.comments, ada, { body: 'Yine de' })).status).toBe(201);
      expect((await followersOf(db, world.item.id)).length).toBe(FOLLOWERS_PER_ITEM_MAX);
    });
  });
});

describe('integration: a person who goes', () => {
  test('a member who leaves stops following the workspace’s items, and their comments stay; an erased account the same', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [cem, bob] = [who(world, 'cem'), who(world, 'bob')];
      await world.call('POST', world.comments, cem, { body: 'Ben de buradayım' });
      await world.call('POST', world.comments, bob, { body: 'Ben de' });
      expect(await followersOf(db, world.item.id)).toContain(cem.userId);
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', cem.userId)
        .execute();
      const consume = projectsFactConsumers[CORE_MEMBER_LEFT.type];
      if (consume === undefined) throw new Error('projects consumes core.member-left');
      await consume(
        {
          type: CORE_MEMBER_LEFT.type,
          factId: crypto.randomUUID(),
          workspaceId: world.workspaceId,
          modules: null,
          correlationId: crypto.randomUUID(),
          payload: { userId: cem.userId, reason: 'left' },
          deliveredAt: NOW,
        },
        db,
        {} as ModulePorts,
        {} as WorkspaceSeam,
      );
      expect(await followersOf(db, world.item.id)).not.toContain(cem.userId);
      const authors = await db
        .selectFrom('work_item_comments')
        .select('author_id')
        .where('item_id', '=', world.item.id)
        .orderBy('id')
        .execute();
      expect(authors.map((row) => row.author_id)).toEqual([cem.userId, bob.userId]);
      await projectsModule.userErased(db, bob.userId);
      expect(await followersOf(db, world.item.id)).not.toContain(bob.userId);
      expect(
        await db
          .selectFrom('work_item_comments')
          .select('id')
          .where('author_id', '=', bob.userId)
          .execute(),
      ).toHaveLength(1);
    });
  });
});
