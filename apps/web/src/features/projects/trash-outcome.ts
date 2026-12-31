/**
 * What became of an act on the trash (D-508): a restore, a delete for good, an emptying. As with a delete (`delete-outcome.ts`), an
 * answer that was lost is no refusal: the server may have done it before, so where the item is now is read, and what was done
 * is said as any other. Where it is still in the trash the server may be at work on it yet, so that is no refusal either: nobody
 * here knows, as when the read is not answered (#2664).
 */
import type { DeletedWorkItem, RestoredWorkItem, WorkItem } from '@purlay/types';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { isUnconfirmedMutation } from '../../data/errors';
import { codeOf } from '../../data/failure';

/** A deletion in the trash, as an act on it names it. */
export interface Deletion extends DeletedWorkItem {
  readonly itemId: string;
  readonly title: string;
}

type Ended<Answer> =
  | { readonly state: 'done'; readonly answer: Answer }
  | { readonly state: 'refused'; readonly failure: unknown }
  /** The act was not answered, and the read after it was not either, or found all as it was. */
  | { readonly state: 'unsure'; readonly failure: unknown };

/** An act on one deletion may find it no longer in the trash, by somebody else's act. */
export type TrashOutcome<Answer> = Ended<Answer> | { readonly state: 'notThere' };

/** How long the read after a lost answer is waited for. */
const ASKED_FOR_MS = 10_000;

const outcomeOf = async <Answer, Found extends { readonly state: string }>(
  act: () => Promise<Answer>,
  readAgain: (signal: AbortSignal) => Promise<Found | 'untouched'>,
): Promise<Ended<Answer> | Found> => {
  try {
    return { state: 'done', answer: await act() };
  } catch (failure) {
    if (!isUnconfirmedMutation(failure)) return { state: 'refused', failure };
    try {
      const found = await readAgain(AbortSignal.timeout(ASKED_FOR_MS));
      return found === 'untouched' ? { state: 'unsure', failure } : found;
    } catch {
      return { state: 'unsure', failure };
    }
  }
};

const NOT_THERE = { state: 'notThere' } as const;

/** The server's own word that the deletion is not in the trash. */
const orNotThere = <Answer>(outcome: TrashOutcome<Answer>): TrashOutcome<Answer> =>
  outcome.state === 'refused' && codeOf(outcome.failure) === 'WORK_ITEM_NOT_FOUND'
    ? NOT_THERE
    : outcome;

const unlessMissing = async <Answer>(asked: Promise<Answer>): Promise<Answer | null> => {
  try {
    return await asked;
  } catch (failure) {
    if (codeOf(failure) === 'WORK_ITEM_NOT_FOUND') return null;
    throw failure;
  }
};

/** Where a deletion's item is: still in it, in the trash by a later one, in use, or nowhere. */
const placeOf = async (
  api: ProjectsApi,
  workspaceId: string,
  { deletionId, itemId }: Deletion,
  signal: AbortSignal,
): Promise<'same' | 'later' | 'nowhere' | WorkItem> => {
  const trashed = await unlessMissing(api.trashedItem(workspaceId, itemId, signal));
  if (trashed !== null) return trashed.entry.deletionId === deletionId ? 'same' : 'later';
  return (await unlessMissing(api.workItem(workspaceId, itemId, signal))) ?? 'nowhere';
};

export const restoreOutcomeOf = async (
  api: ProjectsApi,
  workspaceId: string,
  deletion: Deletion,
): Promise<TrashOutcome<RestoredWorkItem>> =>
  orNotThere(
    await outcomeOf(
      async () => await api.restoreFromTrash(workspaceId, deletion.deletionId),
      async (signal): Promise<TrashOutcome<RestoredWorkItem> | 'untouched'> => {
        const place = await placeOf(api, workspaceId, deletion, signal);
        if (place === 'same') return 'untouched';
        if (place === 'later' || place === 'nowhere') return NOT_THERE;
        // A deletion comes back whole; what else the restore changed was said in the answer alone.
        const restored = deletion.subItems + 1;
        return {
          state: 'done',
          answer: { item: place, restored, movedToTop: false, linksDropped: 0 },
        };
      },
    ),
  );

export const purgeOutcomeOf = async (
  api: ProjectsApi,
  workspaceId: string,
  deletion: Deletion,
): Promise<TrashOutcome<void>> =>
  orNotThere(
    await outcomeOf(
      async () => {
        await api.purgeFromTrash(workspaceId, deletion.deletionId);
      },
      async (signal): Promise<TrashOutcome<void> | 'untouched'> => {
        const place = await placeOf(api, workspaceId, deletion, signal);
        if (place === 'same') return 'untouched';
        return place === 'nowhere' ? { state: 'done', answer: undefined } : NOT_THERE;
      },
    ),
  );

/** How many items went, or null where the answer was lost and none is left: somebody else may have taken a part of them. */
export const emptyOutcomeOf = async (
  api: ProjectsApi,
  workspaceId: string,
  {
    projectId,
    through,
  }: {
    readonly projectId: string | null;
    readonly through: string;
  },
): Promise<Ended<number | null>> =>
  await outcomeOf<number | null, Ended<number | null>>(
    async () => (await api.emptyTrash(workspaceId, projectId, through)).items,
    async (signal): Promise<Ended<number | null> | 'untouched'> => {
      // The last deleted first: past what was deleted since, the first one there is one that should have gone.
      let before: string | undefined;
      do {
        const page = await api.trash(workspaceId, projectId, before, signal);
        if (page.data.some((entry) => entry.deletionId <= through)) return 'untouched';
        before = page.nextCursor ?? undefined;
      } while (before !== undefined);
      return { state: 'done', answer: null };
    },
  );
