/**
 * A project asked for under an id the client made (#2830): asked again by the one who made it, it is answered as it stands and
 * nothing is done twice; any other project's id is refused in one way, whatever holds it.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { PROJECTS_PER_WORKSPACE_MAX, messageId, type ProjectDetail } from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));
const anId = (): string => messageId(nextClock().now());
const FROM_THE_FUTURE = 'ffffffff-ffff-7fff-bfff-ffffffffffff';

interface Answer {
  readonly status: number;
  readonly body: unknown;
}
type Call = (method: string, path: string, who: SignedInUser, body?: unknown) => Promise<Answer>;

const caller =
  (db: Executor): Call =>
  async (method, path, who, body) => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const response = await app.handle(
      new Request(`https://purlay.test${path}`, {
        method,
        headers: { cookie: who.cookie, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };

const aWorkspace = async (db: Executor, ...members: readonly SignedInUser[]): Promise<string> => {
  const { id } = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('once') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values(
      members.map((member) => ({
        workspace_id: id,
        user_id: member.userId,
        role: 'member' as const,
      })),
    )
    .execute();
  return id;
};

const at = (workspaceId: string): string => `/api/workspaces/${workspaceId}/projects`;
const asked = (id: string, more: object = {}): object => ({
  id,
  templateId: 'staged-delivery',
  name: 'Iğdır şubesi',
  startsOn: '2026-12-01',
  ...more,
});

/** A refusal's code, and the fields it names. */
const refusedOn = (answer: Answer | undefined): readonly string[] => {
  const { error } = answer?.body as {
    error: { code: string; details: { fields: Record<string, string> } };
  };
  return [error.code, ...Object.keys(error.details.fields)];
};

/** Everything a make writes, counted in the workspace. */
const written = async (db: Executor, workspaceId: string): Promise<unknown> => {
  const { rows } = await sql`
    select (select count(*)::int from projects where workspace_id = ${workspaceId}) as projects,
           (select count(*)::int from project_types where workspace_id = ${workspaceId}) as types,
           (select count(*)::int from project_statuses where workspace_id = ${workspaceId}) as statuses,
           (select count(*)::int from work_items where workspace_id = ${workspaceId}) as items,
           (select count(*)::int from work_item_links where workspace_id = ${workspaceId}) as links,
           (select count(*)::int from notifications where workspace_id = ${workspaceId}) as notices,
           (select count(*)::int from audit_log where workspace_id = ${workspaceId}) as trail
  `.execute(db);
  return rows[0];
};

describe('integration: a project asked for under an id of the client’s (#2830)', () => {
  test('it is made under that id, and asked again it is answered as it stands with nothing done twice', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const workspace = await aWorkspace(db, maker);
      const id = anId();
      const made = await call('POST', at(workspace), maker, asked(id));
      expect(made.status).toBe(201);
      expect((made.body as ProjectDetail).id).toBe(id);
      const once = await written(db, workspace);
      expect(once).toMatchObject({ projects: 1, items: 5, links: 4 });

      const again = await call('POST', at(workspace), maker, asked(id));
      expect(again).toEqual({ status: 200, body: made.body });
      expect(await written(db, workspace)).toEqual(once);
    });
  });

  test('changed and archived since, or asked with other words, the answer is the project as it is now', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const workspace = await aWorkspace(db, maker);
      const id = anId();
      await call('POST', at(workspace), maker, asked(id, { key: 'IGD' }));
      await call('PATCH', `${at(workspace)}/${id}`, maker, { name: 'Van şubesi', archived: true });
      const now = await call('GET', `${at(workspace)}/${id}`, maker);
      // Its own key is not in its way, nor a template that is gone since.
      const again = await call(
        'POST',
        at(workspace),
        maker,
        asked(id, { key: 'IGD', templateId: 'gone' }),
      );
      expect(again).toEqual({ status: 200, body: now.body });
      expect(again.body).toMatchObject({ name: 'Van şubesi', key: 'IGD' });
    });
  });

  test('in a workspace that is full by now, the one made before is still answered', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const workspace = await aWorkspace(db, maker);
      const id = anId();
      await call('POST', at(workspace), maker, asked(id));
      await sql`
        insert into projects (id, workspace_id, name, key, created_by)
        select uuidv7(), ${workspace}, 'Proje ' || n, 'P' || n, ${maker.userId}
        from generate_series(1, ${PROJECTS_PER_WORKSPACE_MAX - 1}) as n`.execute(db);
      expect((await call('POST', at(workspace), maker, asked(id))).status).toBe(200);
      expect((await call('POST', at(workspace), maker, asked(anId()))).status).toBe(409);
    });
  });

  test('another member’s id and one of another workspace, the maker’s own too, are refused in the same words', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const other = await aSignedInUser(db, nextClock(), 'other');
      const here = await aWorkspace(db, maker, other);
      const there = await aWorkspace(db, maker);
      const [mine, elsewhere] = [anId(), anId()];
      const held = [
        await call('POST', at(here), maker, asked(mine)),
        await call('POST', at(there), maker, asked(elsewhere, { name: 'Gizli proje' })),
      ];
      expect(held.map(({ status }) => status)).toEqual([201, 201]);
      const before = await written(db, here);

      const refusals = [
        await call('POST', at(here), other, asked(mine)),
        await call('POST', at(here), other, asked(elsewhere)),
        await call('POST', at(here), maker, asked(elsewhere)),
      ];
      const [first] = refusals;
      expect(first?.status).toBe(400);
      expect(refusedOn(first)).toEqual(['VALIDATION_FAILED', 'id']);
      const words = refusals.map(({ body }) => {
        const { error } = body as { error: { code: string; message: string; details: unknown } };
        return { code: error.code, message: error.message, details: error.details };
      });
      expect(words[1]).toEqual(words[0]);
      expect(words[2]).toEqual(words[0]);
      expect(JSON.stringify(refusals)).not.toContain('Gizli');
      expect(JSON.stringify(refusals)).not.toContain(there);
      expect(await written(db, here)).toEqual(before);
    });
  });

  test('deleted meanwhile, its id is free: asked again it is made anew', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const workspace = await aWorkspace(db, maker);
      const id = anId();
      await call('POST', at(workspace), maker, asked(id));
      expect((await call('DELETE', `${at(workspace)}/${id}`, maker)).status).toBe(204);
      const again = await call('POST', at(workspace), maker, asked(id, { name: 'Yeniden' }));
      expect(again.status).toBe(201);
      expect(again.body).toMatchObject({ id, name: 'Yeniden' });
      expect(await written(db, workspace)).toMatchObject({ projects: 1, items: 5 });
    });
  });

  test('an id of a later time is refused, as it would stand first for good; one of long ago is taken', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const workspace = await aWorkspace(db, maker);
      const refused = await call('POST', at(workspace), maker, asked(FROM_THE_FUTURE));
      expect(refused.status).toBe(400);
      expect(refusedOn(refused)).toEqual(['VALIDATION_FAILED', 'id']);
      const old = messageId(new Date(NOW.getTime() - 90 * 24 * 60 * 60 * 1000));
      expect((await call('POST', at(workspace), maker, asked(old))).status).toBe(201);
    });
  });

  test('an id that is no UUIDv7 is refused on the id; without one, two requests make two projects', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const maker = await aSignedInUser(db, nextClock(), 'maker');
      const workspace = await aWorkspace(db, maker);
      for (const id of ['0b0e6a4e-3f0c-4d43-9a43-1c1f2f8f1a11', 'not-an-id', null]) {
        const refused = await call('POST', at(workspace), maker, { ...asked(anId()), id });
        expect(refused.status).toBe(400);
        expect(refusedOn(refused)).toEqual(['VALIDATION_FAILED', 'id']);
      }
      const plain = { templateId: 'simple-list', name: 'Launch' };
      expect((await call('POST', at(workspace), maker, plain)).status).toBe(201);
      expect((await call('POST', at(workspace), maker, plain)).status).toBe(201);
      expect(await written(db, workspace)).toMatchObject({ projects: 2 });
    });
  });
});
