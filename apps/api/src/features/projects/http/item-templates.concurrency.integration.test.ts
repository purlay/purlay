/**
 * A project's item templates written at the same moment (D-516): every write holds the project's row, so the second of two finds
 * what the first committed and is refused by its code or goes on, never by the database as a 500. On a cloned database, because
 * commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import {
  ITEM_TEMPLATES_PER_PROJECT_MAX,
  messageId,
  type ItemTemplate,
  type ItemTemplateDefinition,
} from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork, somebodyWaits } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import {
  createItemTemplate,
  deleteItemTemplate,
  reorderItemTemplates,
  updateItemTemplate,
} from '../item-templates';
import { projectsModule } from '../module';
import { createProject } from '../projects';
import type { ProjectsTx } from '../schema';
import { createWorkItem } from '../work-items';

/** Nobody here needs telling: a sink that answers every ask with nothing written. */
const quiet: NotificationSink = {
  notify: () => Promise.resolve(undefined),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};
const permissions = permissionTable(projectsModule.manifest.permissions);
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 1)));
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

let cloned: ClonedDatabase;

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
  /** An item of each project, which its templates are made from. */
  readonly itemOf: Readonly<Record<string, string>>;
  readonly definition: ItemTemplateDefinition;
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
    const context = await memberAtWork(transaction, user.userId, workspace.id);
    const here = await createProject(transaction, nextClock(), context, {
      templateId: 'simple-list',
      name: 'Burası',
    });
    const there = await createProject(transaction, nextClock(), context, {
      templateId: 'simple-list',
      name: 'Orası',
    });
    const type = here.types.find((each) => !each.contains);
    if (type === undefined) throw new Error('a type that holds none');
    const itemIn = async (projectId: string): Promise<string> =>
      (
        await createWorkItem(
          transaction,
          nextClock(),
          context,
          permissions,
          { title: 'Sürüm çıkar', projectId },
          quiet,
        )
      ).item.id;
    return {
      userId: user.userId,
      itemOf: { [here.id]: await itemIn(here.id), [there.id]: await itemIn(there.id) },
      workspaceId: workspace.id,
      projectId: here.id,
      otherProjectId: there.id,
      definition: {
        v: 1,
        contains: false,
        items: [
          {
            key: 'a',
            title: 'Sürüm çıkar',
            typeId: type.id,
            priority: 'none',
            body: '',
            bodyFormat: 'markdown',
            labelIds: [],
            fieldValues: {},
          },
        ],
      },
    };
  });
};

type Write = (transaction: ProjectsTx, context: WorkspaceContext) => Promise<unknown>;

/** A write in a transaction of its own, `before` its commit; answers its code, or that it was done. */
const written = async (
  place: Place,
  write: Write,
  before: () => Promise<void> = () => Promise.resolve(),
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    await write(transaction, await memberAtWork(transaction, place.userId, place.workspaceId));
    await before();
    return 'done';
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

/** `second` asks while `first` has written and not committed: it waits for it, and reads what it left. Answers both. */
const inTurn = async (place: Place, first: Write, second: Write): Promise<readonly string[]> => {
  let other: Promise<string> | undefined;
  const one = await written(place, first, async () => {
    other = written(place, second);
    await somebodyWaits(cloned.db);
  });
  return [one, (await other) ?? 'never asked'];
};

const make =
  (place: Place, name: string, id = anId(), projectId = place.projectId): Write =>
  async (transaction, context) =>
    await createItemTemplate(transaction, nextClock(), context, permissions, projectId, {
      id,
      name,
      fromItemId: place.itemOf[projectId] ?? '',
    });

/** A template made and committed before a race. */
const aTemplate = async (place: Place, name: string): Promise<ItemTemplate> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, place.userId, place.workspaceId);
    const input = { id: anId(), name, fromItemId: place.itemOf[place.projectId] ?? '' };
    return (
      await createItemTemplate(
        transaction,
        nextClock(),
        context,
        permissions,
        place.projectId,
        input,
      )
    ).template;
  });

const rename =
  (place: Place, template: ItemTemplate, name: string): Write =>
  async (transaction, context) =>
    await updateItemTemplate(
      transaction,
      nextClock(),
      context,
      permissions,
      place.projectId,
      template.id,
      { name, expectedUpdatedAt: template.updatedAt },
    );

const remove =
  (place: Place, template: ItemTemplate): Write =>
  async (transaction, context) => {
    await deleteItemTemplate(
      transaction,
      nextClock(),
      context,
      permissions,
      place.projectId,
      template.id,
    );
  };

const order =
  (place: Place, templates: readonly ItemTemplate[]): Write =>
  async (transaction, context) =>
    await reorderItemTemplates(transaction, context, permissions, place.projectId, {
      ids: templates.map((template) => template.id),
    });

const namesOf = async (place: Place): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('project_item_templates')
      .select('name')
      .where('workspace_id', '=', place.workspaceId)
      .orderBy('position')
      .execute()
  ).map((row) => row.name);

describe('integration: item templates written together (D-516)', () => {
  test('two makes of one name, in two spellings, make one', async () => {
    const place = await aPlace('itname');
    expect(await inTurn(place, make(place, 'İğne'), make(place, 'IĞNE'))).toEqual([
      'done',
      'ITEM_TEMPLATE_NAME_TAKEN',
    ]);
    expect(await namesOf(place)).toEqual(['İğne']);
  });

  test('a make sent twice makes one, and both are answered; the same id in another project is refused', async () => {
    const place = await aPlace('itid');
    const id = anId();
    expect(await inTurn(place, make(place, 'Sürüm', id), make(place, 'Sürüm', id))).toEqual([
      'done',
      'done',
    ]);
    const other = anId();
    expect(
      await inTurn(
        place,
        make(place, 'Müşteri', other),
        make(place, 'Müşteri', other, place.otherProjectId),
      ),
    ).toEqual(['done', 'VALIDATION_FAILED']);
    expect(await namesOf(place)).toEqual(['Sürüm', 'Müşteri']);
  });

  test('of two makes one below the limit, the first is the last', async () => {
    const place = await aPlace('itcap');
    await cloned.db
      .insertInto('project_item_templates')
      .values(
        Array.from({ length: ITEM_TEMPLATES_PER_PROJECT_MAX - 1 }, (_, at) => ({
          id: anId(),
          workspace_id: place.workspaceId,
          project_id: place.projectId,
          name: `e${String(at)}`,
          name_key: `e${String(at)}`,
          definition: JSON.stringify(place.definition),
          position: at,
          created_by: place.userId,
        })),
      )
      .execute();
    expect(await inTurn(place, make(place, 'birinci'), make(place, 'ikinci'))).toEqual([
      'done',
      'ITEM_TEMPLATES_LIMIT',
    ]);
    expect(await namesOf(place)).toHaveLength(ITEM_TEMPLATES_PER_PROJECT_MAX);
  });

  test('two changes of one template as both read it: the second is told, and writes nothing over the first', async () => {
    const place = await aPlace('itchange');
    const template = await aTemplate(place, 'Sürüm');
    expect(
      await inTurn(place, rename(place, template, 'Birinci'), rename(place, template, 'İkinci')),
    ).toEqual(['done', 'ITEM_TEMPLATE_CHANGED']);
    expect(await namesOf(place)).toEqual(['Birinci']);
  });

  test('a change and a delete of one template: whichever is second finds what the first left', async () => {
    const place = await aPlace('itdelete');
    const first = await aTemplate(place, 'Bir');
    expect(await inTurn(place, remove(place, first), rename(place, first, 'Yeni'))).toEqual([
      'done',
      'ITEM_TEMPLATE_NOT_FOUND',
    ]);
    const second = await aTemplate(place, 'İki');
    expect(await inTurn(place, rename(place, second, 'Yeni'), remove(place, second))).toEqual([
      'done',
      'done',
    ]);
    expect(await namesOf(place)).toEqual([]);
  });

  test('a make, a change and a delete that waited behind an archiving write nothing: the project is read again under its row', async () => {
    const place = await aPlace('itarchive');
    const template = await aTemplate(place, 'Sürüm');
    const archive =
      (at: Date | null): Write =>
      async (transaction) =>
        await transaction
          .updateTable('projects')
          .set({ archived_at: at })
          .where('id', '=', place.projectId)
          .execute();
    for (const late of [
      make(place, 'Geç'),
      rename(place, template, 'Geç'),
      remove(place, template),
      order(place, [template]),
    ]) {
      expect(await inTurn(place, archive(NOW), late)).toEqual(['done', 'PROJECT_ARCHIVED']);
      expect(await written(place, archive(null))).toBe('done');
    }
    expect(await namesOf(place)).toEqual(['Sürüm']);
  });

  test('an order written while another is made or two are ordered: the list that is no longer whole is refused', async () => {
    const place = await aPlace('itorder');
    const one = await aTemplate(place, 'Bir');
    const two = await aTemplate(place, 'İki');
    expect(await inTurn(place, make(place, 'Üç'), order(place, [two, one]))).toEqual([
      'done',
      'ITEM_TEMPLATE_CHANGED',
    ]);
    expect(await namesOf(place)).toEqual(['Bir', 'İki', 'Üç']);
  });
});
