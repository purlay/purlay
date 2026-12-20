/**
 * A project's fields written at the same moment (D-457): every field write holds the project's row, so two makes of one name or
 * at the limit take turns and the second finds what the first committed; an item's value and its field's or option's delete, or
 * an item's value and its move to another project, end with nothing the database would refuse and never a 500 or a deadlock. On a
 * cloned database, because commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { FIELDS_PER_PROJECT_MAX, messageId, type CreateProjectFieldRequest } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createField, deleteField, deleteOption } from '../fields';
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
  (place: Place, input: CreateProjectFieldRequest) =>
  async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
    await createField(transaction, clock, context, permissions, place.projectId, input);

/** A field made and committed before a race; answers it with its options' ids. */
const aField = async (
  place: Place,
  input: CreateProjectFieldRequest,
): Promise<{ readonly id: string; readonly options: readonly string[] }> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, place.userId, place.workspaceId);
    const { value } = await createField(
      transaction,
      clock,
      context,
      permissions,
      place.projectId,
      input,
    );
    return {
      id: value.id,
      options: 'options' in value ? value.options.map((option) => option.id) : [],
    };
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

const fieldsOf = async (place: Place): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('project_fields')
      .select('name')
      .where('project_id', '=', place.projectId)
      .execute()
  ).map((row) => row.name);

/** What an item holds, single values and options ticked alike, by field. */
const heldBy = async (itemId: string): Promise<readonly string[]> => {
  const values = await cloned.db
    .selectFrom('work_item_field_values')
    .select('field_id')
    .where('work_item_id', '=', itemId)
    .execute();
  const choices = await cloned.db
    .selectFrom('work_item_field_choices')
    .select(['field_id', 'option_id'])
    .where('work_item_id', '=', itemId)
    .orderBy('position')
    .execute();
  return [
    ...values.map((row) => row.field_id),
    ...choices.map((row) => `${row.field_id}:${row.option_id}`),
  ];
};

describe('integration: fields written together (D-457)', () => {
  test('two makes of one name, in two spellings, make one field; the other is refused FIELD_NAME_TAKEN, never a 500', async () => {
    const place = await aPlace('fdname');
    const outcomes = await Promise.all([
      together(place, make(place, { id: anId(), name: 'İzmir', kind: 'text' }), 'made'),
      together(place, make(place, { id: anId(), name: 'IZMIR', kind: 'date' }), 'made'),
    ]);
    expect(outcomes.sort()).toEqual(['FIELD_NAME_TAKEN', 'made']);
    expect(await fieldsOf(place)).toHaveLength(1);
  }, 60_000);

  test('one of two makes at one below the limit is the last; the other is refused FIELDS_LIMIT', async () => {
    const place = await aPlace('fdcap');
    await cloned.db
      .insertInto('project_fields')
      .values(
        Array.from({ length: FIELDS_PER_PROJECT_MAX - 1 }, (_, at) => ({
          id: anId(),
          workspace_id: place.workspaceId,
          project_id: place.projectId,
          name: `e${String(at)}`,
          name_key: `e${String(at)}`,
          kind: 'text',
          position: at,
        })),
      )
      .execute();
    const outcomes = await Promise.all([
      together(place, make(place, { id: anId(), name: 'birinci', kind: 'text' }), 'made'),
      together(place, make(place, { id: anId(), name: 'ikinci', kind: 'text' }), 'made'),
    ]);
    expect(outcomes.sort()).toEqual(['FIELDS_LIMIT', 'made']);
    expect(await fieldsOf(place)).toHaveLength(FIELDS_PER_PROJECT_MAX);
  }, 60_000);

  test('a field or an option deleted while an item is given a value of it: the value lands and goes with the delete, or is refused; never a 500', async () => {
    for (const first of ['value', 'delete'] as const)
      for (const what of ['field', 'option'] as const) {
        const place = await aPlace(`fddel${first}${what}`);
        const doomed = await aField(place, {
          id: anId(),
          name: 'Gidecek',
          kind: 'multi_select',
          options: [
            { id: anId(), name: 'Bir' },
            { id: anId(), name: 'İki' },
          ],
        });
        const kept = await aField(place, { id: anId(), name: 'Kalacak', kind: 'text' });
        const [gone, stays] = doomed.options;
        const itemId = await anItem(place);
        const value = (): Promise<string> =>
          together(
            place,
            change(itemId, {
              fieldValues: { [kept.id]: 'Kalır', [doomed.id]: [stays ?? '', gone ?? ''] },
            }),
            'set',
          );
        const remove = (): Promise<string> =>
          together(
            place,
            async (transaction, context) => {
              if (what === 'field')
                await deleteField(
                  transaction,
                  clock,
                  context,
                  permissions,
                  place.projectId,
                  doomed.id,
                );
              else
                await deleteOption(
                  transaction,
                  clock,
                  context,
                  permissions,
                  place.projectId,
                  doomed.id,
                  gone ?? '',
                );
            },
            'deleted',
          );
        const outcomes =
          first === 'value'
            ? await staggered(value, remove)
            : (await staggered(remove, value)).toReversed();
        expect({ first, what, deleted: outcomes[1] }).toEqual({ first, what, deleted: 'deleted' });
        expect({
          first,
          what,
          ok: ['set', 'VALIDATION_FAILED'].includes(outcomes[0] ?? ''),
        }).toEqual({
          first,
          what,
          ok: true,
        });
        // Whatever the order, nothing deleted is held; what was kept is there only if the value landed.
        const landed = outcomes[0] === 'set';
        const expected = !landed
          ? []
          : what === 'field'
            ? [kept.id]
            : [kept.id, `${doomed.id}:${stays ?? ''}`];
        expect({ first, what, held: await heldBy(itemId) }).toEqual({
          first,
          what,
          held: expected,
        });
      }
  }, 60_000);

  test('an item moved to another project while it is given a value: one waits for the other, and it never keeps the first project’s values', async () => {
    const place = await aPlace('fdmove');
    const here = await aField(place, { id: anId(), name: 'Burada', kind: 'checkbox' });
    const itemId = await anItem(place);
    const outcomes = await Promise.all([
      together(place, change(itemId, { projectId: place.otherProjectId }), 'moved'),
      together(place, change(itemId, { fieldValues: { [here.id]: true } }), 'set'),
    ]);
    // And the other way round: set first, then moved while the setting holds the item.
    const second = await anItem(place);
    const reversed = await staggered(
      () => together(place, change(second, { fieldValues: { [here.id]: true } }), 'set'),
      () => together(place, change(second, { projectId: place.otherProjectId }), 'moved'),
    );
    expect(reversed).toEqual(['set', 'moved']);
    expect(await heldBy(second)).toEqual([]);
    expect(outcomes[0]).toBe('moved');
    // Set first, the move took it off; moved first, the setting named another project's field.
    expect(['set', 'VALIDATION_FAILED']).toContain(outcomes[1]);
    expect(await heldBy(itemId)).toEqual([]);
  }, 60_000);
});
