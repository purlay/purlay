/**
 * A project's settings changed while it is archived (D-371, #2771): the routes look at the mark before a write holds the project's
 * row, so a change that then waited behind an archiving reads the mark again under the row and is refused, with nothing written.
 * Every write of the labels, the fields and their options, the saved views, the types and the statuses is asked here; the item
 * templates' are in `item-templates.concurrency.integration.test.ts`. On a cloned database, because commit order is the behaviour
 * under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, type ProjectDetail } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork, somebodyWaits } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { definitionsOfProject } from '../field-definitions';
import {
  createField,
  createOption,
  deleteField,
  deleteOption,
  reorderFields,
  reorderOptions,
  updateField,
  updateOption,
} from '../fields';
import { createLabel, deleteLabel, labelsOfProject, reorderLabels, updateLabel } from '../labels';
import { projectsModule } from '../module';
import {
  createProject,
  projectDetail,
  replaceProjectStatuses,
  replaceProjectTypes,
  updateProject,
} from '../projects';
import {
  createSavedView,
  deleteSavedView,
  duplicateSavedView,
  projectViews,
  putViewDefault,
  reorderSavedViews,
  shareSavedView,
  unshareSavedView,
  updateSavedView,
} from '../saved-views';
import type { ProjectsTx } from '../schema';

/** Nobody here needs telling: a sink that answers every ask with nothing written. */
const quiet: NotificationSink = {
  notify: () => Promise.resolve(undefined),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};
const permissions = permissionTable(projectsModule.manifest.permissions);
const clock = fixedClock(NOW);
let tick = 0;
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
  readonly project: ProjectDetail;
}

type Write = (transaction: ProjectsTx, context: WorkspaceContext) => Promise<unknown>;

const inOne = async <Answer>(
  { userId, workspaceId }: Pick<Place, 'userId' | 'workspaceId'>,
  work: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> =>
  await atomicallyOn(cloned.db)(
    async (transaction) =>
      await work(transaction, await memberAtWork(transaction, userId, workspaceId)),
  );

/** An owner's workspace with a project of the simple list. */
const aPlace = async (name: string): Promise<Place> => {
  const { userId } = await aUserRow(cloned.db, name);
  const { id: workspaceId } = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'owner' })
    .execute();
  const project = await inOne(
    { userId, workspaceId },
    async (transaction, context) =>
      await createProject(transaction, clock, context, {
        templateId: 'simple-list',
        name: 'Rafa kalkan',
      }),
  );
  return { userId, workspaceId, project };
};

const marked =
  (place: Place, archived: boolean): Write =>
  async (transaction, context) =>
    await updateProject(transaction, clock, context, permissions, quiet, place.project.id, {
      archived,
    });

/** What a write that asked while an archiving held the project answers once the archiving has committed; then the project is restored. */
const behindAnArchiving = async (place: Place, late: Write): Promise<string> => {
  let answer: Promise<string> | undefined;
  await inOne(place, async (transaction, context) => {
    await marked(place, true)(transaction, context);
    answer = inOne(place, late).then(
      () => 'written',
      (error: unknown) => (error instanceof AppError ? error.body.code : String(error)),
    );
    await somebodyWaits(cloned.db);
  });
  const said = (await answer) ?? 'never asked';
  await inOne(place, marked(place, false));
  return said;
};

/** Everything these writes change of the project, as the reads answer it. */
const settingsOf = async (place: Place): Promise<unknown> =>
  await inOne(place, async (transaction, context) => {
    const { types, statuses } = await projectDetail(transaction, context, place.project.id);
    return {
      types,
      statuses,
      labels: await labelsOfProject(transaction, place.project.id),
      fields: await definitionsOfProject(transaction, place.workspaceId, place.project.id),
      views: await projectViews(transaction, context, place.project.id),
    };
  });

/** Every one of these writes is refused behind an archiving, and the project keeps what it held. */
const expectRefused = async (
  place: Place,
  writes: Readonly<Record<string, Write>>,
): Promise<void> => {
  const before = await settingsOf(place);
  const said: Record<string, string> = {};
  for (const [name, late] of Object.entries(writes))
    said[name] = await behindAnArchiving(place, late);
  expect(said).toEqual(
    Object.fromEntries(Object.keys(writes).map((name) => [name, 'PROJECT_ARCHIVED'])),
  );
  expect(await settingsOf(place)).toEqual(before);
};

describe('integration: a project’s settings changed behind its archiving (D-371)', () => {
  test('its labels', async () => {
    const place = await aPlace('sblabel');
    const id = place.project.id;
    const labelled = async (name: string): Promise<string> =>
      await inOne(
        place,
        async (transaction, context) =>
          (await createLabel(transaction, clock, context, id, { id: anId(), name })).label.id,
      );
    const one = await labelled('Bir');
    const two = await labelled('İki');
    await expectRefused(place, {
      order: async (transaction, context) =>
        await reorderLabels(transaction, context, permissions, id, { ids: [two, one] }),
      make: async (transaction, context) =>
        await createLabel(transaction, clock, context, id, { id: anId(), name: 'Geç' }),
      change: async (transaction, context) =>
        await updateLabel(transaction, clock, context, permissions, id, one, { name: 'Yeni' }),
      delete: async (transaction, context) => {
        await deleteLabel(transaction, clock, context, permissions, id, one);
      },
    });
  }, 60_000);

  test('its fields and their options', async () => {
    const place = await aPlace('sbfield');
    const id = place.project.id;
    const [field, other, option, second] = [anId(), anId(), anId(), anId()];
    await inOne(place, async (transaction, context) => {
      await createField(transaction, clock, context, permissions, id, {
        id: field,
        name: 'Kanal',
        kind: 'select',
        options: [
          { id: option, name: 'Bir' },
          { id: second, name: 'İki' },
        ],
      });
      await createField(transaction, clock, context, permissions, id, {
        id: other,
        name: 'Not',
        kind: 'text',
      });
    });
    await expectRefused(place, {
      order: async (transaction, context) =>
        await reorderFields(transaction, context, permissions, id, { ids: [other, field] }),
      make: async (transaction, context) =>
        await createField(transaction, clock, context, permissions, id, {
          id: anId(),
          name: 'Geç',
          kind: 'text',
        }),
      change: async (transaction, context) =>
        await updateField(transaction, clock, context, permissions, id, field, { name: 'Yeni' }),
      'order the options': async (transaction, context) =>
        await reorderOptions(transaction, context, permissions, id, field, {
          ids: [second, option],
        }),
      'make an option': async (transaction, context) =>
        await createOption(transaction, clock, context, permissions, id, field, {
          id: anId(),
          name: 'Geç',
        }),
      'change an option': async (transaction, context) =>
        await updateOption(transaction, clock, context, permissions, id, field, option, {
          name: 'Yeni',
        }),
      'delete an option': async (transaction, context) => {
        await deleteOption(transaction, clock, context, permissions, id, field, option);
      },
      delete: async (transaction, context) => {
        await deleteField(transaction, clock, context, permissions, id, field);
      },
    });
  }, 60_000);

  test('its saved views and the view it opens on', async () => {
    const place = await aPlace('sbview');
    const id = place.project.id;
    const viewed = async (name: string, visibility: 'personal' | 'shared'): Promise<string> =>
      await inOne(
        place,
        async (transaction, context) =>
          (
            await createSavedView(transaction, clock, context, id, {
              id: anId(),
              name,
              kind: 'list',
              visibility,
              definition: { v: 1 },
            })
          ).view.id,
      );
    const mine = await viewed('Benim', 'personal');
    const shared = await viewed('Ortak', 'shared');
    const next = await viewed('Öteki', 'shared');
    await expectRefused(place, {
      order: async (transaction, context) =>
        await reorderSavedViews(transaction, context, permissions, id, {
          visibility: 'shared',
          ids: [next, shared],
        }),
      make: async (transaction, context) =>
        await createSavedView(transaction, clock, context, id, {
          id: anId(),
          name: 'Geç',
          kind: 'list',
          visibility: 'shared',
          definition: { v: 1 },
        }),
      copy: async (transaction, context) =>
        await duplicateSavedView(transaction, clock, context, id, shared, {
          id: anId(),
          name: 'Geç',
        }),
      change: async (transaction, context) =>
        await updateSavedView(transaction, clock, context, permissions, id, mine, { name: 'Yeni' }),
      share: async (transaction, context) =>
        await shareSavedView(transaction, clock, context, id, mine),
      'make personal': async (transaction, context) =>
        await unshareSavedView(transaction, clock, context, id, shared),
      'open on': async (transaction, context) =>
        await putViewDefault(transaction, clock, context, permissions, id, {
          scope: 'project',
          viewId: next,
        }),
      delete: async (transaction, context) => {
        await deleteSavedView(transaction, clock, context, permissions, id, next);
      },
    });
  }, 60_000);

  test('its types and its statuses', async () => {
    const place = await aPlace('sbshape');
    const { id, types, statuses } = place.project;
    await expectRefused(place, {
      types: async (transaction, context) =>
        await replaceProjectTypes(transaction, clock, context, id, {
          types: types.map((type) => ({ ...type, name: `${type.name} geç` })),
        }),
      statuses: async (transaction, context) =>
        await replaceProjectStatuses(transaction, clock, context, id, {
          statuses: statuses.map((status) => ({ ...status, name: `${status.name} geç` })),
        }),
      // Said to be archived even where nothing would change: the answer is of the project's state, not of the list.
      'types as they are': async (transaction, context) =>
        await replaceProjectTypes(transaction, clock, context, id, { types: [...types] }),
    });
  }, 60_000);

  test('its own words and dates', async () => {
    const place = await aPlace('sbwords');
    await expectRefused(place, {
      rename: async (transaction, context) =>
        await updateProject(transaction, clock, context, permissions, quiet, place.project.id, {
          name: 'Geç',
        }),
    });
  }, 60_000);
});
