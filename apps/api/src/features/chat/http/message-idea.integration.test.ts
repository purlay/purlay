/**
 * "Fikre dönüştür" through HTTP (D-460): chat's `POST /api/messages/:messageId/idea` checks the message for the caller and asks
 * projects' door to keep the idea. Who may (a full member who can read the message), who is refused and how (a message the caller
 * cannot read is the one `404`, never a `403`; a guest is refused whatever they can read), one message is one idea whoever asks
 * under an id of their own, the body is read only after the caller is settled, and a server without projects, or a workspace
 * not granted it, has no such door. Every
 * request is the real application's, on the harness's rolled-back transaction; the race of two at once is in
 * `projects/http/ideas.concurrency.integration.test.ts`.
 *
 * @needs-modules chat, projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  withRollback,
  type Executor,
} from '@purlay/db';
import { IDEA_TITLE_MAX, Idea, IdeaPage, messageId } from '@purlay/types';
import { compose, composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { SESSION_COOKIE } from '../../../platform/cookies';
import { noPorts } from '../../../platform/ports/module-ports';
import { holdWorkspacesAlone } from '../../../modules/auth/person-locks';
import { somebodyWaits } from '../../../testing/at-work';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aRoom, type Room } from '../../../testing/rooms';
import { aSession } from '../../../testing/signed-in';
import { sendMessage } from '../messages/messages';
import { chatModule } from '../module';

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
  (db: Executor, modules = composition) =>
  async (method: string, path: string, cookie: string, body?: unknown): Promise<Answer> => {
    const app = createApp(
      testDependencies({ database: db, clock: nextClock(), composition: modules }),
    );
    const headers: Record<string, string> = { cookie };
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

const cookieOf = async (db: Executor, userId: string): Promise<string> =>
  `${SESSION_COOKIE}=${(await aSession(db, nextClock(), userId)).token}`;

const memberOf = (room: Room, name: string): Room['members'][string] => {
  const member = room.members[name];
  if (member === undefined) throw new Error(`no ${name} in the room`);
  return member;
};

/** A message `name` sends in the room: its id. */
const aMessage = async (
  db: Executor,
  room: Room,
  name: string,
  content: string,
): Promise<string> => {
  const id = anId();
  await sendMessage(
    db,
    nextClock(),
    memberOf(room, name).context,
    { id, content },
    undefined,
    undefined,
    noPorts,
  );
  return id;
};

const ideaPath = (message: string): string => `/api/messages/${message}/idea`;

/** The ideas a message became in a workspace, from the table: what every answer is checked against. */
const rowsOf = async (
  db: Executor,
  message: string,
): Promise<readonly { id: string; workspace_id: string; source: string; title: string }[]> =>
  await db
    .selectFrom('ideas')
    .select(['id', 'workspace_id', 'source', 'title'])
    .where('source_message_id', '=', message)
    .execute();

const asGuest = async (
  db: Executor,
  room: Room,
  name: string,
  modules: readonly string[],
): Promise<void> => {
  await db
    .updateTable('workspace_members')
    .set({
      access_kind: 'guest',
      guest_since: new Date(0),
      guest_expires_at: null,
      guest_modules: [...modules],
    })
    .where('workspace_id', '=', room.workspaceId)
    .where('user_id', '=', memberOf(room, name).userId)
    .execute();
};

describe('integration: a chat message becomes an idea', () => {
  test('a member who reads the message makes it an idea: new, from chat, named by the message, and found by it', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada', 'bob']);
      const message = await aMessage(db, room, 'ada', 'Gece modu lazım. Gözler yoruluyor.');
      const bob = await cookieOf(db, memberOf(room, 'bob').userId);
      const id = anId();
      const made = await call('POST', ideaPath(message), bob, {
        id,
        title: '  Gece modu lazım. ',
      });
      expect(made.status).toBe(201);
      expect(Value.Check(Idea, made.body)).toBe(true);
      expect(made.body).toMatchObject({
        id,
        number: 1,
        title: 'Gece modu lazım.',
        origin: { source: 'chat', messageId: message },
        state: { status: 'new' },
        authorId: memberOf(room, 'bob').userId,
        following: true,
      });
      expect(await rowsOf(db, message)).toEqual([
        { id, workspace_id: room.workspaceId, source: 'chat', title: 'Gece modu lazım.' },
      ]);
      // What the message's menu asks when it opens: the same idea.
      const found = await call(
        'GET',
        `/api/workspaces/${room.workspaceId}/ideas?messageId=${message}`,
        bob,
      );
      expect(found.status).toBe(200);
      expect(Value.Check(IdeaPage, found.body)).toBe(true);
      expect((found.body as IdeaPage).data.map((idea) => idea.id)).toEqual([id]);
    });
  });

  test('one message is one idea: the same request again, and another member under another id, are answered with it', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada', 'bob']);
      const message = await aMessage(db, room, 'ada', 'Dışa aktarma CSV olsun');
      const ada = await cookieOf(db, memberOf(room, 'ada').userId);
      const bob = await cookieOf(db, memberOf(room, 'bob').userId);
      const first = { id: anId(), title: 'Dışa aktarma CSV olsun' };
      expect((await call('POST', ideaPath(message), ada, first)).status).toBe(201);
      const again = await call('POST', ideaPath(message), ada, first);
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ id: first.id, number: 1 });
      const other = await call('POST', ideaPath(message), bob, { id: anId(), title: 'Başka ad' });
      expect(other.status).toBe(200);
      expect(other.body).toMatchObject({
        id: first.id,
        number: 1,
        title: 'Dışa aktarma CSV olsun',
      });
      expect((await rowsOf(db, message)).length).toBe(1);
      // No number spent: the next capture of the workspace is F-2.
      const next = await aMessage(db, room, 'ada', 'Sonraki');
      expect(
        await call('POST', ideaPath(next), bob, { id: anId(), title: 'Sonraki' }),
      ).toMatchObject({
        status: 201,
        body: { number: 2 },
      });
    });
  });

  test('an id already used, for another message or other words, is 409 IDEA_ID_REUSED and writes nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada']);
      const one = await aMessage(db, room, 'ada', 'Bir');
      const two = await aMessage(db, room, 'ada', 'İki');
      const ada = await cookieOf(db, memberOf(room, 'ada').userId);
      const id = anId();
      expect((await call('POST', ideaPath(one), ada, { id, title: 'Bir' })).status).toBe(201);
      expect(outcome(await call('POST', ideaPath(two), ada, { id, title: 'Bir' }))).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      expect(outcome(await call('POST', ideaPath(one), ada, { id, title: 'Başka' }))).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      expect(await rowsOf(db, two)).toEqual([]);
    });
  });

  test('a message the caller cannot read is the one 404, whatever the reason, before the body is read', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const secret = await aRoom(db, ['ada'], { type: 'private', outsiders: ['oli'] });
      const hidden = await aMessage(db, secret, 'ada', 'Gizli kanal');
      const oli = secret.outsiders['oli'];
      if (oli === undefined) throw new Error('no oli');
      const elsewhere = await aRoom(db, ['zed']);
      const zed = await cookieOf(db, memberOf(elsewhere, 'zed').userId);
      const deleted = await aMessage(db, secret, 'ada', 'Silinecek');
      await db.updateTable('messages').set({ deleted_at: NOW }).where('id', '=', deleted).execute();
      const ada = await cookieOf(db, memberOf(secret, 'ada').userId);
      const notFound = { status: 404, code: 'MESSAGE_NOT_FOUND' };
      // Valid and invalid bodies alike: who asks is settled first, so a refusal says nothing of what was sent.
      for (const body of [
        { id: anId(), title: 'Fikir' },
        { id: 'x', title: '' },
      ]) {
        // In the workspace, not in the private channel.
        expect(
          outcome(await call('POST', ideaPath(hidden), await cookieOf(db, oli.userId), body)),
        ).toEqual(notFound);
        // Another workspace's message.
        expect(outcome(await call('POST', ideaPath(hidden), zed, body))).toEqual(notFound);
        // Deleted, never there, not an id.
        expect(outcome(await call('POST', ideaPath(deleted), ada, body))).toEqual(notFound);
        expect(outcome(await call('POST', ideaPath(anId()), ada, body))).toEqual(notFound);
        expect(outcome(await call('POST', ideaPath('not-a-uuid'), ada, body))).toEqual(notFound);
      }
      expect(await rowsOf(db, hidden)).toEqual([]);
      expect(await rowsOf(db, deleted)).toEqual([]);
    });
  });

  test('a person in two workspaces makes the idea in the message’s own workspace', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const here = await aRoom(db, ['ada']);
      const there = await aRoom(db, ['bob']);
      const ada = memberOf(here, 'ada');
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: there.workspaceId, user_id: ada.userId, role: 'member' })
        .execute();
      const message = await aMessage(db, there, 'bob', 'Oradaki mesaj');
      const made = await call('POST', ideaPath(message), await cookieOf(db, ada.userId), {
        id: anId(),
        title: 'Oradaki mesaj',
      });
      expect(made.status).toBe(201);
      expect((await rowsOf(db, message)).map((row) => row.workspace_id)).toEqual([
        there.workspaceId,
      ]);
      const inHere = await db
        .selectFrom('ideas')
        .select('id')
        .where('workspace_id', '=', here.workspaceId)
        .execute();
      expect(inHere).toEqual([]);
    });
  });

  test('a guest is refused, whatever they can read: 403 where projects is theirs, no door where it is not', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada', 'gul', 'gus']);
      const message = await aMessage(db, room, 'ada', 'Misafir görür');
      await asGuest(db, room, 'gul', ['chat', 'projects']);
      await asGuest(db, room, 'gus', ['chat']);
      const gul = await cookieOf(db, memberOf(room, 'gul').userId);
      const gus = await cookieOf(db, memberOf(room, 'gus').userId);
      // A body the contract refuses as well: the guest is refused before it is read.
      for (const body of [{ id: anId(), title: 'Misafir fikri' }, { title: '' }]) {
        expect(outcome(await call('POST', ideaPath(message), gul, body))).toEqual({
          status: 403,
          code: 'FORBIDDEN',
        });
        expect(outcome(await call('POST', ideaPath(message), gus, body))).toEqual({
          status: 404,
          code: 'ROUTE_NOT_FOUND',
        });
      }
      expect(await rowsOf(db, message)).toEqual([]);
    });
  });

  test('a private channel’s or a direct message’s message stays there: 403 IDEA_SOURCE_NOT_PUBLIC to its reader, before the body is read, and nothing to find', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const quiet = await aRoom(db, ['ada', 'bob'], { type: 'private', outsiders: ['oli'] });
      const inQuiet = await aMessage(db, quiet, 'ada', 'Özel kanalda söylendi');
      const direct = await aRoom(db, ['cem', 'dua'], { type: 'direct_message' });
      const inDirect = await aMessage(db, direct, 'cem', 'İkimiz arasında');
      const refused = { status: 403, code: 'IDEA_SOURCE_NOT_PUBLIC' };
      const bob = await cookieOf(db, memberOf(quiet, 'bob').userId);
      const dua = await cookieOf(db, memberOf(direct, 'dua').userId);
      for (const body of [{ id: anId(), title: 'Fikir' }, { title: '' }]) {
        // A member of the private channel, and the author too.
        expect(outcome(await call('POST', ideaPath(inQuiet), bob, body))).toEqual(refused);
        expect(
          outcome(
            await call(
              'POST',
              ideaPath(inQuiet),
              await cookieOf(db, memberOf(quiet, 'ada').userId),
              body,
            ),
          ),
        ).toEqual(refused);
        // Either side of the direct message.
        expect(outcome(await call('POST', ideaPath(inDirect), dua, body))).toEqual(refused);
        // Who cannot read it is told nothing new: the one 404 of a message.
        const oli = quiet.outsiders['oli'];
        if (oli === undefined) throw new Error('no oli');
        expect(
          outcome(await call('POST', ideaPath(inQuiet), await cookieOf(db, oli.userId), body)),
        ).toEqual({ status: 404, code: 'MESSAGE_NOT_FOUND' });
      }
      expect(await rowsOf(db, inQuiet)).toEqual([]);
      expect(await rowsOf(db, inDirect)).toEqual([]);
      // The menu's question has the one answer for them: no idea.
      for (const [room, message, cookie] of [
        [quiet, inQuiet, bob],
        [direct, inDirect, dua],
      ] as const) {
        const found = await call(
          'GET',
          `/api/workspaces/${room.workspaceId}/ideas?messageId=${message}`,
          cookie,
        );
        expect(found.status).toBe(200);
        expect((found.body as IdeaPage).data).toEqual([]);
      }
      // A public channel's message still becomes one.
      const open = await aRoom(db, ['ada']);
      const said = await aMessage(db, open, 'ada', 'Herkese açık');
      expect(
        (
          await call('POST', ideaPath(said), await cookieOf(db, memberOf(open, 'ada').userId), {
            id: anId(),
            title: 'Herkese açık',
          })
        ).status,
      ).toBe(201);
    });
  });

  test('the body is held to its contract: a title of one line, 1 to 200 characters; Unicode is kept as sent', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada']);
      const message = await aMessage(db, room, 'ada', 'İçerik');
      const ada = await cookieOf(db, memberOf(room, 'ada').userId);
      for (const body of [
        { id: anId(), title: '' },
        { id: anId(), title: 'x'.repeat(IDEA_TITLE_MAX + 1) },
        { id: anId(), title: 'iki\nsatır' },
        { id: 'not-a-uuid', title: 'Fikir' },
        { title: 'Fikir' },
        { id: anId(), title: 'Fikir', source: 'web' },
      ])
        expect(outcome(await call('POST', ideaPath(message), ada, body))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      const title = 'İyi ışık 🌙 ǅ';
      const made = await call('POST', ideaPath(message), ada, { id: anId(), title });
      expect(made).toMatchObject({ status: 201, body: { title } });
    });
  });

  test('the ideas route still refuses a client’s chat capture, so an unchecked message is never stored', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada']);
      const message = await aMessage(db, room, 'ada', 'Doğrudan');
      const answer = await call(
        'POST',
        `/api/workspaces/${room.workspaceId}/ideas`,
        await cookieOf(db, memberOf(room, 'ada').userId),
        {
          id: anId(),
          title: 'Doğrudan',
          detail: { kind: 'idea' },
          source: 'chat',
          messageId: message,
        },
      );
      expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(await rowsOf(db, message)).toEqual([]);
    });
  });

  test('a server without projects has no such door, and a message the caller cannot read is still the 404 of a message', async () => {
    await withRollback(async (db) => {
      const call = caller(db, compose([chatModule]));
      const room = await aRoom(db, ['ada'], { type: 'private', outsiders: ['oli'] });
      const message = await aMessage(db, room, 'ada', 'Projesiz');
      const oli = room.outsiders['oli'];
      if (oli === undefined) throw new Error('no oli');
      const body = { id: anId(), title: 'Projesiz' };
      expect(
        outcome(
          await call(
            'POST',
            ideaPath(message),
            await cookieOf(db, memberOf(room, 'ada').userId),
            body,
          ),
        ),
      ).toEqual({ status: 404, code: 'ROUTE_NOT_FOUND' });
      // The message is checked first: whether projects runs here is not told to someone who cannot read it.
      expect(
        outcome(await call('POST', ideaPath(message), await cookieOf(db, oli.userId), body)),
      ).toEqual({ status: 404, code: 'MESSAGE_NOT_FOUND' });
      expect(await rowsOf(db, message)).toEqual([]);
    });
  });

  test('a workspace the operator has not granted projects has no such door either', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const room = await aRoom(db, ['ada']);
      const message = await aMessage(db, room, 'ada', 'İzinsiz');
      await db
        .insertInto('workspace_modules')
        .values({
          workspace_id: room.workspaceId,
          module: 'projects',
          state: 'off',
          valid_until: null,
          source: 'operator',
          changed_at: NOW,
        })
        .execute();
      const answer = await call(
        'POST',
        ideaPath(message),
        await cookieOf(db, memberOf(room, 'ada').userId),
        { id: anId(), title: 'İzinsiz' },
      );
      expect(outcome(answer)).toEqual({ status: 404, code: 'ROUTE_NOT_FOUND' });
      expect(await rowsOf(db, message)).toEqual([]);
    });
  });

  test('somebody removed from the workspace while it waited at the gate is refused as nobody there, and nothing is written', async () => {
    const cloned = await cloneIntegrationDatabase();
    try {
      const { db } = cloned;
      const room = await aRoom(db, ['ada', 'bob']);
      const message = await aMessage(db, room, 'ada', 'Sırada bekleyen');
      const { userId } = memberOf(room, 'bob');
      const bob = await cookieOf(db, userId);
      let asked: Promise<Answer> | undefined;
      await db.transaction().execute(async (ending) => {
        await holdWorkspacesAlone(ending, [room.workspaceId]);
        asked = caller(db)('POST', ideaPath(message), bob, { id: anId(), title: 'Bekleyen' });
        await somebodyWaits(db);
        await ending
          .deleteFrom('workspace_members')
          .where('workspace_id', '=', room.workspaceId)
          .where('user_id', '=', userId)
          .execute();
      });
      expect(asked === undefined ? undefined : outcome(await asked)).toEqual({
        status: 404,
        code: 'MESSAGE_NOT_FOUND',
      });
      expect(await rowsOf(db, message)).toEqual([]);
    } finally {
      await cloned.drop();
    }
  });
});
