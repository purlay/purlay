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
  type UseItemTemplateRequest,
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
import { assignableAmong } from '../assignable';
import { createField, deleteField, deleteOption } from '../fields';
import { makeFromItemTemplate, type UsedTemplate } from '../item-template-use';
import {
  createItemTemplate,
  deleteItemTemplate,
  reorderItemTemplates,
  updateItemTemplate,
} from '../item-templates';
import { createLabel, deleteLabel } from '../labels';
import { lockWorkspace } from '../lock-order';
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

  const use =
    (
      place: Place,
      template: ItemTemplate,
      id = anId(),
      choices: Omit<UseItemTemplateRequest, 'id'> = {},
      answered: (used: UsedTemplate) => void = () => undefined,
    ): Write =>
    async (transaction, context) => {
      const made = await makeFromItemTemplate(
        transaction,
        nextClock(),
        context,
        permissions,
        place.projectId,
        template.id,
        { id, ...choices },
        quiet,
      );
      answered(made);
    };

  /** What a use made and left, once it has waited for `first`. */
  const usedAfter = async (
    place: Place,
    template: ItemTemplate,
    first: Write,
  ): Promise<UsedTemplate['answer']> => {
    const answers: UsedTemplate[] = [];
    const second = use(place, template, anId(), {}, (made) => {
      answers.push(made);
    });
    expect(await inTurn(place, first, second)).toEqual(['done', 'done']);
    const [used] = answers;
    if (used === undefined) throw new Error('a use answers');
    return used.answer;
  };

  const itemsUnder = async (place: Place, id: string): Promise<number> =>
    (
      await cloned.db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', place.workspaceId)
        .where('id', '=', id)
        .execute()
    ).length;

  test('a use under an id that is taken leaves nothing of the items under it, nor a number used', async () => {
    const place = await aPlace('taken-id');
    const template = await aTemplate(place, 'Sürüm');
    const [root] = place.definition.items;
    if (root === undefined) throw new Error('a definition has an item');
    const under = { ...root, key: 'b', parentKey: root.key };
    expect(
      await written(
        place,
        async (transaction, context) =>
          await updateItemTemplate(
            transaction,
            nextClock(),
            context,
            permissions,
            place.projectId,
            template.id,
            {
              expectedUpdatedAt: template.updatedAt,
              definition: { ...place.definition, items: [root, under] },
            },
          ),
      ),
    ).toBe('done');
    const standing = async (): Promise<unknown> => ({
      items: await cloned.db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', place.workspaceId)
        .orderBy('id')
        .execute(),
      numbers: await cloned.db
        .selectFrom('projects')
        .select(['id', 'last_item_number'])
        .where('workspace_id', '=', place.workspaceId)
        .orderBy('id')
        .execute(),
    });
    const before = await standing();
    expect(
      await written(place, use(place, template, place.itemOf[place.otherProjectId] ?? '')),
    ).toBe('WORK_ITEM_ID_REUSED');
    expect(await standing()).toEqual(before);
  });

  test('one use sent twice at once makes its items once, and both are answered', async () => {
    const place = await aPlace('twice-used');
    const template = await aTemplate(place, 'Sürüm');
    const id = anId();
    expect(await inTurn(place, use(place, template, id), use(place, template, id))).toEqual([
      'done',
      'done',
    ]);
    expect(await itemsUnder(place, id)).toBe(1);
  });

  test('a use beside a delete of its template, and beside a label it names being deleted: neither refuses the other’s work', async () => {
    const place = await aPlace('used-beside');
    const template = await aTemplate(place, 'Sürüm');
    const label = anId();
    const write = async (task: Write): Promise<void> => {
      expect(await written(place, task)).toBe('done');
    };
    await write(async (transaction, context) => {
      await createLabel(transaction, nextClock(), context, place.projectId, {
        id: label,
        name: 'Acil',
      });
    });
    await write(
      async (transaction, context) =>
        await updateItemTemplate(
          transaction,
          nextClock(),
          context,
          permissions,
          place.projectId,
          template.id,
          {
            expectedUpdatedAt: template.updatedAt,
            definition: {
              ...place.definition,
              items: place.definition.items.map((item) => ({ ...item, labelIds: [label] })),
            },
          },
        ),
    );
    // The label goes while the use waits for the project: the use reads the project after it, and leaves the label out.
    const id = anId();
    expect(
      await inTurn(
        place,
        async (transaction, context) => {
          await deleteLabel(transaction, nextClock(), context, permissions, place.projectId, label);
        },
        use(place, template, id),
      ),
    ).toEqual(['done', 'done']);
    expect(await itemsUnder(place, id)).toBe(1);
    // A copy: the template read before its delete is used all the same, or it is not there; never half of it.
    const last = anId();
    expect(await inTurn(place, use(place, template, last), remove(place, template))).toEqual([
      'done',
      'done',
    ]);
    expect(await itemsUnder(place, last)).toBe(1);
    expect(await written(place, use(place, template))).toBe('ITEM_TEMPLATE_NOT_FOUND');
  });

  test('a repeat is answered while another makes something in the workspace: it waits for nobody', async () => {
    const place = await aPlace('repeat-waits-not');
    const template = await aTemplate(place, 'Sürüm');
    const id = anId();
    expect(await written(place, use(place, template, id))).toBe('done');
    const answers: UsedTemplate[] = [];
    await written(
      place,
      async (transaction, context) => {
        await lockWorkspace(transaction, context);
      },
      async () => {
        const repeat = use(place, template, id, {}, (made) => {
          answers.push(made);
        });
        // Had it to wait, it would be for this very transaction, which waits for it.
        expect(
          await Promise.race([
            written(place, repeat),
            somebodyWaits(cloned.db).then(
              () => 'waited',
              () => 'nobody waited',
            ),
          ]),
        ).toBe('done');
      },
    );
    expect(answers.map(({ made, answer }) => [made, answer.items.map((item) => item.id)])).toEqual([
      [false, [id]],
    ]);
  });

  test('a template changed while a use of it waits makes what it held when it was read, whole; the next use makes the change', async () => {
    const place = await aPlace('changed-while-used');
    const template = await aTemplate(place, 'Sürüm');
    const [root] = place.definition.items;
    if (root === undefined) throw new Error('a definition has an item');
    const definition = {
      ...place.definition,
      items: [
        { ...root, title: 'Yeni' },
        { ...root, key: 'b', parentKey: root.key, title: 'Yeni alt' },
      ],
    };
    const answer = await usedAfter(
      place,
      template,
      async (transaction, context) =>
        await updateItemTemplate(
          transaction,
          nextClock(),
          context,
          permissions,
          place.projectId,
          template.id,
          { expectedUpdatedAt: template.updatedAt, definition },
        ),
    );
    expect(answer.items.map(({ title }) => title)).toEqual(['Sürüm çıkar']);
    const next: UsedTemplate[] = [];
    await written(
      place,
      use(place, template, anId(), {}, (made) => {
        next.push(made);
      }),
    );
    expect(next[0]?.answer.items.map(({ title }) => title)).toEqual(['Yeni', 'Yeni alt']);
  });

  test('a field, or an option, deleted while a use that names it waits is left out and said, and the item is made', async () => {
    const place = await aPlace('field-gone');
    const [text, choice, option] = [anId(), anId(), anId()];
    const write = async (task: Write): Promise<void> => {
      expect(await written(place, task)).toBe('done');
    };
    await write(async (transaction, context) => {
      for (const input of [
        { id: text, name: 'Not', kind: 'text' as const },
        {
          id: choice,
          name: 'Renk',
          kind: 'select' as const,
          options: [{ id: option, name: 'Mavi' }],
        },
      ])
        await createField(transaction, nextClock(), context, permissions, place.projectId, input);
    });
    const template = await aTemplate(place, 'Sürüm');
    await write(
      async (transaction, context) =>
        await updateItemTemplate(
          transaction,
          nextClock(),
          context,
          permissions,
          place.projectId,
          template.id,
          {
            expectedUpdatedAt: template.updatedAt,
            definition: {
              ...place.definition,
              items: place.definition.items.map((item) => ({
                ...item,
                fieldValues: { [text]: 'gider', [choice]: option },
              })),
            },
          },
        ),
    );
    const withoutOption = await usedAfter(place, template, async (transaction, context) => {
      await deleteOption(
        transaction,
        nextClock(),
        context,
        permissions,
        place.projectId,
        choice,
        option,
      );
    });
    expect(withoutOption.left).toEqual([{ kind: 'option', count: 1 }]);
    const withoutField = await usedAfter(place, template, async (transaction, context) => {
      await deleteField(transaction, nextClock(), context, permissions, place.projectId, text);
    });
    expect(withoutField.left).toEqual([
      { kind: 'field', count: 1 },
      { kind: 'option', count: 1 },
    ]);
    const held = await cloned.db
      .selectFrom('work_item_field_values')
      .select('field_id')
      .where('workspace_id', '=', place.workspaceId)
      .execute();
    expect(held.map((row) => row.field_id)).toEqual([]);
  });

  test('whom the person chose is held before the project: a use that waits for them keeps nobody from the project', async () => {
    const place = await aPlace('chosen-first');
    const template = await aTemplate(place, 'Sürüm');
    let waiting: Promise<string> | undefined;
    const held = await written(place, async (transaction, context) => {
      await assignableAmong(transaction, context.workspaceId, [place.userId]);
      waiting = written(place, use(place, template, anId(), { assigneeId: place.userId }));
      await somebodyWaits(cloned.db);
      await transaction
        .selectFrom('projects')
        .select('id')
        .where('id', '=', place.projectId)
        .forUpdate()
        .noWait()
        .execute();
    });
    expect([held, await waiting]).toEqual(['done', 'done']);
  });

  test('an item its words refer to that somebody is changing is busy, not gone: the use is refused and sent again', async () => {
    const place = await aPlace('busy-reference');
    const template = await aTemplate(place, 'Sürüm');
    const target = place.itemOf[place.otherProjectId] ?? '';
    expect(
      await written(
        place,
        async (transaction, context) =>
          await updateItemTemplate(
            transaction,
            nextClock(),
            context,
            permissions,
            place.projectId,
            template.id,
            {
              expectedUpdatedAt: template.updatedAt,
              definition: {
                ...place.definition,
                items: place.definition.items.map((item) => ({
                  ...item,
                  body: `[O-1](purlay:item/${target})`,
                })),
              },
            },
          ),
      ),
    ).toBe('done');
    const id = anId();
    let answer = '';
    await written(
      place,
      async (transaction) =>
        await transaction
          .selectFrom('work_items')
          .select('id')
          .where('id', '=', target)
          .forUpdate()
          .execute(),
      async () => {
        answer = await written(place, use(place, template, id));
      },
    );
    expect(answer).toBe('REFERENCED_ITEM_BUSY');
    expect(await itemsUnder(place, id)).toBe(0);
    expect(await written(place, use(place, template, id))).toBe('done');
  });
});
