/** Items made together (`features/projects/make-items.ts`): the project they go to, with labels and fields, and the make itself. */
import type { Executor, Transaction } from '@purlay/db';
import {
  messageId,
  type CreateProjectFieldRequest,
  type ItemTemplateDefinition,
  type ItemTemplateNode,
} from '@purlay/types';
import { createField } from '../features/projects/fields';
import { absentMaking, personMaking, type ItemMaker } from '../features/projects/item-maker';
import { fittedUnderLocks, itemsOfDefinition } from '../features/projects/item-template-make';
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
import { aWorld, person, typeId, type World } from './trash-world';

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

const makeBy = async (
  transaction: Transaction,
  maker: ItemMaker,
  [first, ...rest]: readonly ItemToMake[],
): Promise<MadeItems> => {
  if (first === undefined) throw new Error('nothing to make');
  return await createWorkItems(transaction, makeClock, maker, [first, ...rest]);
};

export const makeIn = async (
  transaction: Transaction,
  context: WorkspaceContext,
  items: readonly ItemToMake[],
): Promise<MadeItems> =>
  await makeBy(transaction, personMaking(context, makePermissions, realInbox), items);

const nobodyIsTold: ItemMaker['tell'] = () => Promise.resolve([]);

/** As a worker makes them, for somebody who is not there, or for nobody. */
export const makeForAbsent = async (
  transaction: Transaction,
  world: Pick<World, 'workspaceId'>,
  ownerId: string | null,
  items: readonly ItemToMake[],
  tell: ItemMaker['tell'] = nobodyIsTold,
): Promise<MadeItems> =>
  await makeBy(transaction, absentMaking(world.workspaceId, ownerId, tell), items);

/** A definition of one item. */
export const aDefinition = (
  world: World,
  given: Partial<ItemTemplateNode> = {},
): ItemTemplateDefinition => ({
  v: 1,
  contains: false,
  items: [
    {
      key: 'a',
      title: 'Haftalık rapor',
      typeId: typeId(world.project, false),
      priority: 'none',
      body: '',
      bodyFormat: 'markdown',
      labelIds: [],
      fieldValues: {},
      ...given,
    },
  ],
});

/** As a worker makes what a definition says, for somebody who is not there: under an item, its days counted from the day given. */
export const makeOfDefinition = async (
  transaction: Transaction,
  world: World,
  ownerId: string,
  definition: ItemTemplateDefinition,
  { id, day, parentId }: { readonly id: string; readonly day: string; readonly parentId?: string },
): Promise<MadeItems> => {
  const maker = absentMaking(world.workspaceId, ownerId, nobodyIsTold);
  const choices = parentId === undefined ? {} : { parentId };
  const fitted = await fittedUnderLocks(transaction, maker, world.project.id, definition, choices);
  const making = { id, choices, day, now: makeClock.now(), trail: {} };
  return await makeBy(transaction, maker, itemsOfDefinition(fitted, making));
};
