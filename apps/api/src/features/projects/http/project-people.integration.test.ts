/**
 * Who a project's answer names (`ProjectDetail.people`, `formerPeople`): its current members the project names, a person field's
 * among them, and apart from them those a person field still names who have left; and how many fields it has (`fieldCount`).
 * Every request is the real application's, on a database of its own.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { cloneIntegrationDatabase, closeIntegrationDatabase, type Executor } from '@purlay/db';
import { erasedPerson, messageId, type ProjectDetail } from '@purlay/types';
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
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

interface Answer {
  readonly status: number;
  /** The answer read as JSON; its shape is the route's, asserted by what reads it. */
  readonly body: unknown;
  readonly text: string;
}

interface World {
  readonly db: Executor;
  readonly call: (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
  ) => Promise<Answer>;
  readonly oz: SignedInUser;
  readonly mel: SignedInUser;
  /** A guest let into projects. */
  readonly gul: SignedInUser;
  /** Somebody of another workspace. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  /** The project's own path. */
  readonly project: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call: World['call'] = async (method, path, who, body) => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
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
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      text,
    };
  };
  const [oz, mel, gul, stranger] = [
    await aSignedInUser(db, nextClock(), 'oz'),
    await aSignedInUser(db, nextClock(), 'mel'),
    await aSignedInUser(db, nextClock(), 'gul'),
    await aSignedInUser(db, nextClock(), 'stranger'),
  ];
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Alan', slug: aUniqueSlug('pp') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const made = await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
    templateId: 'simple-list',
    name: 'İzmir',
    leadId: oz.userId,
  });
  return {
    db,
    call,
    oz,
    mel,
    gul,
    stranger,
    workspace,
    project: `/api/workspaces/${workspace}/projects/${(made.body as ProjectDetail).id}`,
  };
};

const inWorld = async (run: (world: World) => Promise<void>): Promise<void> => {
  const cloned = await cloneIntegrationDatabase();
  try {
    await run(await aWorld(cloned.db));
  } finally {
    await cloned.drop();
  }
};

/** A person field of the project and one item whose value in it is `holder`. */
const anItemNaming = async (world: World, holder: SignedInUser): Promise<string> => {
  const fieldId = anId();
  await world.call('POST', `${world.project}/fields`, world.oz, {
    id: fieldId,
    name: 'İsteyen',
    kind: 'person',
  });
  const projectId = world.project.split('/').at(-1);
  const made = await world.call('POST', `/api/workspaces/${world.workspace}/work-items`, world.oz, {
    projectId,
    title: 'Raf montajı',
  });
  expect(made.status).toBe(201);
  const set = await world.call(
    'PATCH',
    `/api/workspaces/${world.workspace}/work-items/${(made.body as { id: string }).id}`,
    world.oz,
    { fieldValues: { [fieldId]: holder.userId } },
  );
  expect(set.status).toBe(200);
  return (made.body as { id: string }).id;
};

const leave = async (world: World, who: SignedInUser): Promise<void> => {
  await world.db
    .deleteFrom('workspace_members')
    .where('workspace_id', '=', world.workspace)
    .where('user_id', '=', who.userId)
    .execute();
};

const read = async (world: World, who: SignedInUser): Promise<ProjectDetail> =>
  (await world.call('GET', world.project, who)).body as ProjectDetail;

const ids = (people: ProjectDetail['people']): readonly string[] =>
  (people ?? []).map((person) => person.id);

describe('integration: who a project’s answer names (#2179)', () => {
  test('a person a field names is told to whoever sees the project, a guest too, while a member', async () => {
    await inWorld(async (world) => {
      await anItemNaming(world, world.mel);
      for (const who of [world.oz, world.gul]) {
        const detail = await read(world, who);
        expect(ids(detail.people)).toContain(world.mel.userId);
        expect(detail.formerPeople).toEqual([]);
      }
    });
  });

  test('once they leave they are a former person, by their public projection alone; back again, a current one', async () => {
    await inWorld(async (world) => {
      await anItemNaming(world, world.mel);
      await leave(world, world.mel);
      const gone = await read(world, world.oz);
      expect(ids(gone.people)).not.toContain(world.mel.userId);
      const [named, ...others] = gone.formerPeople ?? [];
      expect(others).toEqual([]);
      expect(Object.keys(named ?? {}).toSorted()).toEqual([
        'avatarUrl',
        'displayName',
        'id',
        'username',
      ]);
      expect([named?.id, named?.displayName]).toEqual([world.mel.userId, 'mel']);
      await world.db
        .insertInto('workspace_members')
        .values({ workspace_id: world.workspace, user_id: world.mel.userId, role: 'member' })
        .execute();
      const back = await read(world, world.oz);
      expect(back.formerPeople).toEqual([]);
      expect(ids(back.people)).toContain(world.mel.userId);
    });
  });

  // Erasure keeps the membership as an anonymised one; a provisioned one may be taken off besides.
  test.each(['keeps', 'has lost'])(
    'an erased account that %s its membership is the deleted user, never the old name',
    async (membership) => {
      await inWorld(async (world) => {
        await anItemNaming(world, world.mel);
        if (membership === 'has lost') await leave(world, world.mel);
        await world.db
          .updateTable('users')
          .set({ deleted_at: NOW })
          .where('id', '=', world.mel.userId)
          .execute();
        const detail = await read(world, world.oz);
        expect(detail.formerPeople).toEqual([erasedPerson(world.mel.userId)]);
        expect(ids(detail.people)).not.toContain(world.mel.userId);
        expect(JSON.stringify(detail)).not.toContain('"mel"');
      });
    },
  );

  test('one who cannot see the project is told no name', async () => {
    await inWorld(async (world) => {
      await anItemNaming(world, world.mel);
      await leave(world, world.mel);
      for (const who of [world.stranger, world.mel]) {
        const answer = await world.call('GET', world.project, who);
        expect(answer.status).toBe(404);
        expect(answer.text).not.toContain(world.mel.userId);
      }
    });
  });

  test('a person named only by the field of an item in the trash is named nowhere', async () => {
    await inWorld(async (world) => {
      const item = await anItemNaming(world, world.mel);
      const deleted = await world.call(
        'DELETE',
        `/api/workspaces/${world.workspace}/work-items/${item}`,
        world.oz,
      );
      expect(deleted.status).toBe(200);
      expect(ids((await read(world, world.oz)).people)).not.toContain(world.mel.userId);
      await leave(world, world.mel);
      expect((await read(world, world.oz)).formerPeople).toEqual([]);
    });
  });

  test('a lead who left, named by no field, is not among the former', async () => {
    await inWorld(async (world) => {
      await world.call('PATCH', world.project, world.oz, { leadId: world.mel.userId });
      await leave(world, world.mel);
      expect((await read(world, world.oz)).formerPeople).toEqual([]);
    });
  });

  test('the answer says how many fields the project has, after a change of it too', async () => {
    await inWorld(async (world) => {
      expect((await read(world, world.oz)).fieldCount).toBe(0);
      await anItemNaming(world, world.mel);
      expect((await read(world, world.gul)).fieldCount).toBe(1);
      const renamed = await world.call('PATCH', world.project, world.oz, { name: 'Ankara' });
      expect((renamed.body as ProjectDetail).fieldCount).toBe(1);
    });
  });
});
