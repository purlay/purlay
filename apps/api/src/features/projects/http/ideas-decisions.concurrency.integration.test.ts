/**
 * Decisions on one idea at the same moment (D-450 §6, §10): a decision, a merge and an undo hold their ideas for update, in the
 * order of their ids, so two deciders who both saw no decision take turns and the second is refused with the first's line; a
 * merge of A into B and one of B into A leave one merged and refuse the other, never deadlocked; an undo and a decision at once
 * leave one of them. On a cloned database, because commit order is the behaviour under test and the harness's one rolled-back
 * transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, type DecideIdeaRequest } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { decideIdea } from '../ideas/idea-decisions';
import { mergeIdea } from '../ideas/idea-merge';
import { undoIdeaLine } from '../ideas/idea-undo';
import { captureIdea } from '../ideas/ideas';
import type { ProjectsTx } from '../schema';

const clock = fixedClock(NOW);
/** How long a change holds what it took before it commits: long enough for the other to have asked meanwhile. */
const HOLD_MS = 150;

/** Nobody here needs telling: a sink that answers every ask with nothing written. */
const quiet: NotificationSink = {
  notify: () => Promise.resolve(undefined),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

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
  readonly owner: string;
  readonly admin: string;
  readonly workspaceId: string;
}

const aPlace = async (name: string): Promise<Place> => {
  const owner = await aUserRow(cloned.db, `${name}-o`);
  const admin = await aUserRow(cloned.db, `${name}-a`);
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace.id, user_id: owner.userId, role: 'owner' },
      { workspace_id: workspace.id, user_id: admin.userId, role: 'admin' },
    ])
    .execute();
  return { owner: owner.userId, admin: admin.userId, workspaceId: workspace.id };
};

/** A change in a transaction of its own, held a moment before it commits: what it answered, or the code it was refused with. */
const held = async (
  place: Place,
  userId: string,
  change: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<string>,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, userId, place.workspaceId);
    const answer = await change(transaction, context);
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    return answer;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const anIdea = async (place: Place, title: string): Promise<string> => {
  const id = anId();
  await held(place, place.owner, async (transaction, context) => {
    await captureIdea(transaction, clock, context, {
      id,
      title,
      detail: { kind: 'idea' },
      source: 'web',
    });
    return 'made';
  });
  return id;
};

const decisionBy = (
  place: Place,
  userId: string,
  ideaId: string,
  input: DecideIdeaRequest,
): Promise<string> =>
  held(place, userId, async (transaction, context) => {
    const { change } = await decideIdea(transaction, clock, context, ideaId, input, quiet);
    return `decided ${change.idea.state.status === 'decided' ? change.idea.state.decision.value : '?'}`;
  });

const linesOf = async (ideaId: string, kind: string): Promise<number> =>
  (
    await cloned.db
      .selectFrom('idea_events')
      .select('id')
      .where('idea_id', '=', ideaId)
      .where('kind', '=', kind)
      .execute()
  ).length;

describe('integration: decisions on one idea at the same moment', () => {
  test('two deciders who saw no decision: one decides, the other is refused with the first’s line', async () => {
    const place = await aPlace('two-deciders');
    const ideaId = await anIdea(place, 'İki karar');
    const answers = await Promise.all([
      decisionBy(place, place.owner, ideaId, { value: 'do', basedOn: null }),
      decisionBy(place, place.admin, ideaId, { value: 'no', reason: 'Gerek yok', basedOn: null }),
    ]);
    expect(answers.filter((answer) => answer.startsWith('decided'))).toHaveLength(1);
    expect(answers).toContain('IDEA_DECISION_CHANGED');
    expect(await linesOf(ideaId, 'decided')).toBe(1);
  });

  test('A into B and B into A at once: one merged, the other refused, no deadlock', async () => {
    const place = await aPlace('cross-merge');
    const first = await anIdea(place, 'Bir');
    const second = await anIdea(place, 'İki');
    const merge = (from: string, into: string): Promise<string> =>
      held(place, place.owner, async (transaction, context) => {
        await mergeIdea(transaction, clock, context, from, { into });
        return `merged into ${into === first ? 'first' : 'second'}`;
      });
    const answers = await Promise.all([merge(first, second), merge(second, first)]);
    expect(answers.filter((answer) => answer.startsWith('merged'))).toHaveLength(1);
    expect(answers).toContain('IDEA_STATE_CONFLICT');
    const merged = await cloned.db
      .selectFrom('ideas')
      .select('id')
      .where('id', 'in', [first, second])
      .where('status', '=', 'merged')
      .execute();
    expect(merged).toHaveLength(1);
  });

  test('an undo and a change of the same decision at once: whichever came second is refused', async () => {
    const place = await aPlace('undo-race');
    const ideaId = await anIdea(place, 'Yarış');
    let eventId = '';
    expect(
      await held(place, place.owner, async (transaction, context) => {
        const { change } = await decideIdea(
          transaction,
          clock,
          context,
          ideaId,
          { value: 'later', reason: 'Bekle', revisitIn: '2w', basedOn: null },
          quiet,
        );
        eventId = change.eventId;
        return 'decided';
      }),
    ).toBe('decided');
    const answers = await Promise.all([
      held(place, place.owner, async (transaction, context) => {
        await undoIdeaLine(transaction, clock, context, ideaId, { eventId });
        return 'undone';
      }),
      decisionBy(place, place.admin, ideaId, {
        value: 'do',
        reason: 'Şimdi',
        basedOn: eventId,
      }),
    ]);
    expect(
      answers.filter((answer) => answer === 'undone' || answer.startsWith('decided')),
    ).toHaveLength(1);
    expect(
      answers.filter(
        (answer) => answer === 'IDEA_UNDO_UNAVAILABLE' || answer === 'IDEA_DECISION_CHANGED',
      ),
    ).toHaveLength(1);
  });
});
