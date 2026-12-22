/**
 * Ideas captured at the same moment (D-450 §3): a capture holds its workspace's counter from before it looks for an earlier
 * capture of its id until it commits, so captures take turns there. Two of other ids are numbered one after the other with no
 * gap; two of one id make one idea, the second finding the first's, and take one number, and so do two of one chat message under
 * two ids (D-460). A note sent twice at once is one note,
 * the second meeting the first on its key and answered with it. On a cloned database, because commit
 * order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, type CaptureIdeaRequest } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { addIdeaNote } from '../ideas/idea-notes';
import { captureIdea } from '../ideas/ideas';
import { projectsMessageIdeas } from '../ideas/message-ideas';

const clock = fixedClock(NOW);
/** How long a capture holds what it took before it commits: long enough for the other to have asked meanwhile. */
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
}

const aPlace = async (name: string): Promise<Place> => {
  const user = await aUserRow(cloned.db, name);
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: user.userId, role: 'member' })
    .execute();
  return { userId: user.userId, workspaceId: workspace.id };
};

const aCapture = (id: string, title: string): CaptureIdeaRequest => ({
  id,
  title,
  detail: { kind: 'idea' },
  source: 'web',
});

/** A capture in a transaction of its own, held a moment before it commits: its number and whether it made the idea. */
const capture = async (place: Place, input: CaptureIdeaRequest): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(transaction, place.userId, place.workspaceId);
    const { idea, made } = await captureIdea(transaction, clock, context, input);
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    return `${String(idea.number)} ${made ? 'made' : 'found'}`;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const numbersOf = async (place: Place): Promise<number[]> =>
  (
    await cloned.db
      .selectFrom('ideas')
      .select('number')
      .where('workspace_id', '=', place.workspaceId)
      .orderBy('number')
      .execute()
  ).map((row) => row.number);

const counterOf = async (place: Place): Promise<number> =>
  (
    await cloned.db
      .selectFrom('idea_counters')
      .select('last_number')
      .where('workspace_id', '=', place.workspaceId)
      .executeTakeFirstOrThrow()
  ).last_number;

describe('integration: ideas captured at the same moment', () => {
  test('the first capture of a workspace, twice at once: numbers 1 and 2, no gap, no 500', async () => {
    const place = await aPlace('first-two');
    const answers = await Promise.all([
      capture(place, aCapture(anId(), 'Bir')),
      capture(place, aCapture(anId(), 'İki')),
    ]);
    expect(answers.sort()).toEqual(['1 made', '2 made']);
    expect(await numbersOf(place)).toEqual([1, 2]);
    expect(await counterOf(place)).toBe(2);
  });

  test('ten at once on a counter that exists: ten consecutive numbers', async () => {
    const place = await aPlace('ten');
    expect(await capture(place, aCapture(anId(), 'Önce'))).toBe('1 made');
    const answers = await Promise.all(
      Array.from(
        { length: 10 },
        async (_, at) => await capture(place, aCapture(anId(), `Fikir ${String(at)}`)),
      ),
    );
    expect(answers.every((answer) => answer.endsWith(' made'))).toBe(true);
    expect(await numbersOf(place)).toEqual(Array.from({ length: 11 }, (_, at) => at + 1));
    expect(await counterOf(place)).toBe(11);
  });

  test('one capture sent twice at once: one idea, one number, the second answered with the first’s', async () => {
    const place = await aPlace('twice');
    const input = aCapture(anId(), 'Aynı istek');
    const answers = await Promise.all([capture(place, input), capture(place, input)]);
    expect(answers.sort()).toEqual(['1 found', '1 made']);
    expect(await numbersOf(place)).toEqual([1]);
    expect(await counterOf(place)).toBe(1);
    expect(await capture(place, aCapture(anId(), 'Sonraki'))).toBe('2 made');
  });

  test('one note sent twice at once: one note, the second answered with the first’s', async () => {
    const place = await aPlace('note-twice');
    const ideaId = anId();
    expect(await capture(place, aCapture(ideaId, 'Not alan'))).toBe('1 made');
    const input = { id: anId(), body: 'Aynı not' };
    const answers = await Promise.all(
      [0, 1].map(
        async () =>
          await atomicallyOn(cloned.db)(async (transaction) => {
            const context = await requireWorkspaceMembership(
              transaction,
              place.userId,
              place.workspaceId,
            );
            const { note, made } = await addIdeaNote(transaction, clock, context, ideaId, input);
            await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
            return `${note.id === input.id ? 'same' : 'other'} ${made ? 'made' : 'found'}`;
          }),
      ),
    );
    expect(answers.sort()).toEqual(['same found', 'same made']);
    const notes = await cloned.db
      .selectFrom('idea_notes')
      .select('id')
      .where('idea_id', '=', ideaId)
      .execute();
    expect(notes).toEqual([{ id: input.id }]);
  });

  test('one chat message captured at once by two members under two ids: one idea, one number, both answered with it (D-460)', async () => {
    const place = await aPlace('message-twice');
    const other = await aUserRow(cloned.db, 'message-twice-2');
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: place.workspaceId, user_id: other.userId, role: 'member' })
      .execute();
    const message = anId();
    const fromMessage = async (userId: string): Promise<string> =>
      await atomicallyOn(cloned.db)(async (transaction) => {
        const context = await requireWorkspaceMembership(transaction, userId, place.workspaceId);
        const { idea, made } = await projectsMessageIdeas.capture({
          database: transaction,
          clock,
          context,
          messageId: message,
          id: anId(),
          title: 'Aynı mesaj',
        });
        await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
        return `${String(idea.number)} ${made ? 'made' : 'found'}`;
      });
    const answers = await Promise.all([fromMessage(place.userId), fromMessage(other.userId)]);
    expect(answers.sort()).toEqual(['1 found', '1 made']);
    expect(await numbersOf(place)).toEqual([1]);
    expect(await counterOf(place)).toBe(1);
  });

  test('one id captured at once in two workspaces: one made, the other refused, and its counter left as it was', async () => {
    const here = await aPlace('here');
    const there = await aPlace('there');
    const id = anId();
    const answers = await Promise.all([
      capture(here, aCapture(id, 'Burada')),
      capture(there, aCapture(id, 'Orada')),
    ]);
    expect(answers.sort()).toEqual(['1 made', 'IDEA_ID_REUSED']);
    const counters = await cloned.db
      .selectFrom('idea_counters')
      .select('last_number')
      .where('workspace_id', 'in', [here.workspaceId, there.workspaceId])
      .execute();
    expect(counters).toEqual([{ last_number: 1 }]);
  });
});
