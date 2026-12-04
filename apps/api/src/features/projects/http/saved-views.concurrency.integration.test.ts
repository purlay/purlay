/**
 * Saved views written at the same moment (D-377): every write holds the project's row, so two makes at a limit, two makes of
 * one name, and two saves against one reading take turns, and the second finds what the first committed. On a cloned database,
 * because commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { PERSONAL_VIEWS_PER_PERSON_MAX, messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createSavedView, updateSavedView } from '../saved-views';
import type { ProjectsTx } from '../schema';
import { deleteProject } from '../projects';

/** The maker changes their own views, and the owner deletes the project they made: no permission is asked of either. */
const noPermissions = permissionTable([]);

let cloned: ClonedDatabase;
let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Place {
  readonly userId: string;
  readonly workspaceId: string;
  readonly projectId: string;
}

const aPlace = async (name: string): Promise<Place> => {
  const user = await aUserRow(cloned.db, name);
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
    .execute();
  const project = await cloned.db
    .insertInto('projects')
    .values({
      id: anId(),
      workspace_id: workspace.id,
      name: 'Eşzamanlı',
      key: 'ESZ',
      created_by: user.userId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { userId: user.userId, workspaceId: workspace.id, projectId: project.id };
};

/** A write in a transaction of its own, held a moment before it commits so the other has asked meanwhile. */
const together = async (
  place: Place,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<unknown>,
  done: string,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, place.userId, place.workspaceId);
    await write(transaction, context);
    await new Promise((resolve) => setTimeout(resolve, 150));
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const make =
  (place: Place, name: string, visibility: 'personal' | 'shared' = 'personal') =>
  async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
    await createSavedView(transaction, fixedClock(NOW), context, place.projectId, {
      id: anId(),
      name,
      kind: 'list',
      visibility,
      definition: { v: 1 },
    });

const viewsOf = async (place: Place): Promise<readonly { name: string }[]> =>
  await cloned.db
    .selectFrom('project_saved_views')
    .select('name')
    .where('project_id', '=', place.projectId)
    .execute();

describe('integration: saved views written together (D-377)', () => {
  test('one of two makes at one below the limit is the last, and the other is refused SAVED_VIEWS_LIMIT', async () => {
    const place = await aPlace('svcap');
    await cloned.db
      .insertInto('project_saved_views')
      .values(
        Array.from({ length: PERSONAL_VIEWS_PER_PERSON_MAX - 1 }, (_, at) => ({
          id: anId(),
          workspace_id: place.workspaceId,
          project_id: place.projectId,
          visibility: 'personal',
          owner_id: place.userId,
          created_by: place.userId,
          name: `v${String(at)}`,
          name_key: `v${String(at)}`,
          kind: 'list',
          definition: JSON.stringify({ v: 1 }),
          position: at,
        })),
      )
      .execute();
    const outcomes = await Promise.all([
      together(place, make(place, 'birinci'), 'made'),
      together(place, make(place, 'ikinci'), 'made'),
    ]);
    expect(outcomes.sort()).toEqual(['SAVED_VIEWS_LIMIT', 'made']);
    expect(await viewsOf(place)).toHaveLength(PERSONAL_VIEWS_PER_PERSON_MAX);
  }, 60_000);

  test('one of two shared makes of one name is made, the other refused SAVED_VIEW_NAME_TAKEN, never a 500', async () => {
    const place = await aPlace('svname');
    const outcomes = await Promise.all([
      together(place, make(place, 'İstanbul', 'shared'), 'made'),
      together(place, make(place, 'istanbul', 'shared'), 'made'),
    ]);
    expect(outcomes.sort()).toEqual(['SAVED_VIEW_NAME_TAKEN', 'made']);
    expect(await viewsOf(place)).toHaveLength(1);
  }, 60_000);

  test('two saves against one reading: the first is saved, the second refused SAVED_VIEW_CHANGED', async () => {
    const place = await aPlace('svsave');
    const view = await atomicallyOn(cloned.db)(async (transaction) => {
      const context = await requireWorkspaceMembership(
        transaction,
        place.userId,
        place.workspaceId,
      );
      return (
        await createSavedView(transaction, fixedClock(NOW), context, place.projectId, {
          id: anId(),
          name: 'Taslak',
          kind: 'list',
          visibility: 'personal',
          definition: { v: 1 },
        })
      ).view;
    });
    const save =
      (name: string, at: number) =>
      async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
        await updateSavedView(
          transaction,
          fixedClock(new Date(NOW.getTime() + at)),
          context,
          noPermissions,
          place.projectId,
          view.id,
          { name, expectedUpdatedAt: view.updatedAt },
        );
    const outcomes = await Promise.all([
      together(place, save('Birinci', 1_000), 'saved'),
      together(place, save('İkinci', 2_000), 'saved'),
    ]);
    expect(outcomes.sort()).toEqual(['SAVED_VIEW_CHANGED', 'saved']);
    expect((await viewsOf(place)).map((row) => row.name)).toHaveLength(1);
  }, 60_000);

  test('a make racing the project’s delete waits for it and finds no project, or is deleted with it: never a deadlock', async () => {
    const place = await aPlace('svdel');
    const remove = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> => {
      await deleteProject(transaction, fixedClock(NOW), context, noPermissions, place.projectId);
      return undefined;
    };
    const outcomes = await Promise.all([
      together(place, remove, 'deleted'),
      together(place, make(place, 'Geç kalan', 'shared'), 'made'),
    ]);
    expect(outcomes).toContain('deleted');
    expect(['PROJECT_NOT_FOUND', 'made']).toContain(outcomes[1]);
    expect(await viewsOf(place)).toEqual([]);
  }, 60_000);
});
