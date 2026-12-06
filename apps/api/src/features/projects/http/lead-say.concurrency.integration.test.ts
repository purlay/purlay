/**
 * A lead's say read while the lead changes, and a reopen raced with the finish it would undo (audit finding 5, D-378). A write
 * that asks a project's lead holds the project's row for share before it locks the item (`holdProjects`), and a change of lead
 * holds it for no key update: so a demoted lead's close or override waits for the demotion and is refused, never landing after
 * it. A reopen of a blocker holds its links before it reads the items they block, and the finish of one of those items holds
 * the same links for share: one of the two waits for the other, and no item is left done over a blocker reopened beside it.
 * On a cloned database, because commit order is the behaviour under test (D-46).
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
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createLink } from '../links';
import { projectsModule } from '../module';
import { createProject, replaceProjectTypes, updateProject } from '../projects';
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

/** How long the change of lead holds its row after it has taken it: long enough for the other side to ask for it. */
const HOLD_MS = 150;
const ROUNDS = 30;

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

interface Setting {
  readonly workspaceId: string;
  readonly ownerId: string;
  /** The lead of `here`, demoted in the races of the lead. */
  readonly leadId: string;
  /** Who becomes the lead in their place. */
  readonly nextId: string;
  readonly memberId: string;
  /** A project led by `leadId`, with a container type. */
  readonly here: string;
  /** A project with no lead, where the items `here` holds back are. */
  readonly there: string;
  readonly stageTypeId: string;
}

const aSetting = async (): Promise<Setting> => {
  const [owner, lead, next, member] = await Promise.all(
    ['owner', 'lead', 'next', 'member'].map(async (name) => await aUserRow(cloned.db, name)),
  );
  if (owner === undefined || lead === undefined || next === undefined || member === undefined)
    throw new Error('four people');
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug('say') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace.id, user_id: owner.userId, role: 'owner' },
      { workspace_id: workspace.id, user_id: lead.userId, role: 'member' },
      { workspace_id: workspace.id, user_id: next.userId, role: 'member' },
      { workspace_id: workspace.id, user_id: member.userId, role: 'member' },
    ])
    .execute();
  return await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, owner.userId, workspace.id);
    const here = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Burası',
      leadId: lead.userId,
    });
    const there = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Orası',
    });
    const [task] = here.types;
    if (task === undefined) throw new Error('no type');
    const shaped = await replaceProjectTypes(transaction, clock, context, here.id, {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Aşama', glyph: 'stage', contains: true },
      ],
    });
    const stage = shaped.types.find((type) => type.contains);
    if (stage === undefined) throw new Error('no stage type');
    return {
      workspaceId: workspace.id,
      ownerId: owner.userId,
      leadId: lead.userId,
      nextId: next.userId,
      memberId: member.userId,
      here: here.id,
      there: there.id,
      stageTypeId: stage.id,
    };
  });
};

/** A write by `userId` in its own transaction, committed; what it was answered, by code. */
const asUser = async (
  setting: Setting,
  userId: string,
  done: string,
  write: (transaction: Transaction, context: WorkspaceContext) => Promise<unknown>,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, userId, setting.workspaceId);
    await write(transaction, context);
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

/** Items made by the owner and committed before a race: `title` in `projectId`, of a type, done or not. */
const anItem = async (
  setting: Setting,
  projectId: string,
  more: { readonly typeId?: string } = {},
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      setting.ownerId,
      setting.workspaceId,
    );
    return (
      await createWorkItem(
        transaction,
        clock,
        context,
        permissions,
        { title: 'İş', projectId, ...more },
        quiet,
      )
    ).item.id;
  });

const change =
  (itemId: string, input: Parameters<typeof updateWorkItem>[5]) =>
  async (transaction: Transaction, context: WorkspaceContext): Promise<unknown> =>
    await updateWorkItem(transaction, clock, context, permissions, itemId, input, quiet, facts);

/**
 * The owner hands `here` to the next lead and holds the row a moment before committing; the old lead's write starts once the
 * change holds the row. Answered: the old lead's write, by code.
 */
const whileDemoted = async (
  setting: Setting,
  write: (transaction: Transaction, context: WorkspaceContext) => Promise<unknown>,
): Promise<string> => {
  let held: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => {
    held = resolve;
  });
  const demotion = asUser(setting, setting.ownerId, 'demoted', async (transaction, context) => {
    await updateProject(transaction, clock, context, permissions, quiet, setting.here, {
      leadId: setting.nextId,
    });
    held();
    await pause(HOLD_MS);
  });
  await holding;
  const [demoted, answer] = await Promise.all([
    demotion,
    asUser(setting, setting.leadId, 'landed', write),
  ]);
  expect(demoted).toBe('demoted');
  return answer;
};

/** Gives `here` back to its first lead after a race. */
const restore = async (setting: Setting): Promise<void> => {
  expect(
    await asUser(setting, setting.ownerId, 'restored', async (transaction, context) => {
      await updateProject(transaction, clock, context, permissions, quiet, setting.here, {
        leadId: setting.leadId,
      });
    }),
  ).toBe('restored');
};

describe('integration: a lead’s say read while the lead changes (audit finding 5)', () => {
  test('a stage closed by its lead as the lead is changed waits for the change and is refused', async () => {
    const setting = await aSetting();
    const stage = await anItem(setting, setting.here, { typeId: setting.stageTypeId });
    expect(await whileDemoted(setting, change(stage, { state: 'done' }))).toBe('FORBIDDEN');
    await restore(setting);
    expect(await asUser(setting, setting.leadId, 'closed', change(stage, { state: 'done' }))).toBe(
      'closed',
    );
  }, 30_000);

  test('an override by the lead as the lead is changed waits for the change and is refused', async () => {
    const setting = await aSetting();
    const blocker = await anItem(setting, setting.there);
    const blocked = await anItem(setting, setting.here);
    await atomicallyOn(cloned.db)(async (transaction) => {
      const context = await requireWorkspaceMembership(
        transaction,
        setting.ownerId,
        setting.workspaceId,
      );
      await createLink(transaction, clock, context, blocker, { kind: 'blocks', otherId: blocked });
    });
    const finish = change(blocked, { state: 'done', override: { reason: 'Gerekmiyor' } });
    expect(await whileDemoted(setting, finish)).toBe('FORBIDDEN');
    await restore(setting);
    expect(await asUser(setting, setting.leadId, 'finished', finish)).toBe('finished');
  }, 30_000);
});

describe('integration: a blocker reopened as the item it blocks finishes (D-378, rule b)', () => {
  test(`in ${String(ROUNDS)} races one side lands and the other is refused, and nothing is left done over an open blocker`, async () => {
    const setting = await aSetting();
    for (let round = 0; round < ROUNDS; round += 1) {
      // Done `blocker` in `here` blocks open `blocked` in `there`: the member may finish `blocked`, or reopen `blocker`, not both.
      const blocker = await anItem(setting, setting.here);
      const blocked = await anItem(setting, setting.there);
      expect(
        await asUser(setting, setting.ownerId, 'ready', async (transaction, context) => {
          await createLink(transaction, clock, context, blocker, {
            kind: 'blocks',
            otherId: blocked,
          });
          await change(blocker, { state: 'done' })(transaction, context);
        }),
      ).toBe('ready');
      const finish = asUser.bind(null, setting, setting.memberId, 'finished');
      const reopen = asUser.bind(null, setting, setting.memberId, 'reopened');
      const outcomes =
        round % 2 === 0
          ? await Promise.all([
              finish(change(blocked, { state: 'done' })),
              reopen(change(blocker, { state: 'open' })),
            ])
          : await Promise.all([
              reopen(change(blocker, { state: 'open' })),
              finish(change(blocked, { state: 'done' })),
            ]);
      expect([
        ['BLOCKING_LEAD_REQUIRED', 'finished'],
        ['BLOCKED_BY_OPEN_ITEM', 'reopened'],
      ]).toContainEqual(outcomes.toSorted());
    }
  }, 120_000);
});
