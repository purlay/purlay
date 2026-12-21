/**
 * An idea ships when the work it became has (D-450 §8, §14, plan PR 5): projects hears its own `projects.item-status-changed`,
 * and when every item the idea became is done, and every milestone above them, the idea gets its one `shipped` line and its
 * author, voters and followers are told. Not before: an epic's sub-items done and the epic open, or a task done under an open
 * milestone, ship nothing. Once: a fact delivered again, or a reopen and a second finish, writes no second line and tells nobody
 * again; the reopen takes the stage back by itself. A Hayır over the work never ships. Committed for real, on a database of its
 * own, since the delivery claims and marks the outbox's rows in transactions of its own.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  ideaStage,
  messageId,
  type ConvertedIdea,
  type Idea,
  type IdeaChange,
  type IdeaDetailAnswer,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { NOW, aMovableClock, testDependencies } from '../../../testing/doubles';
import { deliverPending } from '../../../testing/fact-delivery';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const clock = aMovableClock(NOW);
const anId = (): string => {
  clock.advance(1);
  return messageId(clock.now());
};

const call = async (
  method: string,
  path: string,
  who: SignedInUser,
  body?: unknown,
): Promise<{ readonly status: number; readonly body: unknown }> => {
  clock.advance(5);
  const app = createApp(testDependencies({ database: cloned.db, clock, composition }));
  const response = await app.handle(
    new Request(`https://purlay.test${path}`, {
      method,
      headers: {
        cookie: who.cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
};

/** Each change asked for, answered as it says. */
const ok = async (
  method: string,
  path: string,
  who: SignedInUser,
  body?: unknown,
): Promise<unknown> => {
  const answer = await call(method, path, who, body);
  expect({ method, path, ok: answer.status < 300 }).toEqual({ method, path, ok: true });
  return answer.body;
};

interface World {
  /** The owner decides and converts; Mel captured the idea, May voted for it, Ada (an admin) follows it. */
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  readonly mel: SignedInUser;
  readonly may: SignedInUser;
  readonly ideas: string;
  readonly items: string;
  readonly software: ProjectDetail;
}

const aWorld = async (name: string): Promise<World> => {
  const [oz, ada, mel, may] = await Promise.all(
    ['oz', 'ada', 'mel', 'may'].map(
      async (person) => await aSignedInUser(cloned.db, clock, `${name}-${person}`),
    ),
  );
  if (oz === undefined || ada === undefined || mel === undefined || may === undefined)
    throw new Error('four people');
  const { id: workspaceId } = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'Yayın', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspaceId, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspaceId, user_id: mel.userId, role: 'member' },
      { workspace_id: workspaceId, user_id: may.userId, role: 'member' },
    ])
    .execute();
  const software = (await ok('POST', `/api/workspaces/${workspaceId}/projects`, oz, {
    templateId: 'software-team',
    name: 'Yazılım',
  })) as ProjectDetail;
  return {
    oz,
    ada,
    mel,
    may,
    ideas: `/api/workspaces/${workspaceId}/ideas`,
    items: `/api/workspaces/${workspaceId}/work-items`,
    software,
  };
};

/** Mel's idea, voted by May, followed by Ada, decided Yap by the owner and converted into the software project by `converter`. */
const aConverted = async (
  world: World,
  title: string,
  shape: Record<string, unknown> = { shape: 'single' },
  converter: SignedInUser = world.oz,
): Promise<ConvertedIdea> => {
  const idea = (await ok('POST', world.ideas, world.mel, {
    id: anId(),
    title,
    detail: { kind: 'idea' },
    source: 'web',
  })) as Idea;
  await call('PUT', `${world.ideas}/${idea.id}/vote`, world.may);
  await call('PUT', `${world.ideas}/${idea.id}/follow`, world.ada);
  await ok('POST', `${world.ideas}/${idea.id}/decision`, world.oz, { value: 'do', basedOn: null });
  return (await ok('POST', `${world.ideas}/${idea.id}/convert`, converter, {
    id: anId(),
    projectId: world.software.id,
    ...shape,
  })) as ConvertedIdea;
};

const statusOf = (world: World, category: 'open' | 'done'): string => {
  const status = world.software.statuses.find((each) => each.category === category);
  if (status === undefined) throw new Error(`no ${category} status`);
  return status.id;
};

const moved = async (
  world: World,
  item: WorkItem | undefined,
  category: 'open' | 'done',
): Promise<void> => {
  if (item === undefined) throw new Error('no such item was made');
  await ok('PATCH', `${world.items}/${item.id}`, world.oz, { status: statusOf(world, category) });
  clock.advance(1_000);
  await deliverPending(cloned.db, composition, { clock });
};

const stageOf = async (world: World, ideaId: string): Promise<string> => {
  const { idea } = (await ok('GET', `${world.ideas}/${ideaId}`, world.mel)) as IdeaDetailAnswer;
  return ideaStage(idea, idea.works, idea.milestones);
};

const shippedLines = async (world: World, ideaId: string): Promise<readonly unknown[]> =>
  ((await ok('GET', `${world.ideas}/${ideaId}`, world.mel)) as IdeaDetailAnswer).events
    .filter((line) => line.kind === 'shipped')
    .map((line) => ({ actorId: line.actorId, workItemId: line.workItemId }));

const toldOf = async (ideaId: string): Promise<readonly string[]> =>
  (
    await sql<{ recipient: string }>`
      select user_id::text as recipient from inbox_entries
       where subject_type = 'idea' and subject_id = ${ideaId} and kind = 'idea_shipped'
       order by user_id`.execute(cloned.db)
  ).rows.map((row) => row.recipient);

/** Who the idea's `idea_shipped` notices say it, each once: `null` for a notice with no actor. */
const saidBy = async (ideaId: string): Promise<readonly (string | null)[]> =>
  (
    await sql<{ actor: string | null }>`
      select distinct actor_id::text as actor from inbox_entries
       where subject_type = 'idea' and subject_id = ${ideaId} and kind = 'idea_shipped'`.execute(
      cloned.db,
    )
  ).rows.map((row) => row.actor);

/** Every inbox entry about the idea, as it stands: one raised again would be newer or unread. */
const entriesOf = async (ideaId: string): Promise<readonly unknown[]> =>
  await cloned.db
    .selectFrom('inbox_entries')
    .select(['id', 'user_id', 'kind', 'created_at', 'read_at'])
    .where('subject_id', '=', ideaId)
    .orderBy('id')
    .execute();

const sorted = (people: readonly SignedInUser[]): readonly string[] =>
  people.map((person) => person.userId).sort();

describe('integration: an idea ships when its work has, once', () => {
  test('a single item done ships it: one line with no actor, its author, voter and follower told by its converter; again, and a reopen and a second finish, tell nobody again', async () => {
    const world = await aWorld('ship1');
    const made = await aConverted(world, 'Karanlık mod');
    const [item] = made.items;
    expect(await stageOf(world, made.idea.id)).toBe('planned');

    await moved(world, item, 'done');
    expect(await stageOf(world, made.idea.id)).toBe('shipped');
    expect(await shippedLines(world, made.idea.id)).toEqual([
      { actorId: null, workItemId: item?.id },
    ]);
    expect(await toldOf(made.idea.id)).toEqual(sorted([world.mel, world.may, world.ada]));
    // Said by the owner, who made the work, and not by nobody.
    expect(await saidBy(made.idea.id)).toEqual([world.oz.userId]);

    // Read by everyone told, so a notice raised again would be seen: an unread entry, or a newer one.
    await cloned.db
      .updateTable('inbox_entries')
      .set({ read_at: clock.now() })
      .where('subject_id', '=', made.idea.id)
      .execute();
    const entries = await entriesOf(made.idea.id);
    // Delivered again: nothing more.
    await deliverPending(cloned.db, composition, { clock });
    // Reopened: the stage goes back by itself, with no line and nobody told.
    await moved(world, item, 'open');
    expect(await stageOf(world, made.idea.id)).not.toBe('shipped');
    // Finished again: still the one line and the one notice each.
    await moved(world, item, 'done');
    expect(await stageOf(world, made.idea.id)).toBe('shipped');
    expect(await shippedLines(world, made.idea.id)).toHaveLength(1);
    expect(await entriesOf(made.idea.id)).toEqual(entries);
  });

  test('an epic ships when it and every sub-item are done, not when the sub-items alone are', async () => {
    const world = await aWorld('ship2');
    const made = await aConverted(world, 'Ödeme akışı', {
      shape: 'epic',
      children: [{ title: 'İade ekranı' }, { title: 'Fatura' }],
    });
    const [epic, first, second] = made.items;
    await moved(world, first, 'done');
    expect(await stageOf(world, made.idea.id)).toBe('progress');
    await moved(world, second, 'done');
    expect(await shippedLines(world, made.idea.id)).toEqual([]);
    expect(await toldOf(made.idea.id)).toEqual([]);
    await moved(world, epic, 'done');
    expect(await stageOf(world, made.idea.id)).toBe('shipped');
    expect(await shippedLines(world, made.idea.id)).toEqual([
      { actorId: null, workItemId: epic?.id },
    ]);
    expect(await toldOf(made.idea.id)).toHaveLength(3);
  });

  test('work under a milestone ships when the milestone is done, not before', async () => {
    const world = await aWorld('ship3');
    const milestoneType = world.software.types.find((type) => type.glyph === 'milestone');
    const milestone = (await ok('POST', world.items, world.oz, {
      title: 'Sürüm 1.0',
      projectId: world.software.id,
      typeId: milestoneType?.id,
    })) as WorkItem;
    const made = await aConverted(world, 'Takvim eşitleme');
    const [item] = made.items;
    await ok('PATCH', `${world.items}/${item?.id ?? ''}`, world.oz, { parentId: milestone.id });

    await moved(world, item, 'done');
    expect(await stageOf(world, made.idea.id)).not.toBe('shipped');
    expect(await shippedLines(world, made.idea.id)).toEqual([]);
    expect(await toldOf(made.idea.id)).toEqual([]);

    // The line names the finish that shipped it: the milestone's.
    await moved(world, milestone, 'done');
    expect(await stageOf(world, made.idea.id)).toBe('shipped');
    expect(await shippedLines(world, made.idea.id)).toEqual([
      { actorId: null, workItemId: milestone.id },
    ]);
    expect(await toldOf(made.idea.id)).toEqual(sorted([world.mel, world.may, world.ada]));
  });

  test('work two levels under a milestone, a sub-task of its task, ships when the milestone is done', async () => {
    const world = await aWorld('ship5');
    const milestoneType = world.software.types.find((type) => type.glyph === 'milestone');
    const milestone = (await ok('POST', world.items, world.oz, {
      title: 'Sürüm 2.0',
      projectId: world.software.id,
      typeId: milestoneType?.id,
    })) as WorkItem;
    const task = (await ok('POST', world.items, world.oz, {
      title: 'Takvim',
      projectId: world.software.id,
      parentId: milestone.id,
    })) as WorkItem;
    const made = await aConverted(world, 'Saat dilimi düzeltmesi');
    const [item] = made.items;
    await ok('PATCH', `${world.items}/${item?.id ?? ''}`, world.oz, { parentId: task.id });

    await moved(world, item, 'done');
    await moved(world, task, 'done');
    expect(await stageOf(world, made.idea.id)).not.toBe('shipped');
    expect(await toldOf(made.idea.id)).toEqual([]);

    await moved(world, milestone, 'done');
    expect(await stageOf(world, made.idea.id)).toBe('shipped');
    expect(await shippedLines(world, made.idea.id)).toEqual([
      { actorId: null, workItemId: milestone.id },
    ]);
    expect(await toldOf(made.idea.id)).toHaveLength(3);
  });

  test('an idea changed to Hayır over its work never ships, its work done or not', async () => {
    const world = await aWorld('ship4');
    const made = await aConverted(world, 'Vazgeçilen');
    const decided = made.idea.state.status === 'decided' ? made.idea.state.decision.eventId : null;
    const changed = (await ok('POST', `${world.ideas}/${made.idea.id}/decision`, world.oz, {
      value: 'no',
      reason: 'Kapsam dışı kaldı',
      basedOn: decided,
    })) as IdeaChange;
    expect(changed.idea.works).toHaveLength(1);
    await moved(world, made.items[0], 'done');
    expect(await shippedLines(world, made.idea.id)).toEqual([]);
    expect(await toldOf(made.idea.id)).toEqual([]);
  });

  test('a follower who made the work is the one it is said by, and is not told', async () => {
    const world = await aWorld('ship5');
    const made = await aConverted(world, 'Takipçinin işi', { shape: 'single' }, world.ada);
    await moved(world, made.items[0], 'done');
    expect(await toldOf(made.idea.id)).toEqual(sorted([world.mel, world.may]));
    expect(await saidBy(made.idea.id)).toEqual([world.ada.userId]);
  });
});
