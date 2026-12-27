/**
 * Work items and projects as the target of a link (D-291): a module that `uses` `projects.records` asks for an item or a project
 * by id and is told its title or name or
 * that it is not available, the same answer for a provider that is not run, was stopped, is not granted to the workspace, an id
 * of another workspace, an item that was deleted and an id that is no UUID. The module that links is a stand-in with the
 * manifest the real one will have; the composition, the registry and the database are the real ones.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { messageId } from '@purlay/types';
import { compose, type BundledModule } from '../../composition';
import { noSuspension, type Suspension } from '../../platform/suspended-modules';
import type { ModuleRef, ResolvedRef } from '../../platform/ports/record-ref';
import { NOW } from '../../testing/doubles';
import { withinRequest } from '../../platform/logging';
import { aGrant } from '../../testing/facts';
import { aUniqueSlug, aUserRow } from '../../testing/users';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { projectsModule } from './module';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const linking: BundledModule = {
  manifest: {
    id: 'linking',
    requires: [],
    optional: ['projects'],
    degrades: { projects: 'A linked work item is shown as the title saved with it, as text.' },
    provides: [],
    uses: ['projects.records'],
    budget: { none: 'a stand-in for the module that links' },
  },
};

const UNAVAILABLE: ResolvedRef = { status: 'unavailable' };
interface Asker {
  readonly workspaceId: string;
  readonly userId: string;
}

const stopped = (module: string): Suspension => ({
  ...noSuspension,
  current: () => new Set([module]),
});

let tick = 0;
const anItem = async (db: Executor, workspaceId: string, title: string): Promise<ModuleRef> => {
  tick += 1;
  const id = messageId(new Date(NOW.getTime() + tick * 1_000));
  await db
    .insertInto('work_items')
    .values({ id, workspace_id: workspaceId, title, body: '' })
    .execute();
  return { module: 'projects', type: 'work_item', id };
};

const resolved = async (
  db: Executor,
  ref: ModuleRef,
  asker: Asker,
  world: { modules?: readonly BundledModule[]; suspension?: Suspension } = {},
): Promise<ResolvedRef> => {
  const running = world.modules ?? [projectsModule, linking];
  const composition = compose(
    running,
    [projectsModule, linking],
    'open',
    undefined,
    world.suspension,
  );
  const context = await requireWorkspaceMembership(db, asker.userId, asker.workspaceId);
  return await composition.portsFor('linking', db).resolveRef(ref, context);
};

const aProject = async (db: Executor, workspaceId: string, name: string): Promise<ModuleRef> => {
  tick += 1;
  const id = messageId(new Date(NOW.getTime() + tick * 1_000));
  await db
    .insertInto('projects')
    .values({ id, workspace_id: workspaceId, name, key: `K${id.slice(-9).toUpperCase()}` })
    .execute();
  return { module: 'projects', type: 'project', id };
};

/** A workspace and its owner, from the core's tables alone: nothing of chat, so the projects-only cell runs this suite. */
const aWorkspace = async (db: Executor): Promise<Asker> => {
  const alice = await aUserRow(db, 'alice');
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('projects') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: alice.userId, role: 'owner' })
    .execute();
  return { workspaceId: workspace.id, userId: alice.userId };
};

describe('integration: a work item as the target of a link', () => {
  test('is shown by the title it has now, and renaming it changes the answer', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const ref = await anItem(db, world.workspaceId, 'Rotate the key');
      expect(await resolved(db, ref, world)).toEqual({
        status: 'available',
        ref,
        label: 'Rotate the key',
      });
      await db
        .updateTable('work_items')
        .set({ title: 'Rotate the keys' })
        .where('id', '=', ref.id)
        .execute();
      expect(await resolved(db, ref, world)).toMatchObject({ label: 'Rotate the keys' });
    });
  });

  test('is unavailable while it is in the trash, and shown again once it is put back', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const ref = await anItem(db, world.workspaceId, 'Rotate the key');
      const mark = async (deletedAt: Date | null): Promise<void> => {
        await db
          .updateTable('work_items')
          .set({ deleted_at: deletedAt, deletion_id: deletedAt === null ? null : messageId(NOW) })
          .where('id', '=', ref.id)
          .execute();
      };
      await mark(NOW);
      expect(await resolved(db, ref, world)).toEqual(UNAVAILABLE);
      await mark(null);
      expect(await resolved(db, ref, world)).toMatchObject({ label: 'Rotate the key' });
    });
  });

  test('is unavailable where projects is not run', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const ref = await anItem(db, world.workspaceId, 'Rotate the key');
      expect(await resolved(db, ref, world, { modules: [linking] })).toEqual(UNAVAILABLE);
    });
  });

  test('is unavailable once the administrator stopped projects', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const ref = await anItem(db, world.workspaceId, 'Rotate the key');
      expect(await resolved(db, ref, world, { suspension: stopped('projects') })).toEqual(
        UNAVAILABLE,
      );
    });
  });

  test('is unavailable in a workspace that is not granted projects, and available in one that is', async () => {
    await withRollback(async (db) => {
      const withheld = await aWorkspace(db);
      const granted = await aWorkspace(db);
      const forWithheld = await anItem(db, withheld.workspaceId, 'Hidden by the edition');
      const forGranted = await anItem(db, granted.workspaceId, 'Sold');
      await aGrant(db, granted.workspaceId, 'projects', 'on');
      // A server in `managed` mode gives a workspace with no row nothing: the guard reads the grants as a request does.
      const managed = compose([projectsModule, linking], [projectsModule, linking], 'managed');
      const entitlements = { effective: managed.effectiveModules, refused: (): void => undefined };
      const answer = async (ref: ModuleRef, asker: Asker): Promise<ResolvedRef> =>
        await withinRequest({ requestId: 'test', startedAt: 0, entitlements }, async () => {
          const context = await requireWorkspaceMembership(db, asker.userId, asker.workspaceId);
          return await managed.portsFor('linking', db).resolveRef(ref, context);
        });
      expect(await answer(forWithheld, withheld)).toEqual(UNAVAILABLE);
      expect(await answer(forGranted, granted)).toMatchObject({ status: 'available' });
    });
  });

  test('does not tell an item of another workspace from one that is not there', async () => {
    await withRollback(async (db) => {
      const mine = await aWorkspace(db);
      const theirs = await aWorkspace(db);
      const foreign = await anItem(db, theirs.workspaceId, 'Their secret roadmap');
      const missing = { ...foreign, id: messageId(new Date(NOW.getTime() + 999_000)) };
      expect(await resolved(db, foreign, mine)).toEqual(UNAVAILABLE);
      expect(await resolved(db, missing, mine)).toEqual(await resolved(db, foreign, mine));
    });
  });

  test('is unavailable for an item that was deleted, and for ids and kinds projects does not have', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const ref = await anItem(db, world.workspaceId, 'Short lived');
      await db.deleteFrom('work_items').where('id', '=', ref.id).execute();
      expect(await resolved(db, ref, world)).toEqual(UNAVAILABLE);
      const kept = await anItem(db, world.workspaceId, 'Kept');
      expect(await resolved(db, { ...kept, type: 'comment' }, world)).toEqual(UNAVAILABLE);
      expect(await resolved(db, { ...kept, id: "1' or true --" }, world)).toEqual(UNAVAILABLE);
      expect(await resolved(db, { ...kept, id: '' }, world)).toEqual(UNAVAILABLE);
    });
  });
});

describe('integration: a project as the target of a link', () => {
  test('is shown by the name it has now, archived or not', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const ref = await aProject(db, world.workspaceId, 'Mutfak İşleri');
      expect(await resolved(db, ref, world)).toEqual({
        status: 'available',
        ref,
        label: 'Mutfak İşleri',
      });
      await db
        .updateTable('projects')
        .set({ name: 'Mutfak ve banyo', archived_at: NOW })
        .where('id', '=', ref.id)
        .execute();
      expect(await resolved(db, ref, world)).toMatchObject({ label: 'Mutfak ve banyo' });
    });
  });

  test('is unavailable once deleted, and for another workspace’s, the same answer as none', async () => {
    await withRollback(async (db) => {
      const mine = await aWorkspace(db);
      const theirs = await aWorkspace(db);
      const gone = await aProject(db, mine.workspaceId, 'Short lived');
      await db.deleteFrom('projects').where('id', '=', gone.id).execute();
      const foreign = await aProject(db, theirs.workspaceId, 'Their roadmap');
      expect(await resolved(db, gone, mine)).toEqual(UNAVAILABLE);
      expect(await resolved(db, foreign, mine)).toEqual(UNAVAILABLE);
      expect(await resolved(db, { ...foreign, id: "1' or true --" }, mine)).toEqual(UNAVAILABLE);
    });
  });

  test('is not an item, nor an item a project: the kind is part of the reference', async () => {
    await withRollback(async (db) => {
      const world = await aWorkspace(db);
      const project = await aProject(db, world.workspaceId, 'Roadmap');
      const item = await anItem(db, world.workspaceId, 'Draft');
      expect(await resolved(db, { ...project, type: 'work_item' }, world)).toEqual(UNAVAILABLE);
      expect(await resolved(db, { ...item, type: 'project' }, world)).toEqual(UNAVAILABLE);
    });
  });
});
