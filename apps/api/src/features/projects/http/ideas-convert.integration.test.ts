/**
 * An idea becomes work through HTTP (D-450 §11, plan PR 5): only an owner or an admin converts, only an idea decided Yap, only
 * once; a single item or an epic with its named sub-items in a project of the workspace, made by projects' own make; what the
 * work says (the key, the Yap and its reason, the note, a bug's fields, in the converter's language, within the item's limit); the
 * same request again answered with what it made; another workspace's project, a status of another project, a done status and an
 * archived project refused with nothing made; and a convert written in a number of statements that grows by a fixed step a
 * sub-item. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  IDEA_CONVERT_CHILDREN_MAX,
  IDEA_NOTE_MAX,
  IDEA_STEPS_MAX,
  IDEA_STEP_MAX,
  ConvertedIdea,
  WORK_ITEM_BODY_MAX,
  ideaKey,
  ideaStage,
  messageId,
  type Idea,
  type IdeaChange,
  type IdeaDetailAnswer,
  type IdeaPage,
  type ProjectDetail,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { liveItems } from '../live-items';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let clockAt = NOW.getTime();
const nextClock = (): ReturnType<typeof fixedClock> => fixedClock(new Date((clockAt += 5)));
const anId = (): string => messageId(new Date((clockAt += 1)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller =
  (db: Executor) =>
  async (method: string, path: string, who: SignedInUser, body?: unknown): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = { cookie: who.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };

const outcome = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: (answer.body as { error?: { code?: string } } | null)?.error?.code,
});

const fieldOf = (answer: Answer): unknown =>
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } } | null)?.error
      ?.details?.fields ?? {},
  ).map((field) => field.split('/')[0])[0];

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  /** The owner and an admin convert; two members and a guest may not; the stranger owns another workspace. */
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  readonly mel: SignedInUser;
  readonly may: SignedInUser;
  readonly gul: SignedInUser;
  readonly stranger: SignedInUser;
  readonly workspaceId: string;
  readonly elsewhereId: string;
  readonly ideas: string;
  /** A simple list (no container type) and a software team's project (epics, milestones, bugs). */
  readonly list: ProjectDetail;
  readonly software: ProjectDetail;
}

const aProject = async (
  call: World['call'],
  workspaceId: string,
  who: SignedInUser,
  templateId: string,
  name: string,
): Promise<ProjectDetail> => {
  const made = await call('POST', `/api/workspaces/${workspaceId}/projects`, who, {
    templateId,
    name,
  });
  expect(made.status).toBe(201);
  return made.body as ProjectDetail;
};

const aWorld = async (db: Executor): Promise<World> => {
  clockAt = NOW.getTime();
  const call = caller(db);
  const [oz, ada, mel, may, gul, stranger] = await Promise.all(
    ['oz', 'ada', 'mel', 'may', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  if (
    oz === undefined ||
    ada === undefined ||
    mel === undefined ||
    may === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('six people');
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Dönüşüm', slug: aUniqueSlug('cv') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspaceId, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspaceId, user_id: mel.userId, role: 'member' },
      { workspace_id: workspaceId, user_id: may.userId, role: 'member' },
      {
        workspace_id: workspaceId,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const { id: elsewhereId } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('cv2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: elsewhereId, user_id: stranger.userId, role: 'owner' })
    .execute();
  return {
    db,
    call,
    oz,
    ada,
    mel,
    may,
    gul,
    stranger,
    workspaceId,
    elsewhereId,
    ideas: `/api/workspaces/${workspaceId}/ideas`,
    list: await aProject(call, workspaceId, oz, 'simple-list', 'Liste'),
    software: await aProject(call, workspaceId, oz, 'software-team', 'Yazılım'),
  };
};

/** An idea captured by Mel, decided Yap by the owner unless `decide` is false. */
const aYap = async (
  world: World,
  title: string,
  options: {
    readonly detail?: Record<string, unknown>;
    readonly note?: string;
    readonly reason?: string;
    readonly decide?: boolean;
  } = {},
): Promise<Idea> => {
  const captured = await world.call('POST', world.ideas, world.mel, {
    id: anId(),
    title,
    detail: options.detail ?? { kind: 'idea' },
    source: 'web',
    ...(options.note === undefined ? {} : { note: options.note }),
  });
  expect(captured.status).toBe(201);
  const idea = captured.body as Idea;
  if (options.decide === false) return idea;
  const decided = await world.call('POST', `${world.ideas}/${idea.id}/decision`, world.oz, {
    value: 'do',
    basedOn: null,
    ...(options.reason === undefined ? {} : { reason: options.reason }),
  });
  expect(decided.status).toBe(200);
  return (decided.body as IdeaChange).idea;
};

const convert = async (
  world: World,
  ideaId: string,
  body: Record<string, unknown>,
  who: SignedInUser = world.oz,
): Promise<Answer> => await world.call('POST', `${world.ideas}/${ideaId}/convert`, who, body);

/** A convert that must make work: its answer, checked against the contract. */
const converted = async (
  world: World,
  ideaId: string,
  body: Record<string, unknown>,
  who: SignedInUser = world.oz,
): Promise<ConvertedIdea> => {
  const answer = await convert(world, ideaId, body, who);
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  expect(Value.Check(ConvertedIdea, answer.body)).toBe(true);
  return answer.body as ConvertedIdea;
};

const itemCount = async (world: World): Promise<number> =>
  (
    await world.db
      .selectFrom(liveItems())
      .select('id')
      .where('workspace_id', 'in', [world.workspaceId, world.elsewhereId])
      .execute()
  ).length;

const detailOf = async (world: World, ideaId: string): Promise<IdeaDetailAnswer> => {
  const answer = await world.call('GET', `${world.ideas}/${ideaId}`, world.mel);
  expect(answer.status).toBe(200);
  return answer.body as IdeaDetailAnswer;
};

const single = (world: World, project: ProjectDetail = world.list): Record<string, unknown> => ({
  id: anId(),
  projectId: project.id,
  shape: 'single',
});

describe('integration: only an owner or an admin converts, only an idea decided Yap', () => {
  test('members, a guest and a stranger are refused before anything is made; the admin converts', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Karanlık mod');
      const before = await itemCount(world);
      expect(outcome(await convert(world, idea.id, single(world), world.mel))).toEqual({
        status: 403,
        code: 'IDEA_DECIDERS_ONLY',
      });
      expect(outcome(await convert(world, idea.id, single(world), world.may))).toEqual({
        status: 403,
        code: 'IDEA_DECIDERS_ONLY',
      });
      expect(outcome(await convert(world, idea.id, single(world), world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(outcome(await convert(world, idea.id, single(world), world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      // A member is refused before the body is read: a body that is no convert at all is refused the same.
      expect(outcome(await convert(world, idea.id, { shape: 'nonsense' }, world.mel)).code).toBe(
        'IDEA_DECIDERS_ONLY',
      );
      expect(await itemCount(world)).toBe(before);
      const made = await converted(world, idea.id, single(world), world.ada);
      expect(made.items).toHaveLength(1);
      expect(await itemCount(world)).toBe(before + 1);
    });
  });

  test('a new, an evaluating, a Sonra, a Hayır and a merged idea are not converted', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const fresh = await aYap(world, 'Yeni', { decide: false });
      expect(outcome(await convert(world, fresh.id, single(world)))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      await world.call('PUT', `${world.ideas}/${fresh.id}/score`, world.may, {
        impact: 3,
        effort: 1,
        confidence: 2,
      });
      expect(outcome(await convert(world, fresh.id, single(world))).code).toBe(
        'IDEA_STATE_CONFLICT',
      );
      for (const decision of [
        { value: 'later', reason: 'Önce ödeme', revisitIn: '1m' },
        { value: 'no', reason: 'Kapsam dışı' },
      ]) {
        const idea = await aYap(world, `Karar ${decision.value}`, { decide: false });
        await world.call('POST', `${world.ideas}/${idea.id}/decision`, world.oz, {
          ...decision,
          basedOn: null,
        });
        expect(outcome(await convert(world, idea.id, single(world)))).toEqual({
          status: 409,
          code: 'IDEA_STATE_CONFLICT',
        });
      }
      const merged = await aYap(world, 'Birleşen', { decide: false });
      await world.call('POST', `${world.ideas}/${merged.id}/merge`, world.oz, { into: fresh.id });
      expect(outcome(await convert(world, merged.id, single(world))).code).toBe(
        'IDEA_STATE_CONFLICT',
      );
      expect(await itemCount(world)).toBe(0);
    });
  });
});

describe('integration: a single item is the idea as work', () => {
  test('titled as the idea, its description the key and the Yap, planned, linked, its history says so, and its Yap no longer undone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Karanlık mod', {
        note: 'Gece çalışanlar için.',
        reason: 'Çok istendi',
      });
      const yapLine = idea.state.status === 'decided' ? idea.state.decision.eventId : '';
      const [toDo] = world.list.statuses;
      const made = await converted(world, idea.id, single(world));
      const [item] = made.items;
      if (item === undefined) throw new Error('nothing made');
      expect(item).toMatchObject({
        title: 'Karanlık mod',
        projectId: world.list.id,
        statusId: toDo?.id,
        state: 'open',
        bodyFormat: 'plain',
        priority: 'none',
        createdBy: world.oz.userId,
      });
      expect(item.body).toBe(
        `Idea: ${ideaKey(idea.number)}\nDecision: Do\nÇok istendi\n\nGece çalışanlar için.`,
      );
      expect(made.idea.works.map((work) => work.itemId)).toEqual([item.id]);
      expect(ideaStage(made.idea, made.idea.works, made.idea.milestones)).toBe('planned');
      const lines = (await detailOf(world, idea.id)).events;
      expect(lines.at(-1)).toMatchObject({
        id: made.eventId,
        kind: 'converted',
        actorId: world.oz.userId,
        from: 'do',
        to: 'single',
        workItemId: item.id,
      });
      // The Yap's toast can no longer take it back: the convert is the latest line.
      expect(
        outcome(
          await world.call('POST', `${world.ideas}/${idea.id}/undo`, world.oz, {
            eventId: yapLine,
          }),
        ).code,
      ).toBe('IDEA_UNDO_UNAVAILABLE');
    });
  });

  test('the same request again is 200 with what it made; another convert of it is refused; its id is no other line’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Tekrar');
      const body = single(world);
      const made = await converted(world, idea.id, body);
      const again = await convert(world, idea.id, body);
      expect(again.status).toBe(200);
      expect((again.body as ConvertedIdea).items.map((item) => item.id)).toEqual(
        made.items.map((item) => item.id),
      );
      expect((again.body as ConvertedIdea).eventId).toBe(made.eventId);
      expect(outcome(await convert(world, idea.id, single(world)))).toEqual({
        status: 409,
        code: 'IDEA_ALREADY_CONVERTED',
      });
      // The same id from another decider, or on another idea, names a line it did not write.
      expect(outcome(await convert(world, idea.id, body, world.ada))).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      const other = await aYap(world, 'Başka');
      expect(outcome(await convert(world, other.id, body)).code).toBe('IDEA_ID_REUSED');
      // The same id asking for something else (another project, another shape) is not the request that made the work.
      expect(
        outcome(await convert(world, idea.id, { ...body, projectId: world.software.id })),
      ).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      expect(
        outcome(
          await convert(world, idea.id, {
            ...body,
            shape: 'epic',
            children: [{ title: 'Alt' }],
          }),
        ).code,
      ).toBe('IDEA_ID_REUSED');
      expect(await itemCount(world)).toBe(1);
    });
  });

  test('a request id spent on work since deleted is refused, and nothing is made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Yeniden');
      const first = single(world);
      const [made] = (await converted(world, idea.id, first)).items;
      const deleted = await world.call(
        'DELETE',
        `/api/workspaces/${world.workspaceId}/work-items/${made?.id ?? ''}`,
        world.oz,
      );
      expect(deleted.status).toBe(200);
      // The idea is a Yap with no work again, and is converted anew; the first request's id answers for neither.
      const second = await converted(world, idea.id, single(world));
      expect(outcome(await convert(world, idea.id, first))).toEqual({
        status: 409,
        code: 'IDEA_ID_REUSED',
      });
      expect(await itemCount(world)).toBe(1);
      expect(second.items).toHaveLength(1);
    });
  });

  test('an idea that became work is never merged into another, even back from a Sonra', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Birleşmeyen');
      await converted(world, idea.id, single(world));
      const yap = idea.state.status === 'decided' ? idea.state.decision.eventId : null;
      const later = await world.call('POST', `${world.ideas}/${idea.id}/decision`, world.oz, {
        value: 'later',
        reason: 'Önce ödeme',
        revisitIn: '1m',
        basedOn: yap,
      });
      expect(later.status).toBe(200);
      expect(
        (await world.call('POST', `${world.ideas}/${idea.id}/reconsider`, world.oz)).status,
      ).toBe(200);
      const kept = await aYap(world, 'Kalan', { decide: false });
      expect(
        outcome(
          await world.call('POST', `${world.ideas}/${idea.id}/merge`, world.oz, { into: kept.id }),
        ),
      ).toEqual({ status: 409, code: 'IDEA_ALREADY_CONVERTED' });
      expect((await detailOf(world, idea.id)).idea.state.status).toBe('evaluating');
    });
  });

  test('a bug is the project’s bug type, its severity the priority, and its fields the description, in the converter’s language', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await db
        .updateTable('users')
        .set({ locale: 'tr' })
        .where('id', '=', world.oz.userId)
        .execute();
      const idea = await aYap(world, 'Takvimde saat dilimi yanlış 🚀', {
        detail: {
          kind: 'bug',
          severity: 'critical',
          environment: 'Safari 18, İstanbul',
          steps: ['Daveti aç', 'Saate bak'],
          expected: '14:00',
          actual: '11:00',
        },
        reason: 'Müşteri şikâyeti',
      });
      const bugType = world.software.types.find((type) => type.glyph === 'bug');
      const made = await converted(world, idea.id, single(world, world.software));
      expect(made.items[0]).toMatchObject({
        title: 'Takvimde saat dilimi yanlış 🚀',
        typeId: bugType?.id,
        priority: 'urgent',
      });
      expect(made.items[0]?.body).toBe(
        [
          `Fikir: ${ideaKey(idea.number)}\nKarar: Yap\nMüşteri şikâyeti`,
          'Ortam: Safari 18, İstanbul',
          'Adımlar:\n1. Daveti aç\n2. Saate bak',
          'Beklenen:\n14:00',
          'Olan:\n11:00',
        ].join('\n\n'),
      );
    });
  });

  test('a description past the item’s limit is cut there, its key and decision kept, never through a character', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Uzun', {
        note: '🚀'.repeat(IDEA_NOTE_MAX),
        detail: {
          kind: 'bug',
          steps: Array.from({ length: IDEA_STEPS_MAX }, () => 'ş'.repeat(IDEA_STEP_MAX)),
        },
      });
      // Counted in characters, as the make of an item counts a body (`IN_CHARACTERS`): 10 000 rockets are twice as many UTF-16
      // units, which a bare schema check would refuse, so the answer is read without one.
      const answer = await convert(world, idea.id, single(world));
      expect(answer.status).toBe(201);
      const body = (answer.body as ConvertedIdea).items[0]?.body ?? '';
      expect(Array.from(body)).toHaveLength(WORK_ITEM_BODY_MAX);
      expect(body.startsWith(`Idea: ${ideaKey(idea.number)}\nDecision: Do\n\n🚀`)).toBe(true);
      expect(body.endsWith('🚀…')).toBe(true);
    });
  });
});

describe('integration: an epic is the idea with its named sub-items', () => {
  test('the project’s epic, then each sub-item under it in the order named, all linked to the idea', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Ödeme akışı');
      const epicType = world.software.types.find((type) => type.glyph === 'epic');
      const [, toDo] = world.software.statuses;
      const children = ['İade ekranı', 'Iğdır şubesi için fatura', 'Kart doğrulama 💳'];
      const made = await converted(world, idea.id, {
        id: anId(),
        projectId: world.software.id,
        statusId: toDo?.id,
        shape: 'epic',
        children: children.map((title) => ({ title })),
      });
      const [epic, ...subs] = made.items;
      expect(epic).toMatchObject({ title: 'Ödeme akışı', typeId: epicType?.id, depth: 1 });
      expect(subs.map((item) => item.title)).toEqual(children);
      expect(subs.every((item) => item.parentId === epic?.id && item.depth === 2)).toBe(true);
      expect(made.items.every((item) => item.statusId === toDo?.id)).toBe(true);
      expect(subs.map((item) => item.number)).toEqual(
        subs.map((_, at) => (epic?.number ?? 0) + at + 1),
      );
      // The idea's own work first, then its sub-items in their order: what the panel and the road link to.
      expect(made.idea.works.map((work) => work.itemId)).toEqual(made.items.map((item) => item.id));
      expect((await detailOf(world, idea.id)).idea.works.map((work) => work.itemId)).toEqual(
        made.items.map((item) => item.id),
      );
      expect((await detailOf(world, idea.id)).events.at(-1)).toMatchObject({
        kind: 'converted',
        to: 'epic',
        workItemId: epic?.id,
      });
    });
  });

  test('each item the idea became leads back to it, for a member; no other item does, and a guest is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Fatura özeti');
      const made = await converted(world, idea.id, {
        id: anId(),
        projectId: world.software.id,
        shape: 'epic',
        children: [{ title: 'Özet e-postası' }],
      });
      const other = await converted(world, (await aYap(world, 'Başka fikir')).id, single(world));
      const ideaOf = async (itemId: string, who: SignedInUser = world.mel): Promise<Answer> =>
        await world.call('GET', `${world.ideas}?workItemId=${itemId}`, who);
      for (const item of made.items) {
        const answer = await ideaOf(item.id);
        expect(answer.status).toBe(200);
        const page = answer.body as IdeaPage;
        expect(page.data.map((each) => each.number)).toEqual([idea.number]);
        expect(page.nextCursor).toBeNull();
      }
      const [otherItem] = other.items;
      expect(
        ((await ideaOf(otherItem?.id ?? '')).body as IdeaPage).data.map((each) => each.id),
      ).toEqual([other.idea.id]);
      // An item no idea became, and an id that is no item, lead nowhere.
      expect(((await ideaOf(anId())).body as IdeaPage).data).toEqual([]);
      expect(outcome(await ideaOf(made.items[0]?.id ?? '', world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(outcome(await ideaOf(made.items[0]?.id ?? '', world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      expect(outcome(await world.call('GET', `${world.ideas}?workItemId=nope`, world.mel))).toEqual(
        {
          status: 400,
          code: 'VALIDATION_FAILED',
        },
      );
    });
  });

  test('no sub-item, too many, a blank one, and a project with no epic type are refused, nothing made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Epik');
      const epic = (
        children: unknown,
        project: ProjectDetail = world.software,
      ): Record<string, unknown> => ({
        id: anId(),
        projectId: project.id,
        shape: 'epic',
        children,
      });
      for (const children of [
        [],
        Array.from({ length: IDEA_CONVERT_CHILDREN_MAX + 1 }, (_, at) => ({
          title: `Alt ${String(at)}`,
        })),
        [{ title: '' }],
        [{ title: 'İki\nsatır' }],
      ]) {
        const answer = await convert(world, idea.id, epic(children));
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(fieldOf(answer)).toBe('children');
      }
      const noEpic = await convert(world, idea.id, epic([{ title: 'Alt' }], world.list));
      expect(outcome(noEpic)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(noEpic)).toBe('shape');
      // Children on a single item are no part of its shape.
      const stray = await convert(world, idea.id, { ...single(world), children: [{ title: 'x' }] });
      expect(stray.status).toBe(400);
      expect(await itemCount(world)).toBe(0);
      expect((await converted(world, idea.id, epic([{ title: 'Tek alt iş' }]))).items).toHaveLength(
        2,
      );
    });
  });
});

describe('integration: the work is made only where the workspace may make it', () => {
  test('another workspace’s project or idea, another project’s status, a done status and an archived project are refused, nothing made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await aYap(world, 'Sınır');
      const theirs = await aProject(
        world.call,
        world.elsewhereId,
        world.stranger,
        'simple-list',
        'Onların',
      );
      const before = await itemCount(world);
      const across = await convert(world, idea.id, single(world, theirs));
      expect(outcome(across)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(across)).toBe('projectId');
      // Their project with its own done status says no more: refused on the project, never on what their status is.
      const theirDone = theirs.statuses.find((status) => status.category === 'done');
      const acrossDone = await convert(world, idea.id, {
        ...single(world, theirs),
        statusId: theirDone?.id,
      });
      expect(fieldOf(acrossDone)).toBe('projectId');
      // Their idea through our workspace is none of ours.
      const theirIdea = await world.call(
        'POST',
        `/api/workspaces/${world.elsewhereId}/ideas`,
        world.stranger,
        { id: anId(), title: 'Onların fikri', detail: { kind: 'idea' }, source: 'web' },
      );
      expect(outcome(await convert(world, (theirIdea.body as Idea).id, single(world)))).toEqual({
        status: 404,
        code: 'IDEA_NOT_FOUND',
      });
      expect(outcome(await convert(world, 'F-1', single(world))).code).toBe('IDEA_NOT_FOUND');
      const [theirStatus] = theirs.statuses;
      const otherProjects = await convert(world, idea.id, {
        ...single(world),
        statusId: theirStatus?.id,
      });
      expect(fieldOf(otherProjects)).toBe('statusId');
      const done = world.list.statuses.find((status) => status.category === 'done');
      const doneAnswer = await convert(world, idea.id, { ...single(world), statusId: done?.id });
      expect(outcome(doneAnswer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(doneAnswer)).toBe('statusId');
      const archived = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspaceId}/projects/${world.list.id}`,
        world.oz,
        { archived: true },
      );
      expect(archived.status).toBe(200);
      expect(outcome(await convert(world, idea.id, single(world)))).toEqual({
        status: 409,
        code: 'PROJECT_ARCHIVED',
      });
      expect(await itemCount(world)).toBe(before);
      const lines = (await detailOf(world, idea.id)).events.map((line) => line.kind);
      expect(lines).not.toContain('converted');
    });
  });
});

describe('integration: a convert is written in a number of statements that grows by a fixed step a sub-item', () => {
  test('one, five and nine sub-items: the same step between each', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // The owner's session is touched on its first request: before the counting.
      expect((await world.call('GET', `${world.ideas}/summary`, world.oz)).status).toBe(200);
      const counted = async (children: number): Promise<number> => {
        const idea = await aYap(world, `Epik ${String(children)}`);
        const { db: counting, count } = countStatements(db);
        const answer = await caller(counting)(
          'POST',
          `${world.ideas}/${idea.id}/convert`,
          world.oz,
          {
            id: anId(),
            projectId: world.software.id,
            shape: 'epic',
            children: Array.from({ length: children }, (_, at) => ({
              title: `Alt iş ${String(at)}`,
            })),
          },
        );
        expect(answer.status).toBe(201);
        return count();
      };
      const one = await counted(1);
      const five = await counted(5);
      const nine = await counted(9);
      const step = (five - one) / 4;
      expect(Number.isInteger(step)).toBe(true);
      expect(nine - five).toBe(five - one);
      // A sub-item costs what a make of one item costs, not a read of the others.
      expect(step).toBeLessThanOrEqual(25);
    });
  });
});
