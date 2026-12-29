/**
 * A project deleted while one of its items is written (design §6.6): the delete holds every row it removes before it removes
 * the project — the workspace's, the project's for no key update, then the items, stages last — the order the writes take them
 * in, so the two take turns and neither is chosen as a deadlock's victim, which nothing on a request retries and the client
 * would read as a 500. Each write takes its first lock a moment early, so the delete is sure to arrive while it is held. On a cloned database, because commit order is
 * the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { projectsModule } from '../module';
import { createProject, deleteProject, replaceProjectTypes } from '../projects';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody is assigned here, so nobody is told: a sink that is never asked. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

const facts: FactPublisher = () => Promise.resolve();
const permissions = permissionTable(projectsModule.manifest.permissions);
const clock = fixedClock(NOW);

/** How long a write holds its first lock before it goes on: long enough that the delete has asked for its own by then. */
const HOLD_MS = 60;
const ROUNDS = 12;

const pause = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Owner {
  readonly workspaceId: string;
  readonly userId: string;
}

const anOwner = async (): Promise<Owner> => {
  const owner = await aUserRow(cloned.db, 'pdel');
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug('pdel') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: owner.userId, role: 'owner' })
    .execute();
  return { workspaceId: workspace.id, userId: owner.userId };
};

/** One transaction as the owner: what it returned, or the code it was refused with, or the error it failed with. */
const asOwner = async (
  owner: Owner,
  done: string,
  write: (transaction: Transaction, context: WorkspaceContext) => Promise<unknown>,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, owner.userId, owner.workspaceId);
    await write(transaction, context);
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

interface Round {
  readonly projectId: string;
  readonly stageId: string;
  readonly itemId: string;
  readonly looseId: string;
}

/** A project with a stage and an item beside it, and an item in no project: made and committed before the race. */
const aRound = async (owner: Owner): Promise<Round> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, owner.userId, owner.workspaceId);
    const made = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Silinecek',
    });
    const [task] = made.types;
    if (task === undefined) throw new Error('no shape');
    const shaped = await replaceProjectTypes(transaction, clock, context, made.id, {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Aşama', glyph: 'stage', contains: true },
      ],
    });
    const stageType = shaped.types.find((type) => type.contains);
    if (stageType === undefined) throw new Error('no stage type');
    const make = async (input: Parameters<typeof createWorkItem>[4]): Promise<string> =>
      (await createWorkItem(transaction, clock, context, permissions, input, noInbox)).item.id;
    return {
      projectId: made.id,
      stageId: await make({ title: 'Stage', projectId: made.id, typeId: stageType.id }),
      itemId: await make({ title: 'Item', projectId: made.id }),
      looseId: await make({ title: 'Loose' }),
    };
  });

/** Takes the row lock a write takes first, as that write takes it. */
const lockItem = async (transaction: Transaction, itemId: string): Promise<void> => {
  await transaction
    .selectFrom('work_items')
    .select('id')
    .where('id', '=', itemId)
    .forUpdate()
    .execute();
};

const lockWorkspace = async (transaction: Transaction, workspaceId: string): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', workspaceId)
    .forNoKeyUpdate()
    .execute();
};

/** A write's first lock taken early, then the write itself. */
type Write = (transaction: Transaction, context: WorkspaceContext, round: Round) => Promise<void>;

const update =
  (
    target: (round: Round) => string,
    input: (round: Round) => Parameters<typeof updateWorkItem>[5],
  ): Write =>
  async (transaction, context, round) => {
    await updateWorkItem(
      transaction,
      clock,
      context,
      permissions,
      target(round),
      input(round),
      noInbox,
      facts,
    );
  };

const WRITES: readonly {
  readonly name: string;
  readonly first: (transaction: Transaction, owner: Owner, round: Round) => Promise<void>;
  readonly write: Write;
}[] = [
  {
    name: 'an item retitled',
    first: async (transaction, _owner, round): Promise<void> => {
      await lockItem(transaction, round.itemId);
    },
    write: update(
      (round) => round.itemId,
      () => ({ title: 'Retitled' }),
    ),
  },
  {
    // A new parent moves a branch (D-366): the write takes the workspace's row first, then the branch.
    name: 'an item put in a stage',
    first: async (transaction, owner): Promise<void> => {
      await lockWorkspace(transaction, owner.workspaceId);
    },
    write: update(
      (round) => round.itemId,
      (round) => ({ parentId: round.stageId }),
    ),
  },
  {
    name: 'an item made in a stage',
    first: async (transaction, owner): Promise<void> => {
      await lockWorkspace(transaction, owner.workspaceId);
    },
    write: async (transaction, context, round): Promise<void> => {
      await createWorkItem(
        transaction,
        clock,
        context,
        permissions,
        { title: 'New', projectId: round.projectId, parentId: round.stageId },
        noInbox,
      );
    },
  },
  {
    name: 'an item moved in',
    first: async (transaction, owner): Promise<void> => {
      await lockWorkspace(transaction, owner.workspaceId);
    },
    write: update(
      (round) => round.looseId,
      (round) => ({ projectId: round.projectId }),
    ),
  },
  {
    // The departure sweep (`facts.ts`): the projects the person led, then the items, each statement locking what it changes.
    name: 'a sweep that takes the lead off the project and then its items',
    first: async (transaction, _owner, round): Promise<void> => {
      await transaction
        .updateTable('projects')
        .set({ lead_id: null })
        .where('id', '=', round.projectId)
        .execute();
    },
    write: async (transaction, _context, round): Promise<void> => {
      await transaction
        .updateTable('work_items')
        .set({ assignee_id: null })
        .where('project_id', '=', round.projectId)
        .execute();
    },
  },
];

describe('integration: a project deleted while one of its items is written', () => {
  for (const { name, first, write } of WRITES) {
    test(`${name}: in ${String(ROUNDS)} races, whoever starts first, the two take turns and neither meets a deadlock`, async () => {
      const owner = await anOwner();
      for (let round = 0; round < ROUNDS; round += 1) {
        const rows = await aRound(owner);
        const writing = (): Promise<string> =>
          asOwner(owner, 'written', async (transaction, context) => {
            await first(transaction, owner, rows);
            await pause(HOLD_MS);
            await write(transaction, context, rows);
          });
        const deleting = (): Promise<string> =>
          asOwner(owner, 'deleted', async (transaction, context) => {
            await deleteProject(transaction, clock, context, permissions, rows.projectId);
          });
        // Each starts first in turn; the second arrives while the first holds what it took.
        const [written, deleted] =
          round % 2 === 0
            ? await Promise.all([writing(), pause(HOLD_MS / 3).then(deleting)])
            : await Promise.all([pause(HOLD_MS / 3).then(writing), deleting()]);
        expect({ name, round, deleted }).toEqual({ name, round, deleted: 'deleted' });
        // Second to a deleted project, a write finds its item gone or its project not this workspace's: told, never failed.
        expect({ name, round, written }).toEqual({
          name,
          round,
          written: expect.stringMatching(
            /^(?:written|WORK_ITEM_NOT_FOUND|VALIDATION_FAILED)$/,
          ) as string,
        });
        const left = await cloned.db
          .selectFrom('work_items')
          .select('id')
          .where('project_id', '=', rows.projectId)
          .execute();
        expect(left).toEqual([]);
      }
    }, 60_000);
  }
});
