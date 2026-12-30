/**
 * One item asked for under an id the client made (#2850): asked again by the one who made it, it is answered as it stands and
 * nothing is done twice; any other item's id is refused in one way, whatever holds it.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback } from '@purlay/db';
import {
  MESSAGE_ID_SKEW,
  WORK_ITEMS_PER_PROJECT_MAX,
  messageId,
  type WorkItem,
} from '@purlay/types';
import { NOW } from '../../../testing/doubles';
import { aMakeWorld, anId } from '../../../testing/make-world';
import {
  aWorld,
  code,
  deleted,
  person,
  statusId,
  typeId,
  type Answer,
  type World,
} from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const asked = (world: World, id: string, more: object = {}): object => ({
  id,
  title: 'Iğdır şubesi',
  projectId: world.project.id,
  ...more,
});
const ask = async (world: World, body: object, who = 'bob'): Promise<Answer> =>
  await world.call(who, 'POST', '/work-items', body);

/** Everything a make writes, and the project's next number, counted in the workspace. */
const written = async ({ db, workspaceId, project }: World): Promise<unknown> => {
  const { rows } = await sql`
    select (select count(*)::int from work_items where workspace_id = ${workspaceId}) as items,
           (select count(*)::int from inbox_entries where workspace_id = ${workspaceId}) as notices,
           (select count(*)::int from audit_log where workspace_id = ${workspaceId}) as trail,
           (select max(number)::int from work_items where project_id = ${project.id}) as number
  `.execute(db);
  return rows[0];
};

/** A refusal but for its request's own id. */
const words = ({ status, body }: Answer): unknown => {
  const { error } = body as { error: Record<string, unknown> };
  return { status, code: error['code'], message: error['message'], details: error['details'] };
};

describe('integration: an item asked for under an id of the client’s (#2850)', () => {
  test('it is made under that id, and asked again it is answered as it stands with nothing done twice', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const id = anId();
      const request = asked(world, id, { assigneeId: person(world, 'ada').userId });
      const before = (await written(world)) as { readonly notices: number };
      const made = await ask(world, request);
      expect(made.status).toBe(201);
      expect((made.body as WorkItem).id).toBe(id);
      const once = await written(world);
      expect(once).toMatchObject({ notices: before.notices + 1 });

      const again = await ask(world, request);
      expect([again.status, again.body]).toEqual([200, made.body]);
      expect(await written(world)).toEqual(once);
    });
  });

  test('changed, moved or its project archived since, or asked with other words, the answer is the item as it is now', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      await ask(world, asked(world, id));
      await world.call('bob', 'PATCH', `/work-items/${id}`, {
        title: 'Van şubesi',
        status: statusId(world.project, 'done'),
      });
      const changed = await ask(world, asked(world, id, { statusId: anId() }));
      expect(changed.status).toBe(200);
      expect(changed.body).toMatchObject({ id, title: 'Van şubesi', state: 'done' });

      const archived = await world.call('lena', 'PATCH', `/projects/${world.project.id}`, {
        archived: true,
      });
      expect(archived.status).toBe(200);
      const again = await ask(world, asked(world, id));
      expect([again.status, again.body]).toEqual([200, changed.body]);
      expect(code(await ask(world, asked(world, anId())))).toEqual([409, 'PROJECT_ARCHIVED']);
      await world.call('lena', 'PATCH', `/projects/${world.project.id}`, { archived: false });

      await world.call('bob', 'PATCH', `/work-items/${id}`, { projectId: null });
      const moved = await ask(world, asked(world, id));
      expect(moved.status).toBe(200);
      expect(moved.body).toMatchObject({ id, projectId: null });
    });
  });

  test('in a project that is full by now, the one made before is still answered', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      await ask(world, asked(world, id));
      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
        select uuidv7(), ${world.workspaceId}, 'dolgu', ${world.project.id}, ${typeId(world.project, false)},
               ${statusId(world.project, 'open')}, 100 + n, lpad(to_hex(n), 4, '0') || 'V'
        from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - 1}::int) as n`.execute(db);
      expect((await ask(world, asked(world, id))).status).toBe(200);
      expect(code(await ask(world, asked(world, anId())))).toEqual([409, 'PROJECT_ITEMS_LIMIT']);
    });
  }, 60_000);

  test('another person’s, one in the trash and one of another workspace are refused in the same words, and nothing is written', async () => {
    await withRollback(async (db) => {
      const [here, there] = [await aWorld(db), await aWorld(db)];
      const [theirs, trashed, elsewhere] = [anId(), anId(), anId()];
      await ask(here, asked(here, theirs, { title: 'Gizli iş' }), 'ada');
      await ask(here, asked(here, trashed));
      await deleted(here, { id: trashed });
      await ask(there, asked(there, elsewhere, { title: 'Gizli iş' }));
      const before = await written(here);

      const refusals = [
        await ask(here, asked(here, theirs)),
        await ask(here, asked(here, trashed)),
        await ask(here, asked(here, elsewhere)),
      ];
      const [first] = refusals.map(words);
      expect(first).toMatchObject({ status: 409, code: 'WORK_ITEM_ID_REUSED' });
      for (const each of refusals) expect(words(each)).toEqual(first);
      expect(JSON.stringify(refusals)).not.toContain('Gizli');
      expect(await written(here)).toEqual(before);
    });
  });

  test('the maker’s own item of another workspace is no answer here, whether they are still in that one or not', async () => {
    await withRollback(async (db) => {
      const [here, there] = [await aWorld(db), await aWorld(db)];
      const { userId } = person(here, 'bob');
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: there.workspaceId, user_id: userId, role: 'member' })
        .execute();
      const id = anId();
      const theirs = `/api/workspaces/${there.workspaceId}/work-items`;
      const made = await here.call('bob', 'POST', theirs, { id, title: 'Gizli iş' });
      expect(made.status).toBe(201);
      const before = await written(here);

      const inBoth = await ask(here, asked(here, id));
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', there.workspaceId)
        .where('user_id', '=', userId)
        .execute();
      const outOfIt = await ask(here, asked(here, id));
      for (const refused of [inBoth, outOfIt]) {
        expect(code(refused)).toEqual([409, 'WORK_ITEM_ID_REUSED']);
        expect(JSON.stringify(refused.body)).not.toContain('Gizli');
      }
      expect(await written(here)).toEqual(before);
    });
  });

  test('a maker who is a guest by now is refused, and hears nothing of what they made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      await ask(world, asked(world, id));
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: new Date(0),
          guest_expires_at: null,
          guest_modules: ['projects'],
        })
        .where('workspace_id', '=', world.workspaceId)
        .where('user_id', '=', person(world, 'bob').userId)
        .execute();
      const refused = await ask(world, asked(world, id));
      expect(code(refused)).toEqual([403, 'FORBIDDEN']);
      expect(words(refused)).toEqual(words(await ask(world, asked(world, anId()))));
    });
  });

  test('a guest is refused before the id says anything', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      await ask(world, asked(world, id));
      const [known, unknown] = [
        await ask(world, asked(world, id), 'gul'),
        await ask(world, asked(world, anId()), 'gul'),
      ];
      expect(known.status).toBe(403);
      expect(words(known)).toEqual(words(unknown));
    });
  });

  test('an id of a later time is refused, as it would stand first for good; one of long ago is taken', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idAt = (offset: number): string => messageId(new Date(NOW.getTime() + offset));
      const { aheadMs } = MESSAGE_ID_SKEW;
      for (const id of [idAt(aheadMs + 60_000), 'ffffffff-ffff-7fff-bfff-ffffffffffff'])
        expect(words(await ask(world, asked(world, id)))).toMatchObject({
          status: 400,
          code: 'VALIDATION_FAILED',
          details: { fields: { id: expect.any(String) as string } },
        });
      for (const id of [idAt(aheadMs), idAt(-90 * 24 * 60 * 60 * 1000)])
        expect((await ask(world, asked(world, id))).status).toBe(201);
    });
  });

  test('an id that is there already for its maker is answered whatever its time', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = 'ffffffff-ffff-7fff-bfff-ffffffffffff';
      const { userId } = person(world, 'bob');
      await sql`
        insert into work_items (id, workspace_id, title, created_by)
        values (${id}, ${world.workspaceId}, 'Eski iş', ${userId})`.execute(db);
      expect((await ask(world, { id, title: 'Eski iş' })).status).toBe(200);
    });
  });

  test('an id that is no UUIDv7 is refused on the id; without one, two requests make two items', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      for (const id of ['0b0e6a4e-3f0c-4d43-9a43-1c1f2f8f1a11', 'not-an-id', null]) {
        const refused = await ask(world, { ...asked(world, anId()), id });
        expect(words(refused)).toMatchObject({
          status: 400,
          code: 'VALIDATION_FAILED',
          details: { fields: { id: expect.any(String) as string } },
        });
      }
      const plain = { title: 'Süt al' };
      const both = [await ask(world, plain), await ask(world, plain)];
      expect(both.map(({ status }) => status)).toEqual([201, 201]);
      expect(new Set(both.map(({ body }) => (body as WorkItem).id)).size).toBe(2);
    });
  });
});
