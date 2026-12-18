/**
 * Labels written at the same moment (D-439): every label write holds the project's row, so two makes of one name or at the limit
 * take turns and the second finds what the first committed; an item's labelling and a label's delete, or an item's labelling and
 * its move to another project, end with nothing the database would refuse and never a 500 or a deadlock. On a cloned database,
 * because commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { LABELS_PER_PROJECT_MAX, messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createLabel, deleteLabel } from '../labels';
import { projectsModule } from '../module';
import { createProject } from '../projects';
import type { ProjectsTx } from '../schema';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody here needs telling: a sink that answers every ask with nothing written. */
const quiet: NotificationSink = {
  notify: () => Promise.resolve(undefined),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};
const facts: FactPublisher = () => Promise.resolve();
const permissions = permissionTable(projectsModule.manifest.permissions);
const clock = fixedClock(NOW);
/** How long a write holds what it took before it commits: long enough for the other to have asked meanwhile. */
const HOLD_MS = 150;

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
  readonly otherProjectId: string;
}

/** An owner's workspace with two projects of the simple list. */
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
  return await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, user.userId, workspace.id);
    const here = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Burası',
    });
    const there = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Orası',
    });
    return {
      userId: user.userId,
      workspaceId: workspace.id,
      projectId: here.id,
      otherProjectId: there.id,
    };
  });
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
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const make =
  (place: Place, name: string, id: string = anId()) =>
  async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
    await createLabel(transaction, clock, context, place.projectId, { id, name });

/** A label made and committed before a race. */
const aLabel = async (place: Place, name: string, projectId = place.projectId): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, place.userId, place.workspaceId);
    return (await createLabel(transaction, clock, context, projectId, { id: anId(), name })).label
      .id;
  });

/** An item made and committed before a race. */
const anItem = async (place: Place): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, place.userId, place.workspaceId);
    return (
      await createWorkItem(
        transaction,
        clock,
        context,
        permissions,
        { title: 'İş', projectId: place.projectId },
        quiet,
      )
    ).item.id;
  });

const change =
  (itemId: string, input: Parameters<typeof updateWorkItem>[5]) =>
  async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
    await updateWorkItem(transaction, clock, context, permissions, itemId, input, quiet, facts);

/** Starts `first`, and `second` once `first` has had time to take what it takes; answers both. */
const staggered = async (
  first: () => Promise<string>,
  second: () => Promise<string>,
): Promise<string[]> => {
  const started = first();
  await new Promise((resolve) => setTimeout(resolve, HOLD_MS / 3));
  return await Promise.all([started, second()]);
};

const labelsOf = async (place: Place): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('project_labels')
      .select('name')
      .where('project_id', '=', place.projectId)
      .execute()
  ).map((row) => row.name);

const wornBy = async (itemId: string): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('work_item_labels')
      .select('label_id')
      .where('work_item_id', '=', itemId)
      .orderBy('position')
      .execute()
  ).map((row) => row.label_id);

describe('integration: labels written together (D-439)', () => {
  test('two makes of one name, in two spellings, make one label; the other is refused LABEL_NAME_TAKEN, never a 500', async () => {
    const place = await aPlace('lbname');
    const outcomes = await Promise.all([
      together(place, make(place, 'İstanbul'), 'made'),
      together(place, make(place, 'ıSTANBUL'), 'made'),
    ]);
    expect(outcomes.sort()).toEqual(['LABEL_NAME_TAKEN', 'made']);
    expect(await labelsOf(place)).toHaveLength(1);
  }, 60_000);

  test('one of two makes at one below the limit is the last; the other is refused LABELS_LIMIT', async () => {
    const place = await aPlace('lbcap');
    await cloned.db
      .insertInto('project_labels')
      .values(
        Array.from({ length: LABELS_PER_PROJECT_MAX - 1 }, (_, at) => ({
          id: anId(),
          workspace_id: place.workspaceId,
          project_id: place.projectId,
          name: `e${String(at)}`,
          name_key: `e${String(at)}`,
          tone: 'blue',
          position: at,
        })),
      )
      .execute();
    const outcomes = await Promise.all([
      together(place, make(place, 'birinci'), 'made'),
      together(place, make(place, 'ikinci'), 'made'),
    ]);
    expect(outcomes.sort()).toEqual(['LABELS_LIMIT', 'made']);
    expect(await labelsOf(place)).toHaveLength(LABELS_PER_PROJECT_MAX);
  }, 60_000);

  test('a label deleted while an item is given it: the item wears it and loses it with the delete, or is refused; never a 500', async () => {
    for (const first of ['label', 'delete'] as const) {
      const place = await aPlace(`lbdel${first}`);
      const doomed = await aLabel(place, 'Gidecek');
      const kept = await aLabel(place, 'Kalacak');
      const itemId = await anItem(place);
      const label = (): Promise<string> =>
        together(place, change(itemId, { labelIds: [kept, doomed] }), 'labelled');
      const remove = (): Promise<string> =>
        together(
          place,
          async (transaction, context) => {
            await deleteLabel(transaction, clock, context, permissions, place.projectId, doomed);
          },
          'deleted',
        );
      const outcomes =
        first === 'label'
          ? await staggered(label, remove)
          : (await staggered(remove, label)).toReversed();
      expect({ first, deleted: outcomes[1] }).toEqual({ first, deleted: 'deleted' });
      expect({ first, ok: ['labelled', 'VALIDATION_FAILED'].includes(outcomes[0] ?? '') }).toEqual({
        first,
        ok: true,
      });
      // Whatever the order, the deleted label is on no item; the kept one is there only if the labelling landed.
      expect(await wornBy(itemId)).toEqual(outcomes[0] === 'labelled' ? [kept] : []);
    }
  }, 60_000);

  test('an item moved to another project while it is labelled: one waits for the other, and it never keeps the first project’s labels', async () => {
    const place = await aPlace('lbmove');
    const here = await aLabel(place, 'Burada');
    const itemId = await anItem(place);
    const outcomes = await Promise.all([
      together(place, change(itemId, { projectId: place.otherProjectId }), 'moved'),
      together(place, change(itemId, { labelIds: [here] }), 'labelled'),
    ]);
    // And the other way round: labelled first, then moved while the labelling holds the item.
    const second = await anItem(place);
    const reversed = await staggered(
      () => together(place, change(second, { labelIds: [here] }), 'labelled'),
      () => together(place, change(second, { projectId: place.otherProjectId }), 'moved'),
    );
    expect(reversed).toEqual(['labelled', 'moved']);
    expect(await wornBy(second)).toEqual([]);
    expect(outcomes[0]).toBe('moved');
    // Labelled first, the move took it off; moved first, the labelling named another project's label.
    expect(['labelled', 'VALIDATION_FAILED']).toContain(outcomes[1]);
    expect(await wornBy(itemId)).toEqual([]);
    const item = await cloned.db
      .selectFrom('work_items')
      .select('project_id')
      .where('id', '=', itemId)
      .executeTakeFirstOrThrow();
    expect(item.project_id).toBe(place.otherProjectId);
  }, 60_000);
});
