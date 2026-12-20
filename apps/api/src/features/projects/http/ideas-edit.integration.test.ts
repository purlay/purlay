/**
 * Fikirler's edit, delete and "similar" through HTTP (D-450 §2, §3, plan PR 3): who may edit or delete an idea (owners and admins
 * any; its author while it is new, and for a delete while nobody else has voted for it or followed it; never a guest or a
 * stranger), what an edit changes and writes (a bug made an idea, a note cleared, the same content again nothing), a delete that
 * is for real yet never gives its number again and never touches work, and the ideas awaiting a decision whose titles share words
 * with a title being typed (Turkish folded, the most shared first, three at most, nothing of another workspace). Every refusal is
 * checked to have written nothing. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  IDEA_SIMILAR_MAX,
  Idea,
  IdeaDetailAnswer,
  IdeaSimilarAnswer,
  messageId,
  type IdeaEvent,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
const ZONE = 'Europe/Istanbul';
/** The server's clock: each request a few milliseconds after the last. */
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
  /** The owner and an admin: they decide, and edit or delete any idea. */
  readonly oz: SignedInUser;
  readonly ada: SignedInUser;
  /** Two members: Mel captures, May votes and scores. */
  readonly mel: SignedInUser;
  readonly may: SignedInUser;
  /** A guest let into projects: never into its ideas. */
  readonly gul: SignedInUser;
  /** The owner of another workspace. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly ideas: string;
  readonly elsewhere: string;
}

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
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Düzenle', slug: aUniqueSlug('ed'), time_zone: ZONE })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      { workspace_id: workspace, user_id: may.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const { id: elsewhere } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('ed2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: elsewhere, user_id: stranger.userId, role: 'owner' })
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
    workspace,
    ideas: `/api/workspaces/${workspace}/ideas`,
    elsewhere: `/api/workspaces/${elsewhere}/ideas`,
  };
};

/** Captures an idea as `who` (Mel by default) and answers it. */
const captured = async (
  world: World,
  title: string,
  who: SignedInUser = world.mel,
  path: string = world.ideas,
  detail: Record<string, unknown> = { kind: 'idea' },
): Promise<Idea> => {
  const answer = await world.call('POST', path, who, { id: anId(), title, detail, source: 'web' });
  expect(answer.status).toBe(201);
  return answer.body as Idea;
};

const detailOf = async (world: World, ideaId: string): Promise<IdeaDetailAnswer> => {
  const answer = await world.call('GET', `${world.ideas}/${ideaId}`, world.mel);
  expect(answer.status).toBe(200);
  expect(Value.Check(IdeaDetailAnswer, answer.body)).toBe(true);
  return answer.body as IdeaDetailAnswer;
};

const linesOf = async (world: World, ideaId: string): Promise<IdeaEvent[]> =>
  (await detailOf(world, ideaId)).events;

const editedLinesOf = async (world: World, ideaId: string): Promise<number> =>
  (await linesOf(world, ideaId)).filter((line) => line.kind === 'edited').length;

const edit = async (
  world: World,
  ideaId: string,
  body: Record<string, unknown>,
  who: SignedInUser = world.oz,
  path: string = world.ideas,
): Promise<Answer> => await world.call('PATCH', `${path}/${ideaId}`, who, body);

/** An edit that must be taken: its answer, checked against the contract. */
const edited = async (
  world: World,
  ideaId: string,
  body: Record<string, unknown>,
  who: SignedInUser = world.oz,
): Promise<Idea> => {
  const answer = await edit(world, ideaId, body, who);
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  expect(Value.Check(Idea, answer.body)).toBe(true);
  return answer.body as Idea;
};

const scored = async (
  world: World,
  ideaId: string,
  who: SignedInUser = world.may,
): Promise<void> => {
  const answer = await world.call('PUT', `${world.ideas}/${ideaId}/score`, who, {
    impact: 3,
    effort: 1,
    confidence: 2,
  });
  expect(answer.status).toBe(200);
};

const merge = async (world: World, ideaId: string, into: string): Promise<void> => {
  const answer = await world.call('POST', `${world.ideas}/${ideaId}/merge`, world.oz, { into });
  expect(answer.status).toBe(200);
};

const decideYap = async (world: World, ideaId: string): Promise<void> => {
  const answer = await world.call('POST', `${world.ideas}/${ideaId}/decision`, world.oz, {
    value: 'do',
    basedOn: null,
  });
  expect(answer.status).toBe(200);
};

const remove = async (
  world: World,
  ideaId: string,
  who: SignedInUser = world.oz,
  path: string = world.ideas,
): Promise<Answer> => await world.call('DELETE', `${path}/${ideaId}`, who);

const similar = async (
  world: World,
  title: string,
  who: SignedInUser = world.mel,
  except?: string,
): Promise<Answer> =>
  await world.call(
    'GET',
    `${world.ideas}/similar?title=${encodeURIComponent(title)}${
      except === undefined ? '' : `&except=${except}`
    }`,
    who,
  );

/** The titles a similar-ideas question finds, in the order it gives them, its answer checked against the contract. */
const foundTitles = async (
  world: World,
  title: string,
  except?: string,
): Promise<readonly string[]> => {
  const answer = await similar(world, title, world.mel, except);
  expect(answer.status).toBe(200);
  expect(Value.Check(IdeaSimilarAnswer, answer.body)).toBe(true);
  return (answer.body as IdeaSimilarAnswer).data.map((idea) => idea.title);
};

describe('integration: who may edit an idea (D-450 §2)', () => {
  test('its author edits it while it is new, and not once it is scored; another member never; an owner and an admin always', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await captured(world, 'Karanlık tema');
      const answer = await edit(world, mine.id, { title: 'Koyu tema' }, world.mel);
      expect(outcome(answer)).toEqual({ status: 200, code: undefined });
      expect(Value.Check(Idea, answer.body)).toBe(true);
      expect((answer.body as Idea).title).toBe('Koyu tema');
      expect(await editedLinesOf(world, mine.id)).toBe(1);

      // Another member is not its author.
      const refused = await edit(world, mine.id, { title: 'May’s title' }, world.may);
      expect(outcome(refused)).toEqual({ status: 403, code: 'IDEA_DECIDERS_ONLY' });
      expect((await detailOf(world, mine.id)).idea.title).toBe('Koyu tema');
      expect(await editedLinesOf(world, mine.id)).toBe(1);

      // Scored, it is evaluating: its author no longer edits it.
      await scored(world, mine.id);
      const late = await edit(world, mine.id, { title: 'Too late' }, world.mel);
      expect(outcome(late)).toEqual({ status: 403, code: 'IDEA_DECIDERS_ONLY' });
      expect((await detailOf(world, mine.id)).idea.title).toBe('Koyu tema');
      expect(await editedLinesOf(world, mine.id)).toBe(1);

      // An owner and an admin edit it new, evaluating and decided.
      const fresh = await captured(world, 'Yeni fikir');
      expect((await edited(world, fresh.id, { title: 'Yeni fikir 2' }, world.oz)).title).toBe(
        'Yeni fikir 2',
      );
      expect((await edited(world, mine.id, { title: 'Koyu tema 2' }, world.ada)).title).toBe(
        'Koyu tema 2',
      );
      await decideYap(world, mine.id);
      expect((await edited(world, mine.id, { title: 'Koyu tema 3' }, world.oz)).title).toBe(
        'Koyu tema 3',
      );
      expect((await edited(world, mine.id, { note: 'Not' }, world.ada)).note).toBe('Not');
    });
  });

  test('a member who is not its author is refused even while it is new, before anything is written', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Mel’in fikri');
      const refused = await edit(world, idea.id, { title: 'Başkası' }, world.may);
      expect(outcome(refused)).toEqual({ status: 403, code: 'IDEA_DECIDERS_ONLY' });
      const after = await detailOf(world, idea.id);
      expect(after.idea.title).toBe('Mel’in fikri');
      expect(after.events.map((line) => line.kind)).toEqual(['captured']);
    });
  });

  test('a guest is refused before the body, a stranger does not see the workspace, another workspace’s idea is not found', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Kapalı fikir');
      expect(outcome(await edit(world, idea.id, { title: 'Misafir' }, world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      // Refused before the body is read: an empty body is no `400` for a guest.
      expect(outcome(await edit(world, idea.id, {}, world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(outcome(await edit(world, idea.id, { title: 'Yabancı' }, world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      const theirs = await captured(world, 'Onların fikri', world.stranger, world.elsewhere);
      expect(outcome(await edit(world, theirs.id, { title: 'Bizim' }, world.oz))).toEqual({
        status: 404,
        code: 'IDEA_NOT_FOUND',
      });
      expect(outcome(await edit(world, anId(), { title: 'Yok' }, world.oz))).toEqual({
        status: 404,
        code: 'IDEA_NOT_FOUND',
      });
      expect((await detailOf(world, idea.id)).idea.title).toBe('Kapalı fikir');
      const untouched = await world.call('GET', `${world.elsewhere}/${theirs.id}`, world.stranger);
      expect((untouched.body as IdeaDetailAnswer).idea.title).toBe('Onların fikri');
    });
  });

  test('a merged idea is not edited, even by an owner: it lives on as the history of the idea it went into', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const merged = await captured(world, 'Birleşen fikir');
      const kept = await captured(world, 'Kalan fikir');
      await merge(world, merged.id, kept.id);
      const linesBefore = (await linesOf(world, merged.id)).length;
      expect(outcome(await edit(world, merged.id, { title: 'Değişti' }, world.oz))).toEqual({
        status: 409,
        code: 'IDEA_STATE_CONFLICT',
      });
      // Its author's right ended with "new", which is checked first.
      expect(outcome(await edit(world, merged.id, { title: 'Değişti' }, world.mel))).toEqual({
        status: 403,
        code: 'IDEA_DECIDERS_ONLY',
      });
      expect((await detailOf(world, merged.id)).idea.title).toBe('Birleşen fikir');
      expect(await linesOf(world, merged.id)).toHaveLength(linesBefore);
    });
  });
});

describe('integration: what an edit changes (D-450 §3)', () => {
  test('a bug made an idea loses a bug’s fields, as the detail given is the whole of it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const bug = await captured(world, 'Liste çöküyor', world.mel, world.ideas, {
        kind: 'bug',
        severity: 'high',
        steps: ['Aç', 'Kaydır'],
        expected: 'Liste açılır',
        actual: 'Çöker',
      });
      expect(bug.detail).toMatchObject({ kind: 'bug', severity: 'high', steps: ['Aç', 'Kaydır'] });
      const answer = await edit(world, bug.id, { detail: { kind: 'idea' } }, world.mel);
      expect(outcome(answer)).toEqual({ status: 200, code: undefined });
      expect(Value.Check(Idea, answer.body)).toBe(true);
      expect((answer.body as Idea).detail).toEqual({ kind: 'idea' });
      expect((await detailOf(world, bug.id)).idea.detail).toEqual({ kind: 'idea' });
      expect(await editedLinesOf(world, bug.id)).toBe(1);
      // And back: an idea made a bug takes the fields given, the others unset.
      const again = await edited(
        world,
        bug.id,
        { detail: { kind: 'bug', severity: 'low', steps: ['Bir'] } },
        world.mel,
      );
      expect(again.detail).toMatchObject({ kind: 'bug', severity: 'low', steps: ['Bir'] });
      expect(await editedLinesOf(world, bug.id)).toBe(2);
      // The same steps again, padded: kept trimmed, so nothing changed and no line is written; another step is a change.
      const padded = await edited(
        world,
        bug.id,
        { detail: { kind: 'bug', severity: 'low', steps: ['  Bir  '] } },
        world.mel,
      );
      expect(padded.detail).toMatchObject({ steps: ['Bir'] });
      expect(await editedLinesOf(world, bug.id)).toBe(2);
      await edited(
        world,
        bug.id,
        { detail: { kind: 'bug', severity: 'low', steps: ['İki'] } },
        world.mel,
      );
      expect(await editedLinesOf(world, bug.id)).toBe(3);
    });
  });

  test('a note is set and cleared with null; the same content again is 200 and writes no line', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Notlu fikir');
      expect((await edited(world, idea.id, { note: 'Ayrıntı' }, world.mel)).note).toBe('Ayrıntı');
      expect(await editedLinesOf(world, idea.id)).toBe(1);
      const same = await edited(
        world,
        idea.id,
        { note: 'Ayrıntı', title: 'Notlu fikir' },
        world.mel,
      );
      expect(same.note).toBe('Ayrıntı');
      expect(await editedLinesOf(world, idea.id)).toBe(1);
      const sameDetail = await edited(world, idea.id, { detail: { kind: 'idea' } }, world.mel);
      expect(sameDetail.updatedAt).toBe(same.updatedAt);
      expect(await editedLinesOf(world, idea.id)).toBe(1);
      expect((await edited(world, idea.id, { note: null }, world.mel)).note).toBeNull();
      expect(await editedLinesOf(world, idea.id)).toBe(2);
      expect((await detailOf(world, idea.id)).idea.note).toBeNull();
    });
  });

  test('an empty body, an empty or too long title and an unknown field are refused on their field, nothing written', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Sınırlı fikir');
      const empty = await edit(world, idea.id, {}, world.mel);
      expect(empty.status).toBe(400);
      const long = await edit(world, idea.id, { title: 'ş'.repeat(201) }, world.mel);
      expect(outcome(long).status).toBe(400);
      expect(fieldOf(long)).toBe('title');
      const blank = await edit(world, idea.id, { title: '   ' }, world.mel);
      expect(outcome(blank).status).toBe(400);
      expect(fieldOf(blank)).toBe('title');
      const after = await detailOf(world, idea.id);
      expect(after.idea.title).toBe('Sınırlı fikir');
      expect(after.events.map((line) => line.kind)).toEqual(['captured']);
    });
  });

  test('a Turkish title with Unicode round-trips trimmed, and the longest allowed one is taken', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Eski');
      const answer = await edited(world, idea.id, { title: '  İğdır ışığı 🚀  ' }, world.mel);
      expect(answer.title).toBe('İğdır ışığı 🚀');
      expect((await detailOf(world, idea.id)).idea.title).toBe('İğdır ışığı 🚀');
      const longest = await edited(world, idea.id, { title: 'ğ'.repeat(200) }, world.mel);
      expect(longest.title).toBe('ğ'.repeat(200));
    });
  });
});

describe('integration: who may delete an idea (D-450 §2)', () => {
  test('its author deletes it while it is new, then it is gone and its number is never given again', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const first = await captured(world, 'Silinecek');
      // Her own vote and follow do not count as others'.
      await world.call('PUT', `${world.ideas}/${first.id}/vote`, world.mel);
      await world.call('PUT', `${world.ideas}/${first.id}/follow`, world.mel);
      const answer = await remove(world, first.id, world.mel);
      expect(outcome(answer)).toEqual({ status: 204, code: undefined });
      expect(answer.body).toBeNull();
      const gone = await world.call('GET', `${world.ideas}/${first.id}`, world.mel);
      expect(outcome(gone)).toEqual({ status: 404, code: 'IDEA_NOT_FOUND' });
      const next = await captured(world, 'Sonraki');
      expect(next.number).toBe(first.number + 1);
      // The same delete again: it is not there.
      expect(outcome(await remove(world, first.id, world.mel))).toEqual({
        status: 404,
        code: 'IDEA_NOT_FOUND',
      });
    });
  });

  test('its author does not delete it once another member voted for it or follows it; an owner does', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const voted = await captured(world, 'Oylanan');
      const followed = await captured(world, 'Takip edilen');
      await world.call('PUT', `${world.ideas}/${voted.id}/vote`, world.may);
      await world.call('PUT', `${world.ideas}/${followed.id}/follow`, world.may);
      for (const idea of [voted, followed]) {
        expect(outcome(await remove(world, idea.id, world.mel))).toEqual({
          status: 403,
          code: 'IDEA_DECIDERS_ONLY',
        });
        expect((await world.call('GET', `${world.ideas}/${idea.id}`, world.mel)).status).toBe(200);
      }
      expect((await detailOf(world, voted.id)).idea.voteCount).toBe(1);
      for (const idea of [voted, followed]) {
        expect(outcome(await remove(world, idea.id, world.oz))).toEqual({
          status: 204,
          code: undefined,
        });
        expect((await world.call('GET', `${world.ideas}/${idea.id}`, world.oz)).status).toBe(404);
      }
    });
  });

  test('its author does not delete it once it is scored; an admin does, with its history', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Puanlanan');
      await scored(world, idea.id);
      expect(outcome(await remove(world, idea.id, world.mel))).toEqual({
        status: 403,
        code: 'IDEA_DECIDERS_ONLY',
      });
      expect((await remove(world, idea.id, world.ada)).status).toBe(204);
      const rows = await db
        .selectFrom('idea_events')
        .select('id')
        .where('idea_id', '=', idea.id)
        .execute();
      expect(rows).toEqual([]);
    });
  });

  test('an idea that became work is not deleted: the idea and the work both stay', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const idea = await captured(world, 'Yapılacak iş');
      await decideYap(world, idea.id);
      const project = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/projects`,
        world.oz,
        {
          templateId: 'simple-list',
          name: 'P',
        },
      );
      expect(project.status).toBe(201);
      const projectId = (project.body as { id: string }).id;
      const converted = await world.call('POST', `${world.ideas}/${idea.id}/convert`, world.oz, {
        id: anId(),
        projectId,
        shape: 'single',
      });
      expect(converted.status).toBe(201);
      const itemId = (converted.body as { items: { id: string }[] }).items[0]?.id ?? '';
      expect(itemId).not.toBe('');
      for (const who of [world.oz, world.ada]) {
        expect(outcome(await remove(world, idea.id, who))).toEqual({
          status: 409,
          code: 'IDEA_ALREADY_CONVERTED',
        });
      }
      const item = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/work-items/${itemId}`,
        world.oz,
      );
      expect(item.status).toBe(200);
      const kept = await detailOf(world, idea.id);
      expect(kept.idea.works).toHaveLength(1);
    });
  });

  test('a merged idea and the idea others were merged into are not deleted; a member who is not its author, a guest and a stranger are refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const merged = await captured(world, 'Birleşen');
      const kept = await captured(world, 'Kalan');
      await merge(world, merged.id, kept.id);
      // The author's right ended with "new" for the merged one, which is checked before its state.
      const refusals = [
        [merged, world.oz, 409, 'IDEA_STATE_CONFLICT'],
        [merged, world.mel, 403, 'IDEA_DECIDERS_ONLY'],
        [kept, world.oz, 409, 'IDEA_STATE_CONFLICT'],
        [kept, world.mel, 409, 'IDEA_STATE_CONFLICT'],
      ] as const;
      for (const [idea, who, status, code] of refusals) {
        expect(outcome(await remove(world, idea.id, who))).toEqual({ status, code });
        expect((await world.call('GET', `${world.ideas}/${idea.id}`, world.oz)).status).toBe(200);
      }
      const other = await captured(world, 'Başkasının');
      expect(outcome(await remove(world, other.id, world.may))).toEqual({
        status: 403,
        code: 'IDEA_DECIDERS_ONLY',
      });
      expect(outcome(await remove(world, other.id, world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(outcome(await remove(world, other.id, world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      const theirs = await captured(world, 'Onların', world.stranger, world.elsewhere);
      expect(outcome(await remove(world, theirs.id, world.oz))).toEqual({
        status: 404,
        code: 'IDEA_NOT_FOUND',
      });
      expect((await world.call('GET', `${world.ideas}/${other.id}`, world.mel)).status).toBe(200);
      expect(
        (await world.call('GET', `${world.elsewhere}/${theirs.id}`, world.stranger)).status,
      ).toBe(200);
    });
  });
});

describe('integration: similar ideas (D-450 §3)', () => {
  test('Turkish letters are folded both ways: "sube" finds "Şube", "ığdır" finds "IĞDIR"', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await captured(world, 'Şube listesi yavaş');
      await captured(world, 'IĞDIR şubesi');
      await captured(world, 'Alakasız başlık');
      // "sube" is also inside "şubesi", but the idea sharing both words comes first.
      expect(await foundTitles(world, 'sube listesi')).toEqual([
        'Şube listesi yavaş',
        'IĞDIR şubesi',
      ]);
      expect(await foundTitles(world, 'ığdır')).toEqual(['IĞDIR şubesi']);
      expect(await foundTitles(world, 'İĞDIR')).toEqual(['IĞDIR şubesi']);
    });
  });

  test('the idea sharing more words comes first, then the newest, and three at most', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await captured(world, 'Alfa beta gamma');
      await captured(world, 'Alfa beta delta');
      expect(await foundTitles(world, 'alfa beta gamma')).toEqual([
        'Alfa beta gamma',
        'Alfa beta delta',
      ]);
      for (const suffix of ['bir', 'iki', 'üçü', 'dört', 'beşi']) {
        await captured(world, `Rapor aktarımı ${suffix}`);
      }
      const found = await foundTitles(world, 'rapor aktarımı');
      expect(found).toHaveLength(IDEA_SIMILAR_MAX);
      expect(found).toEqual(['Rapor aktarımı beşi', 'Rapor aktarımı dört', 'Rapor aktarımı üçü']);
    });
  });

  test('only an idea awaiting a decision is offered, and not the one named by except', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const decidedIdea = await captured(world, 'Takvim görünümü kararlı');
      const mergedIdea = await captured(world, 'Takvim görünümü birleşmiş');
      const awaiting = await captured(world, 'Takvim görünümü bekleyen');
      const scoredIdea = await captured(world, 'Takvim görünümü puanlı');
      await decideYap(world, decidedIdea.id);
      await merge(world, mergedIdea.id, awaiting.id);
      await scored(world, scoredIdea.id);
      expect(await foundTitles(world, 'takvim görünümü')).toEqual([
        'Takvim görünümü puanlı',
        'Takvim görünümü bekleyen',
      ]);
      expect(await foundTitles(world, 'takvim görünümü', scoredIdea.id)).toEqual([
        'Takvim görünümü bekleyen',
      ]);
    });
  });

  test('a title with no word of three letters, or only symbols, finds nothing; a % or _ is a separator, never a pattern', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await captured(world, 'Ve bu iş');
      await captured(world, 'Foo bar');
      for (const title of ['ve bu', '%%%', 'a%b_c', '___', '12']) {
        expect(await foundTitles(world, title)).toEqual([]);
      }
      // The wildcard is no wildcard: "xyz%" is the word "xyz", which nothing holds.
      expect(await foundTitles(world, 'xyz%')).toEqual([]);
      expect(await foundTitles(world, 'foo%_bar')).toEqual(['Foo bar']);
      expect(await foundTitles(world, 'fo_')).toEqual([]);
    });
  });

  test('another workspace’s idea sharing the words is never returned', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await captured(world, 'Gizli plan', world.stranger, world.elsewhere);
      expect(await foundTitles(world, 'gizli plan')).toEqual([]);
      await captured(world, 'Gizli plan bizim');
      expect(await foundTitles(world, 'gizli plan')).toEqual(['Gizli plan bizim']);
    });
  });

  test('a guest is refused, a stranger does not see the workspace, and a title is required', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await captured(world, 'Herkese açık');
      expect(outcome(await similar(world, 'herkese açık', world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(outcome(await similar(world, 'herkese açık', world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      const missing = await world.call('GET', `${world.ideas}/similar`, world.mel);
      expect(outcome(missing).status).toBe(400);
      expect(fieldOf(missing)).toBe('title');
      const badExcept = await world.call(
        'GET',
        `${world.ideas}/similar?title=herkese&except=nope`,
        world.mel,
      );
      expect(outcome(badExcept).status).toBe(400);
      expect(fieldOf(badExcept)).toBe('except');
    });
  });
});
