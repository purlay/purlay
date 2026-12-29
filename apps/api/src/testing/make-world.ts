/** Items made together (`features/projects/make-items.ts`): the project they go to, with labels and fields, and the make itself. */
import type { Executor, Transaction } from '@purlay/db';
import { messageId, type CreateProjectFieldRequest } from '@purlay/types';
import { createField } from '../features/projects/fields';
import { createLabel } from '../features/projects/labels';
import { createWorkItems, type ItemToMake, type MadeItems } from '../features/projects/make-items';
import { projectsModule } from '../features/projects/module';
import { notificationSink } from '../modules/inbox/sink';
import { fixedClock } from '../platform/clock';
import { NO_LOG } from '../platform/events';
import { serverMetrics } from '../platform/metrics';
import { permissionTable } from '../platform/module-kit/permissions';
import type { NotificationSink } from '../platform/ports/notification-sink';
import type { WorkspaceContext } from '../platform/tenancy';
import { atomicallyOn } from '../platform/transactions';
import { memberAtWork } from './at-work';
import { NOW } from './doubles';
import { aWorld, person, type World } from './trash-world';

export const makePermissions = permissionTable(projectsModule.manifest.permissions);
export const makeClock = fixedClock(NOW);

let tick = 0;
export const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

/** The core's own inbox, so what is told is what is written. */
export const realInbox: NotificationSink = notificationSink({
  module: 'projects',
  clock: makeClock,
  kinds: new Map([['work_item_assigned', 'projects']]),
  pushedKinds: new Set(),
  bus: {
    publish: () => Promise.resolve(),
    subscribe: () => true,
    unsubscribe: () => undefined,
    forget: () => undefined,
  },
  log: NO_LOG,
  written: serverMetrics().inboxEntries,
  collapsed: serverMetrics().inboxCollapsed,
});

export interface MakeWorld extends World {
  readonly labels: readonly [string, string];
  readonly fields: { readonly text: string; readonly person: string; readonly choice: string };
  readonly options: readonly [string, string];
}

export const aMakeWorld = async (db: Executor): Promise<MakeWorld> => {
  const world = await aWorld(db);
  const labels = [anId(), anId()] as const;
  const options = [anId(), anId()] as const;
  const fields = { text: anId(), person: anId(), choice: anId() };
  const given: readonly CreateProjectFieldRequest[] = [
    { id: fields.text, name: 'Not', kind: 'text' },
    { id: fields.person, name: 'Onaylayan', kind: 'person' },
    {
      id: fields.choice,
      name: 'Renk',
      kind: 'multi_select',
      options: [
        { id: options[0], name: 'Kırmızı' },
        { id: options[1], name: 'Mavi' },
      ],
    },
  ];
  await atomicallyOn(db)(async (transaction) => {
    const { userId } = person(world, 'oz');
    const context = await memberAtWork(transaction, userId, world.workspaceId);
    for (const [at, id] of labels.entries())
      await createLabel(transaction, makeClock, context, world.project.id, {
        id,
        name: `Etiket ${String(at)}`,
      });
    for (const field of given)
      await createField(transaction, makeClock, context, makePermissions, world.project.id, field);
  });
  return { ...world, labels, fields, options };
};

/** An item to make in the world's project, under an id of its own. */
export const toMake = (
  world: World,
  title: string,
  given: Partial<ItemToMake['input']> = {},
): ItemToMake => ({ id: anId(), input: { title, projectId: world.project.id, ...given } });

export const makeIn = async (
  transaction: Transaction,
  context: WorkspaceContext,
  [first, ...rest]: readonly ItemToMake[],
): Promise<MadeItems> => {
  if (first === undefined) throw new Error('nothing to make');
  return await createWorkItems(
    transaction,
    makeClock,
    context,
    makePermissions,
    [first, ...rest],
    realInbox,
  );
};
