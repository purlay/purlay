/**
 * Items made from a template through HTTP (D-516): the item with what is under it as the project stands now, what the person chose in
 * the template's place, what is gone left out and said, the same request sent again, and all of it or none.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  ITEM_REFERENCES_PER_TEXT_MAX,
  RANK_LENGTH_MAX,
  WORK_ITEMS_PER_PROJECT_MAX,
  addDays,
  dayInZone,
  messageIdAt,
  writeCostOfItems,
  type ItemTemplate,
  type ItemTemplateNode,
  type MadeFromItemTemplate,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { AUTH_BUDGET, COSTLY_READ_BUDGET } from '../../../ingress/http/rate-limit';
import { NOW, testDependencies } from '../../../testing/doubles';
import { inProcessBackplane, type Backplane } from '../../../realtime/bus';
import { withoutRequest } from '../../../platform/logging';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import {
  aMakeWorld,
  anId,
  makeClock,
  makePermissions,
  realInbox,
  type MakeWorld,
} from '../../../testing/make-world';
import { countStatements } from '../../../testing/statement-counter';
import { makeFromItemTemplate } from '../item-template-use';
import { anItem, code, deleted, person, statusId, typeId } from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const TODAY = dayInZone('UTC', NOW);

const templatesOf = (world: MakeWorld): string => `/projects/${world.project.id}/item-templates`;

const aNode = (
  world: MakeWorld,
  key: string,
  given: Partial<ItemTemplateNode> = {},
): ItemTemplateNode => ({
  key,
  title: `Adım ${key}`,
  typeId: typeId(world.project, false),
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  labelIds: [],
  fieldValues: {},
  ...given,
});

/** A template of these items, made of an item as every template is, and then changed. */
const aTemplate = async (
  world: MakeWorld,
  items: readonly ItemTemplateNode[],
  contains = false,
): Promise<ItemTemplate> => {
  const source = await anItem(world, 'Kaynak');
  const id = anId();
  const kept = await world.call('lena', 'POST', templatesOf(world), {
    id,
    name: `Şablon ${id}`,
    fromItemId: source.id,
  });
  expect(code(kept)).toEqual([201, undefined]);
  const changed = await world.call('lena', 'PATCH', `${templatesOf(world)}/${id}`, {
    expectedUpdatedAt: (kept.body as ItemTemplate).updatedAt,
    definition: { v: 1, contains, items },
  });
  expect(code(changed)).toEqual([200, undefined]);
  return changed.body as ItemTemplate;
};

const use = async (
  world: MakeWorld,
  template: Pick<ItemTemplate, 'id'>,
  given: Record<string, unknown> = {},
  who = 'bob',
): ReturnType<MakeWorld['call']> =>
  await world.call(who, 'POST', `${templatesOf(world)}/${template.id}/items`, {
    id: anId(),
    ...given,
  });

const used = async (
  world: MakeWorld,
  template: Pick<ItemTemplate, 'id'>,
  given: Record<string, unknown> = {},
  who = 'bob',
): Promise<
  { readonly items: readonly [WorkItem, ...WorkItem[]] } & Pick<MadeFromItemTemplate, 'left'>
> => {
  const answer = await use(world, template, given, who);
  expect(code(answer)).toEqual([201, undefined]);
  const { items, left } = answer.body as MadeFromItemTemplate;
  const [first, ...rest] = items;
  if (first === undefined) throw new Error('a use makes at least one item');
  return { items: [first, ...rest], left };
};

/** The code of a refusal and the first field it names. */
const refusal = (answer: Awaited<ReturnType<MakeWorld['call']>>): readonly unknown[] => [
  ...(code(answer) as readonly unknown[]),
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } }).error?.details
      ?.fields ?? {},
  )[0],
];

/** What a refusal says of each field. */
const fieldsOf = (answer: Awaited<ReturnType<MakeWorld['call']>>): unknown =>
  (answer.body as { error?: { details?: { fields?: unknown } } }).error?.details?.fields;

const itemsIn = async (db: Executor, world: MakeWorld): Promise<number> => {
  const { rows } = await sql<{ count: number }>`select count(*)::int as count from work_items
    where workspace_id = ${world.workspaceId}`.execute(db);
  return rows[0]?.count ?? -1;
};

const whole = async (
  world: MakeWorld,
  id: string,
): Promise<{ readonly labelIds: readonly string[]; readonly fieldValues: unknown }> =>
  (await world.call('bob', 'GET', `/work-items/${id}`)).body as {
    readonly labelIds: readonly string[];
    readonly fieldValues: unknown;
  };

describe('integration: items made from a template', () => {
  test('the item and what is under it, on three levels, with all a template keeps, its days counted from today', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const mel = person(world, 'mel').userId;
      const review = await world.call('oz', 'POST', `/projects/${world.project.id}/fields`, {
        id: anId(),
        name: 'Gözden geçirme',
        kind: 'date',
      });
      expect(review.status).toBe(201);
      const day = Object.values(review.body as Record<string, unknown>).find(
        (value) => typeof value === 'string' && value.length === 36,
      ) as string;
      const template = await aTemplate(world, [
        aNode(world, 'a', {
          title: 'Sürüm çıkar',
          priority: 'high',
          estimateMinutes: 90,
          body: '- [ ] İmzala',
          labelIds: [...world.labels],
          fieldValues: {
            [world.fields.text]: 'ığüşöç',
            [world.fields.person]: mel,
            [world.fields.choice]: [world.options[1]],
            [day]: 3,
          },
          assigneeId: mel,
          startOffsetDays: 0,
          dueOffsetDays: 14,
        }),
        aNode(world, 'b', { parentKey: 'a', statusId: statusId(world.project, 'open') }),
        aNode(world, 'c', { parentKey: 'b', dueOffsetDays: 1 }),
        aNode(world, 'd', { parentKey: 'a' }),
      ]);
      const id = anId();
      const { items, left } = await used(world, template, { id });
      const [root, second, third, fourth] = items;
      expect(left).toEqual([]);
      expect(root).toMatchObject({
        id,
        title: 'Sürüm çıkar',
        projectId: world.project.id,
        parentId: null,
        priority: 'high',
        estimateMinutes: 90,
        body: '- [ ] İmzala',
        bodyFormat: 'markdown',
        assigneeId: mel,
        startsOn: TODAY,
        dueOn: addDays(TODAY, 14),
        createdBy: person(world, 'bob').userId,
        state: 'open',
      });
      const { labelIds, fieldValues } = await whole(world, id);
      expect([...labelIds].toSorted()).toEqual([...world.labels].toSorted());
      expect(fieldValues).toEqual({
        [world.fields.text]: 'ığüşöç',
        [world.fields.person]: mel,
        [world.fields.choice]: [world.options[1]],
        [day]: addDays(TODAY, 3),
      });
      expect(items.map(({ title, parentId }) => [title, parentId])).toEqual([
        ['Sürüm çıkar', null],
        ['Adım b', id],
        ['Adım c', second?.id ?? ''],
        ['Adım d', id],
      ]);
      expect(third?.dueOn).toBe(addDays(TODAY, 1));
      expect(fourth?.dueOn).toBeNull();
    });
  });

  test('today is the workspace’s own day, not the server’s', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [aNode(world, 'a', { startOffsetDays: 0 })]);
      const days = new Set<string>();
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        await sql`update workspaces set time_zone = ${zone} where id = ${world.workspaceId}`.execute(
          db,
        );
        const { items } = await used(world, template);
        expect(items[0].startsOn).toBe(dayInZone(zone, NOW));
        days.add(String(items[0].startsOn));
      }
      // A day and an hour apart: never one day.
      expect(days.size).toBe(2);
    });
  });

  test('what the person chose is in the template’s place, null is none, and the rest stays the template’s', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const [bob, mel] = [person(world, 'bob').userId, person(world, 'mel').userId];
      const template = await aTemplate(world, [
        aNode(world, 'a', {
          body: 'şablonun',
          priority: 'low',
          assigneeId: mel,
          startOffsetDays: 1,
          dueOffsetDays: 2,
          estimateMinutes: 30,
        }),
        aNode(world, 'b', { parentKey: 'a', assigneeId: mel }),
      ]);
      const above = await anItem(world, 'Üst');
      const chosen = {
        title: 'Benim adım',
        body: 'düz *metin*',
        priority: 'urgent',
        assigneeId: bob,
        parentId: above.id,
        startsOn: null,
        dueOn: '2030-01-02',
      };
      const { items } = await used(world, template, chosen);
      expect(items[0]).toMatchObject({ ...chosen, bodyFormat: 'plain', estimateMinutes: 30 });
      expect(items[1]).toMatchObject({ title: 'Adım b', assigneeId: mel, parentId: items[0].id });
      const { items: nobodys } = await used(world, template, { assigneeId: null, dueOn: null });
      expect(nobodys[0]).toMatchObject({
        assigneeId: null,
        dueOn: null,
        startsOn: addDays(TODAY, 1),
        body: 'şablonun',
        bodyFormat: 'markdown',
      });
    });
  });

  test('a choice is held to a make’s rules, and nothing is made', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a', { dueOffsetDays: 1 }),
        aNode(world, 'b', { parentKey: 'a' }),
        aNode(world, 'c', { parentKey: 'b' }),
      ]);
      const before = await itemsIn(db, world);
      const above = await anItem(world, 'Üst');
      const gone = anId();
      for (const [given, field] of [
        [{ typeId: gone }, 'typeId'],
        [{ statusId: gone }, 'statusId'],
        [{ parentId: gone }, 'parentId'],
        [{ assigneeId: person(world, 'stranger').userId }, 'assigneeId'],
        [{ startsOn: addDays(TODAY, 2) }, 'startsOn'],
        [{ bodyFormat: 'markdown' }, 'bodyFormat'],
        [{ body: `[X](purlay:item/${gone})`, bodyFormat: 'markdown' }, 'body'],
        [{ id: crypto.randomUUID() }, 'id'],
        [{ projectId: world.project.id }, 'projectId'],
      ] as const)
        expect(refusal(await use(world, template, given))).toEqual([
          400,
          'VALIDATION_FAILED',
          field,
        ]);
      // Its own levels are three: under another there is no room for the last.
      expect(code(await use(world, template, { parentId: above.id }))).toEqual([
        409,
        'DEPTH_LIMIT',
      ]);
      expect(await itemsIn(db, world)).toBe(before + 1);
    });
  });
});

describe('integration: a template that names what is gone', () => {
  test('a type, a status, a label, a field, an option and a person: each is left out and said, and the items are made', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const mel = person(world, 'mel').userId;
      const template = await aTemplate(world, [
        aNode(world, 'a', {
          labelIds: [...world.labels],
          fieldValues: {
            [world.fields.text]: 'gider',
            [world.fields.person]: mel,
            [world.fields.choice]: [...world.options],
          },
          assigneeId: mel,
        }),
        aNode(world, 'b', { parentKey: 'a', assigneeId: mel }),
      ]);
      const gone = anId();
      // A type and a status no item uses can be removed; here the template is made to name ones that never were.
      await sql`update project_item_templates
        set definition = jsonb_set(jsonb_set(definition, '{items,0,typeId}', to_jsonb(${gone}::text)),
                                   '{items,1,statusId}', to_jsonb(${gone}::text))
        where id = ${template.id}`.execute(db);
      const parts = `/projects/${world.project.id}`;
      for (const path of [
        `${parts}/labels/${world.labels[0]}`,
        `${parts}/fields/${world.fields.text}`,
        `${parts}/fields/${world.fields.choice}/options/${world.options[0]}`,
      ])
        expect((await world.call('lena', 'DELETE', path)).status).toBeLessThan(300);
      expect((await world.call('oz', 'DELETE', `/members/${mel}`)).status).toBeLessThan(300);

      const { items, left } = await used(world, template);
      expect(left).toEqual([
        { kind: 'type', count: 1 },
        { kind: 'status', count: 1 },
        { kind: 'label', count: 1 },
        { kind: 'field', count: 1 },
        { kind: 'option', count: 1 },
        { kind: 'person', count: 3 },
      ]);
      expect(
        items.map(({ typeId: type, statusId: status, assigneeId }) => [type, status, assigneeId]),
      ).toEqual(
        items.map(() => [typeId(world.project, false), statusId(world.project, 'open'), null]),
      );
      expect(await whole(world, items[0].id)).toMatchObject({
        labelIds: [world.labels[1]],
        fieldValues: { [world.fields.choice]: [world.options[1]] },
      });

      // What the person chose in their place is not missed.
      const chosen = await used(world, template, {
        typeId: typeId(world.project, false),
        assigneeId: null,
      });
      expect(chosen.left).toEqual([
        { kind: 'status', count: 1 },
        { kind: 'label', count: 1 },
        { kind: 'field', count: 1 },
        { kind: 'option', count: 1 },
        { kind: 'person', count: 2 },
      ]);
    });
  });

  test('a status chosen in the place of one that is gone is not missed', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [aNode(world, 'a')]);
      await sql`update project_item_templates
        set definition = jsonb_set(definition, '{items,0,statusId}', to_jsonb(${anId()}::text))
        where id = ${template.id}`.execute(db);
      expect((await used(world, template)).left).toEqual([{ kind: 'status', count: 1 }]);
      const chosen = await used(world, template, { statusId: statusId(world.project, 'done') });
      expect(chosen.left).toEqual([]);
      expect(chosen.items[0].statusId).toBe(statusId(world.project, 'done'));
    });
  });

  test('more references than a text may have are refused as a make refuses them: at a save, at a change and at a use', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const targets: WorkItem[] = [];
      for (let at = 0; at <= ITEM_REFERENCES_PER_TEXT_MAX; at += 1)
        targets.push(await anItem(world, `Hedef ${String(at)}`));
      const words = (items: readonly WorkItem[]): string =>
        items.map(({ id }) => `[A-1](purlay:item/${id})`).join(' ');
      const [most, tooMany] = [words(targets.slice(1)), words(targets)];
      const plain = await world.call('bob', 'POST', '/work-items', {
        title: 'Elle',
        body: tooMany,
        bodyFormat: 'markdown',
      });
      const inWords = (field: string): unknown => ({
        [field]: `Refer to at most ${String(ITEM_REFERENCES_PER_TEXT_MAX)} items.`,
      });
      expect([plain.status, fieldsOf(plain)]).toEqual([400, inWords('body')]);

      const template = await aTemplate(world, [
        aNode(world, 'a', { body: most }),
        aNode(world, 'b', { parentKey: 'a', body: most }),
      ]);
      const { items } = await used(world, template);
      const { rows } = await sql<{ count: number }>`select count(*)::int as count
        from work_item_references where source_item_id in (${sql.join(items.map(({ id }) => id))})`.execute(
        db,
      );
      expect(rows[0]?.count).toBe(2 * ITEM_REFERENCES_PER_TEXT_MAX);

      // One more, by the person who uses it; one of the template's being gone by then makes no room for it.
      await deleted(world, targets[5] ?? { id: '' });
      const over = await use(world, template, { body: tooMany, bodyFormat: 'markdown' });
      expect([over.status, fieldsOf(over)]).toEqual([400, inWords('body')]);

      // One more in an item under it: no save takes it, from a definition or from an item that holds it already.
      const path = `${templatesOf(world)}/${template.id}`;
      const definition = {
        ...template.definition,
        items: template.definition.items.map((item, at) =>
          at === 0 ? item : { ...item, body: tooMany },
        ),
      };
      const changed = await world.call('lena', 'PATCH', path, {
        expectedUpdatedAt: template.updatedAt,
        definition,
      });
      expect([changed.status, fieldsOf(changed)]).toEqual([400, inWords('definition')]);
      const heavy = await anItem(world, 'Dolu');
      await sql`update work_items set body = ${tooMany}, body_format = 'markdown'
        where id = ${heavy.id}`.execute(db);
      const saved = await world.call('lena', 'POST', templatesOf(world), {
        id: anId(),
        name: 'Dolu',
        fromItemId: heavy.id,
      });
      expect([saved.status, fieldsOf(saved)]).toEqual([400, inWords('fromItemId')]);

      // And one that holds it all the same makes nothing, rather than items that lost what they refer to.
      await sql`update project_item_templates
        set definition = jsonb_set(definition, '{items,1,body}', to_jsonb(${tooMany}::text))
        where id = ${template.id}`.execute(db);
      const count = await itemsIn(db, world);
      const stored = await use(world, template);
      expect([stored.status, fieldsOf(stored)]).toEqual([400, inWords('body')]);
      expect(await itemsIn(db, world)).toBe(count);
    });
  });

  test('a reference to an item deleted since stays in the words and refers to nothing; one still there refers', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const [gone, there] = [await anItem(world, 'Gidecek'), await anItem(world, 'Kalacak')];
      const words = `[A-1](purlay:item/${gone.id}) [A-2](purlay:item/${there.id})`;
      const template = await aTemplate(world, [
        aNode(world, 'a', { body: words }),
        aNode(world, 'b', { parentKey: 'a', body: words }),
      ]);
      await deleted(world, gone);
      const edited = `${words} ve bir söz daha`;
      const { items } = await used(world, template, { body: edited, bodyFormat: 'markdown' });
      expect(items.map(({ body }) => body)).toEqual([edited, words]);
      const { rows } = await sql<{ target: string }>`
        select target_id as target from work_item_references
        where source_item_id in (${sql.join(items.map(({ id }) => id))})`.execute(db);
      expect(rows.map(({ target }) => target)).toEqual([there.id, there.id]);
    });
  });

  test('a project with no type of the kind refuses it on the type; a type chosen mends it', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(
        world,
        [
          aNode(world, 'a', { typeId: typeId(world.project, true) }),
          aNode(world, 'b', { parentKey: 'a' }),
        ],
        true,
      );
      await sql`update project_types set contains = false where project_id = ${world.project.id}`.execute(
        db,
      );
      expect(refusal(await use(world, template, {}, 'lena'))).toEqual([
        400,
        'VALIDATION_FAILED',
        'typeId',
      ]);
      const { items } = await used(world, template, { typeId: typeId(world.project, false) });
      expect(items).toHaveLength(2);
    });
  });
});

describe('integration: who uses a template, and how often', () => {
  test('any member; one that holds others is the lead’s; a guest, an archived project and a stranger’s are refused', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const plain = await aTemplate(world, [aNode(world, 'a')]);
      const epic = await aTemplate(
        world,
        [aNode(world, 'a', { typeId: typeId(world.project, true) })],
        true,
      );
      const before = await itemsIn(db, world);
      expect(code(await use(world, plain, {}, 'gul'))).toEqual([403, 'FORBIDDEN']);
      expect(code(await use(world, plain, {}, 'stranger'))).toEqual([404, 'WORKSPACE_NOT_FOUND']);
      expect(code(await use(world, epic, {}, 'bob'))).toEqual([403, 'FORBIDDEN']);
      expect(code(await use(world, { id: anId() }))).toEqual([404, 'ITEM_TEMPLATE_NOT_FOUND']);
      expect(code(await use(world, { id: 'bir-sey' }))).toEqual([404, 'ITEM_TEMPLATE_NOT_FOUND']);
      expect(await itemsIn(db, world)).toBe(before);
      expect((await used(world, epic, {}, 'lena')).items).toHaveLength(1);
      await sql`update projects set archived_at = now() where id = ${world.project.id}`.execute(db);
      expect(code(await use(world, plain))).toEqual([409, 'PROJECT_ARCHIVED']);
    });
  });

  test('the same request again answers what it made, though the template is gone; another’s id is refused', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a'),
        aNode(world, 'b', { parentKey: 'a' }),
        aNode(world, 'c', { parentKey: 'b' }),
      ]);
      const id = anId();
      const first = await used(world, template, { id });
      const count = await itemsIn(db, world);
      const again = await use(world, template, { id });
      expect(again.status).toBe(200);
      expect(again.body).toEqual({ items: first.items, left: [] });
      expect(await itemsIn(db, world)).toBe(count);
      // Another person's, and one in the trash.
      expect(code(await use(world, template, { id }, 'mel'))).toEqual([409, 'WORK_ITEM_ID_REUSED']);
      await world.call('lena', 'DELETE', `${templatesOf(world)}/${template.id}`);
      expect((await use(world, template, { id })).status).toBe(200);
      const other = await aTemplate(world, [aNode(world, 'a')]);
      expect(code(await use(world, other, { id }))).toEqual([409, 'WORK_ITEM_ID_REUSED']);
      await deleted(world, { id });
      expect(code(await use(world, other, { id }))).toEqual([409, 'WORK_ITEM_ID_REUSED']);
      // One of another workspace is met by the write, and says no more.
      const elsewhere = anId();
      await sql`with w as (insert into workspaces (name, slug) values ('Öteki', ${`o-${elsewhere}`}) returning id)
        insert into work_items (id, workspace_id, title) select ${elsewhere}::uuid, id, 'Onların' from w`.execute(
        db,
      );
      expect(code(await use(world, other, { id: elsewhere }))).toEqual([
        409,
        'WORK_ITEM_ID_REUSED',
      ]);
    });
  });

  test('an id that is another item’s gets one answer whatever holds it, with a good request and with a wrong one', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [aNode(world, 'a')]);
      const [mels, trashed] = [
        await anItem(world, 'Melin', {}, 'mel'),
        await anItem(world, 'Atılan', {}, 'mel'),
      ];
      await deleted(world, trashed);
      // The same person's own, made by hand with one under it in this very project: no use made it.
      const own = await anItem(world, 'Elle', {}, 'bob');
      await anItem(world, 'Elle, altında', { parentId: own.id }, 'bob');
      const loose = await world.call('bob', 'POST', '/work-items', { title: 'Projesiz' });
      expect(loose.status).toBe(201);
      const elsewhere = anId();
      await sql`with w as (insert into workspaces (name, slug) values ('Öteki', ${`o-${elsewhere}`}) returning id)
        insert into work_items (id, workspace_id, title) select ${elsewhere}::uuid, id, 'Onların' from w`.execute(
        db,
      );
      const before = await itemsIn(db, world);
      const ids = [mels.id, own.id, trashed.id, (loose.body as WorkItem).id, elsewhere];
      const answers = async (
        to: Pick<ItemTemplate, 'id'>,
        given: Record<string, unknown>,
      ): Promise<readonly unknown[]> =>
        await Promise.all(
          ids.map(async (id) => {
            const { status, body } = await use(world, to, { id, ...given });
            return JSON.stringify([status, body]);
          }),
        );
      const taken = await answers(template, {});
      expect(taken[0]).toContain('WORK_ITEM_ID_REUSED');
      const wrong = await answers(template, { statusId: anId() });
      expect(wrong[0]).toContain('VALIDATION_FAILED');
      const lost = await answers({ id: anId() }, {});
      expect(lost[0]).toContain('ITEM_TEMPLATE_NOT_FOUND');
      for (const same of [taken, wrong, lost]) expect(new Set(same).size).toBe(1);
      expect(await itemsIn(db, world)).toBe(before);
    });
  });

  test('a repeat answers the items as they are now, and only to who may still read them', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a'),
        aNode(world, 'b', { parentKey: 'a' }),
        aNode(world, 'c', { parentKey: 'a' }),
      ]);
      const id = anId();
      const { items } = await used(world, template, { id });
      await world.call('bob', 'PATCH', `/work-items/${id}`, { title: 'Yeni adı' });
      await deleted(world, { id: items[1]?.id ?? '' });
      // One somebody put under it by hand since is none of what the use made.
      await anItem(world, 'Sonradan', { parentId: id }, 'bob');
      const again = await use(world, template, { id });
      expect(again.status).toBe(200);
      expect((again.body as MadeFromItemTemplate).items.map(({ title }) => title)).toEqual([
        'Yeni adı',
        'Adım c',
      ]);
      const bob = person(world, 'bob').userId;
      await sql`update workspace_members set access_kind = 'guest', guest_since = now(), guest_modules = '{projects}'
        where workspace_id = ${world.workspaceId} and user_id = ${bob}`.execute(db);
      expect(code(await use(world, template, { id }))).toEqual([403, 'FORBIDDEN']);
      await sql`delete from workspace_members
        where workspace_id = ${world.workspaceId} and user_id = ${bob}`.execute(db);
      expect(code(await use(world, template, { id }))).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    });
  });

  test('a full project and a hard limit refuse all of it, in a make’s words', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a'),
        aNode(world, 'b', { parentKey: 'a' }),
        aNode(world, 'c', { parentKey: 'a' }),
      ]);
      const open = statusId(world.project, 'open');
      const before = await itemsIn(db, world);
      await sql`update project_statuses set wip_limit = ${before + 2}, wip_mode = 'hard' where id = ${open}`.execute(
        db,
      );
      expect(code(await use(world, template))).toEqual([409, 'WIP_LIMIT_REACHED']);
      await sql`update project_statuses set wip_limit = null, wip_mode = 'soft' where id = ${open}`.execute(
        db,
      );
      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
        select uuidv7(), ${world.workspaceId}, 'dolgu', ${world.project.id}, ${typeId(world.project, false)},
               ${open}, 100 + n, lpad(to_hex(n), 4, '0') || 'V'
        from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - before - 2}::int) as n`.execute(db);
      const full = await itemsIn(db, world);
      expect(code(await use(world, template))).toEqual([409, 'PROJECT_ITEMS_LIMIT']);
      expect(await itemsIn(db, world)).toBe(full);
    });
  });

  test('whoever is given several of them is told once, of the first and how many more', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const [bob, mel, lena] = ['bob', 'mel', 'lena'].map((name) => person(world, name).userId);
      const template = await aTemplate(world, [
        aNode(world, 'a', { assigneeId: String(bob) }),
        aNode(world, 'b', { parentKey: 'a', assigneeId: String(mel) }),
        aNode(world, 'c', { parentKey: 'a', assigneeId: String(mel) }),
        aNode(world, 'd', { parentKey: 'a', assigneeId: String(lena) }),
        aNode(world, 'e', { parentKey: 'a', assigneeId: String(mel) }),
      ]);
      const { items } = await used(world, template);
      const { rows } = await sql<{ who: string; subject: string; params: unknown }>`
        select user_id as who, subject_id as subject, params from inbox_entries
        where workspace_id = ${world.workspaceId} order by id`.execute(db);
      expect(rows).toEqual([
        { who: String(mel), subject: items[1]?.id ?? '', params: { title: 'Adım b', others: 2 } },
        { who: String(lena), subject: items[3]?.id ?? '', params: { title: 'Adım d' } },
      ]);
    });
  });

  test('whoever is given one is told in the tabs they have open, once it is made; a repeat tells nobody', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const mel = person(world, 'mel').userId;
      const template = await aTemplate(world, [aNode(world, 'a', { assigneeId: mel })]);
      const published: (readonly [string, string])[] = [];
      const inner = inProcessBackplane();
      const backplane: Backplane = {
        node: (deliver, log) => {
          const real = inner.node(deliver, log);
          return {
            ...real,
            publish: async (topic, frame): Promise<void> => {
              published.push([topic, frame.event]);
              await real.publish(topic, frame);
            },
          };
        },
      };
      const app = createApp(
        testDependencies({ database: db, clock: makeClock, composition, backplane }),
      );
      const id = anId();
      const send = async (): Promise<number> =>
        (
          await app.handle(
            new Request(
              `https://purlay.test${world.base}${templatesOf(world)}/${template.id}/items`,
              {
                method: 'POST',
                headers: {
                  cookie: person(world, 'bob').cookie,
                  'content-type': 'application/json',
                },
                body: JSON.stringify({ id }),
              },
            ),
          )
        ).status;
      expect(await send()).toBe(201);
      expect(published).toEqual([[`user:${mel}`, 'INBOX_UPDATED']]);
      expect(await send()).toBe(200);
      expect(published).toHaveLength(1);
    });
  });

  test('after an item whose place is at the length bound the others are renumbered and it lands last', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a'),
        aNode(world, 'b', { parentKey: 'a' }),
      ]);
      const last = await anItem(world, 'Sonuncu');
      await sql`update work_items set rank = ${'z'.repeat(RANK_LENGTH_MAX)} where id = ${last.id}`.execute(
        db,
      );
      const { items } = await used(world, template);
      const { rows } = await sql<{ id: string }>`select id from work_items
        where project_id = ${world.project.id} and parent_id is null order by rank desc limit 2`.execute(
        db,
      );
      expect(rows.map(({ id }) => id)).toEqual([items[0].id, last.id]);
    });
  });

  test('it costs as many writes as its items are worth; one the contract refuses costs one', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a'),
        ...Array.from({ length: 50 }, (_, at) =>
          aNode(world, `u${String(at)}`, { parentKey: 'a' }),
        ),
      ]);
      const cost = writeCostOfItems(51);
      expect(cost).toBeGreaterThan(1);
      const limited = createApp(
        testDependencies({
          database: db,
          clock: makeClock,
          composition,
          rateBudgets: {
            auth: AUTH_BUDGET,
            writes: { perSecond: 0.001, burst: 2 * cost },
            costlyReads: COSTLY_READ_BUDGET,
          },
        }),
      );
      const send = async (body: unknown): Promise<number> =>
        (
          await limited.handle(
            new Request(
              `https://purlay.test${world.base}${templatesOf(world)}/${template.id}/items`,
              {
                method: 'POST',
                headers: {
                  cookie: person(world, 'bob').cookie,
                  'content-type': 'application/json',
                },
                body: JSON.stringify(body),
              },
            ),
          )
        ).status;
      expect(await send({ id: anId() })).toBe(201);
      expect(await send({ wrong: true })).toBe(400);
      expect(await send({ id: anId() })).toBe(429);
    });
  });

  test('its statements, 41, do not grow with its items', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const of = async (under: number): Promise<ItemTemplate> =>
        await aTemplate(world, [
          aNode(world, 'a', { labelIds: [...world.labels] }),
          ...Array.from({ length: under }, (_, at) =>
            aNode(world, `u${String(at)}`, { parentKey: 'a', labelIds: [...world.labels] }),
          ),
        ]);
      const [few, many] = [await of(5), await of(50)];
      const costs: number[] = [];
      for (const template of [few, many]) {
        const { db: counted, count } = countStatements(db);
        await withoutRequest(async () => {
          await atomicallyOn(counted)(async (transaction) => {
            const context = await memberAtWork(
              transaction,
              person(world, 'bob').userId,
              world.workspaceId,
            );
            const before = count();
            await makeFromItemTemplate(
              transaction,
              makeClock,
              context,
              makePermissions,
              world.project.id,
              template.id,
              { id: anId() },
              realInbox,
            );
            costs.push(count() - before);
          });
        });
      }
      console.log(`a use of a template: ${JSON.stringify(costs)} statements`);
      expect(costs[0]).toBeLessThanOrEqual(41);
      expect(costs[1]).toBe(costs[0]);
    });
  });

  test('an id of a later time is refused, as the item would stand first for good; one of long ago is taken', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [aNode(world, 'a')]);
      const refused = await use(world, template, { id: 'ffffffff-ffff-7fff-bfff-ffffffffffff' });
      expect(refusal(refused)).toEqual([400, 'VALIDATION_FAILED', 'id']);
      await used(world, template, {
        id: messageIdAt(new Date(NOW.getTime() - 90 * 24 * 60 * 60 * 1000), 0),
      });
    });
  });

  test('the item’s own id is where its maker’s clock put it, and those under it follow in their order', async () => {
    await withRollback(async (db) => {
      const world = await aMakeWorld(db);
      const template = await aTemplate(world, [
        aNode(world, 'a'),
        ...Array.from({ length: 20 }, (_, at) =>
          aNode(world, `u${String(at)}`, { parentKey: 'a' }),
        ),
      ]);
      const id = messageIdAt(new Date(NOW.getTime() - 1_000), 0);
      const ids = (await used(world, template, { id })).items.map((item) => item.id);
      expect(ids[0]).toBe(id);
      expect(ids).toEqual(ids.toSorted());
    });
  });
});
