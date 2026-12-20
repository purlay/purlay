/**
 * Two converts of one idea at the same moment (D-450 §11, §13, plan PR 5): a convert takes the workspace's row and then the idea
 * before it reads whether the idea has work, so two converts take turns and the second finds the first's: two requests make one
 * work and the other is refused `409 IDEA_ALREADY_CONVERTED`, and the same request sent twice at once is answered `200` with
 * what the first made. The workspace's row is held by a transaction of the test's own while both requests queue behind it, so
 * they are certainly waiting at once when it lets go. And a request id another workspace's line holds: the make runs, meets that
 * line last, and is rolled back whole. On a cloned database, because commit order and a rollback are the behaviour under test
 * and the harness's one rolled-back transaction has neither (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, type ConvertedIdea, type Idea, type ProjectDetail } from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW, aMovableClock, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

/** How long the test holds the workspace's row: long enough for both converts to have queued behind it. */
const HOLD_MS = 300;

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
): Promise<Answer> => {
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
  return { status: response.status, body: await response.json() };
};

interface Place {
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  readonly workspaceId: string;
  readonly ideas: string;
  readonly project: ProjectDetail;
}

const aPlace = async (name: string): Promise<Place> => {
  const oz = await aSignedInUser(cloned.db, clock, `${name}-oz`);
  const ada = await aSignedInUser(cloned.db, clock, `${name}-ada`);
  const { id: workspaceId } = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'Yarış', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspaceId, user_id: ada.userId, role: 'admin' },
    ])
    .execute();
  clock.advance(5);
  const project = await call('POST', `/api/workspaces/${workspaceId}/projects`, oz, {
    templateId: 'simple-list',
    name: 'Liste',
  });
  expect(project.status).toBe(201);
  return {
    oz,
    ada,
    workspaceId,
    ideas: `/api/workspaces/${workspaceId}/ideas`,
    project: project.body as ProjectDetail,
  };
};

const aYap = async (place: Place, title: string): Promise<string> => {
  clock.advance(5);
  const captured = await call('POST', place.ideas, place.oz, {
    id: anId(),
    title,
    detail: { kind: 'idea' },
    source: 'web',
  });
  expect(captured.status).toBe(201);
  const { id } = captured.body as Idea;
  clock.advance(5);
  const decided = await call('POST', `${place.ideas}/${id}/decision`, place.oz, {
    value: 'do',
    basedOn: null,
  });
  expect(decided.status).toBe(200);
  return id;
};

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

/** The converts, sent while the workspace's row is held, so they queue behind it at once; their answers, in order sent. */
const atOnce = async (
  place: Place,
  sends: readonly (() => Promise<Answer>)[],
): Promise<readonly Answer[]> => {
  let answers: Promise<readonly Answer[]> = Promise.resolve([]);
  await atomicallyOn(cloned.db)(async (transaction) => {
    await transaction
      .selectFrom('workspaces')
      .select('id')
      .where('id', '=', place.workspaceId)
      .forUpdate()
      .execute();
    answers = Promise.all(sends.map(async (send) => await send()));
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
  });
  return await answers;
};

const itemsOf = async (place: Place): Promise<number> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('workspace_id', '=', place.workspaceId)
      .execute()
  ).length;

describe('integration: two converts of one idea at once', () => {
  test('two requests: one makes the work, the other is refused, one line and one item', async () => {
    const place = await aPlace('cv-two');
    const ideaId = await aYap(place, 'İki dönüşüm');
    const convertBy =
      (who: SignedInUser): (() => Promise<Answer>) =>
      async () =>
        await call('POST', `${place.ideas}/${ideaId}/convert`, who, {
          id: anId(),
          projectId: place.project.id,
          shape: 'single',
        });
    const answers = await atOnce(place, [convertBy(place.oz), convertBy(place.ada)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    const refused = answers.find((answer) => answer.status === 409);
    expect(refused?.body).toMatchObject({ error: { code: 'IDEA_ALREADY_CONVERTED' } });
    expect(await itemsOf(place)).toBe(1);
    const lines = await cloned.db
      .selectFrom('idea_events')
      .select('id')
      .where('idea_id', '=', ideaId)
      .where('kind', '=', 'converted')
      .execute();
    expect(lines).toHaveLength(1);
  });

  test('the same request twice: one makes it, the other is answered with what it made', async () => {
    const place = await aPlace('cv-same');
    const ideaId = await aYap(place, 'Aynı istek');
    const body = { id: anId(), projectId: place.project.id, shape: 'single' };
    const send = async (): Promise<Answer> =>
      await call('POST', `${place.ideas}/${ideaId}/convert`, place.oz, body);
    const answers = await atOnce(place, [send, send]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 201]);
    const [first, second] = answers.map((answer) =>
      (answer.body as ConvertedIdea).items.map((item) => item.id),
    );
    expect(first).toEqual(second);
    expect(await itemsOf(place)).toBe(1);
  });
});

describe('integration: a request id another workspace holds', () => {
  test('the make is refused when it meets that line, and rolled back whole: no item, no link, no line, the number not taken', async () => {
    const place = await aPlace('cv-theirs');
    const theirs = await aPlace('cv-theirs-2');
    const theirIdea = await aYap(theirs, 'Onların');
    const [theirLine] = await cloned.db
      .selectFrom('idea_events')
      .select('id')
      .where('idea_id', '=', theirIdea)
      .execute();
    const ideaId = await aYap(place, 'Bizim');
    clock.advance(5);
    const refused = await call('POST', `${place.ideas}/${ideaId}/convert`, place.oz, {
      id: theirLine?.id,
      projectId: place.project.id,
      shape: 'single',
    });
    expect(refused).toMatchObject({ status: 409, body: { error: { code: 'IDEA_ID_REUSED' } } });
    expect(await itemsOf(place)).toBe(0);
    const links = await cloned.db
      .selectFrom('idea_work_items')
      .select('work_item_id')
      .where('idea_id', '=', ideaId)
      .execute();
    expect(links).toEqual([]);
    // The project's next number is still its first: the refused make took none.
    clock.advance(5);
    const made = await call('POST', `${place.ideas}/${ideaId}/convert`, place.oz, {
      id: anId(),
      projectId: place.project.id,
      shape: 'single',
    });
    expect(made.status).toBe(201);
    expect((made.body as ConvertedIdea).items.map((item) => item.number)).toEqual([1]);
  });
});
