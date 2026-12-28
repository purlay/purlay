/**
 * The screen's one way of changing an item (`ItemChange`): shown at once and sent (`optimistic-change.ts`), and its end told to
 * the view that asked, or said beside the item's row where that view does not say it itself.
 */
import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetail, SnapshotItem, WorkspaceMember } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../i18n/types';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { conflictOf, courseOf, fieldsAsked } from './conflict';
import { placeOfValueField } from './fields/field-values';
import type { ChangeGuard, ChangeOutcome, OptimisticChanges } from './optimistic-change';
import type { ProjectHeld } from './project-source';
import { NO_ITEMS } from './project-source';
import { projectSnapshotKey } from './project-store';
import { refusalLines, useUnlinkRights } from './project-work';
import type { RowNotes } from './use-row-notes';
import {
  blockedRefusalOf,
  plainOf,
  type BlockedRefusal,
  type ItemChange,
  type Note,
  type NoteRefused,
  type SaidByView,
} from './views/project-views';

type OutcomeOf<Kind extends ChangeOutcome['kind']> = Extract<ChangeOutcome, { kind: Kind }>;

/** The words for a field another person changed meanwhile, as `changedElsewhere` names it. */
const FIELD_WORDS: Readonly<Record<string, PlainKey>> = {
  title: 'projects.work.field.title',
  state: 'projects.work.field.status',
  statusId: 'projects.work.field.status',
  assigneeId: 'projects.work.field.assignee',
  parentId: 'projects.work.field.place',
  startsOn: 'projects.work.field.start',
  dueOn: 'projects.work.field.due',
  estimateMinutes: 'projects.work.field.estimate',
  remainingMinutes: 'projects.work.field.remaining',
  priority: 'projects.work.field.priority',
  labelRefs: 'projects.work.field.labels',
};

/** The words for the fields, each once. A project's own field is named by its name (D-457); one gone since, as fields are. */
const fieldWordsOf = (
  t: Translate,
  projectFields: ProjectHeld['fields'],
  fields: readonly string[],
): string => {
  const wordOf = (field: string): string => {
    const place = placeOfValueField(field);
    if (place >= 0) return projectFields[place]?.name ?? t('projects.work.field.fields');
    return t(FIELD_WORDS[field] ?? 'projects.work.field.title');
  };
  return [...new Set(fields.map(wordOf))].join(', ');
};

/**
 * Whether the view that asked says a refusal itself, so the screen does not say it twice: a change that never left (`unsent`), in
 * its own toast with Try again (D-448), or one the view names (`refusal`).
 */
const isSaidByView = (failure: unknown, unsent: boolean, byView: SaidByView | undefined): boolean =>
  (unsent && byView?.unsent === true) || byView?.refusal?.(failure) === true;

interface RowChangeInputs {
  readonly t: Translate;
  readonly describe: (failure: unknown) => string;
  readonly viewerId: string;
  readonly unlink: ReturnType<typeof useUnlinkRights>;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly project: ProjectDetail;
  readonly held: Omit<ProjectHeld, 'project' | 'labels'>;
  readonly changes: OptimisticChanges;
  readonly notes: Pick<RowNotes, 'put' | 'clear'>;
  /** Reads the project's items again: their places moved by more than the row's own. */
  readonly readPlaces: () => void;
  /** Reads the overview again, which the head and the sidebar draw: a finish or a reopen can change the project's health. */
  readonly readOverview: () => void;
}

/** The arguments of one change, together: what its end is told of. */
interface Asked {
  readonly item: Parameters<ItemChange>[0];
  readonly shown: Parameters<ItemChange>[1];
  readonly request: Parameters<ItemChange>[2];
  readonly then: Parameters<ItemChange>[3];
  readonly byView: SaidByView | undefined;
}

const rowChange = ({
  t,
  describe,
  viewerId,
  unlink,
  members,
  project,
  held,
  changes,
  notes,
  readPlaces,
  readOverview,
}: RowChangeInputs): RowChange => {
  const items = held.items ?? NO_ITEMS;
  const personOf = (userId: string | null): WorkspaceMember['user'] | undefined =>
    members?.find((member) => member.user.id === userId)?.user;
  const fieldWords = (fields: readonly string[]): string => fieldWordsOf(t, held.fields, fields);

  const refusalNote = (
    item: SnapshotItem,
    asked: Pick<BlockedRefusal, 'shown' | 'request'>,
    failure: unknown,
  ): Note => {
    const { links, linkedItems } = held;
    const context = { items, links, linkedItems, unlink };
    const { words, more } = refusalLines(t, describe, failure, project, items, item, context);
    const blocked = blockedRefusalOf(failure, asked);
    return { words, more: more ?? undefined, refused: true, blocked };
  };

  const refused = ({ item, shown, request, then, byView }: Asked, failure: unknown): void => {
    then?.('refused', failure);
    const unsent = failureKey(codeOf(failure)) === 'failure.network';
    if (isSaidByView(failure, unsent, byView)) return;
    notes.put(item.id, refusalNote(item, { shown, request }, failure), unsent);
  };

  const noteRefused: NoteRefused = (item, asked, failure) => {
    // Somebody else's value stands, which is no refusal: said as it is after a single change.
    const note =
      isApiError(failure) && failure.code === 'WORK_ITEM_CHANGED'
        ? {
            words: t('projects.work.changedElsewhere', {
              fields: fieldWords(fieldsAsked(asked.request, asked.shown)),
            }),
            refused: false,
          }
        : refusalNote(item, asked, failure);
    notes.put(item.id, { ...note, said: true });
  };

  // Somebody else's write is never overwritten unseen: a change that touched none of their fields is sent again; one that did
  // is left as theirs, and said beside the row — or asked under its cell by the view that offers to (spec §7.4). An item that
  // already holds the change took it; the viewer's own write is nobody else's (review S4).
  const conflicted = (asked: Asked, outcome: OutcomeOf<'conflict'>): void => {
    const { item, shown, request, then, byView } = asked;
    const { current } = outcome;
    const { theirs, both } = conflictOf(outcome.shown, current, request, shown);
    const course = courseOf(current, shown, both, viewerId);
    const by = personOf(current.updatedBy);
    // Use mine: sent again against the item as it was read here, their write included, and no later one: a write that lands
    // while the person decides refuses it in turn, never laid over unseen. Its first act clears the note. Sent again, a change
    // is not Try again: the item was just read.
    const useMine = (): void => {
      const again = byView === undefined ? undefined : { ...byView, reread: false };
      send(current, shown, request, then, again, current);
    };
    if (course === 'held') then?.('accepted');
    // Sent again, its end is the second send's; kept as theirs, it was not taken.
    else if (course === 'resend') useMine();
    else then?.('refused');
    const said =
      course === 'ask'
        ? byView?.conflict?.({ current, fields: both, by: by ?? null, useMine })
        : undefined;
    if (said !== undefined) {
      notes.put(item.id, {
        words: plainOf(said.words.theirs),
        more: plainOf(said.words.mine),
        refused: true,
        conflict: { useMine, words: said.words },
      });
      return;
    }
    // What another person changed that is not what the person asked for, said beside the row: a field both set to the same
    // value is no news.
    const named = course === 'held' ? theirs.filter((field) => !both.includes(field)) : theirs;
    if (named.length === 0 || current.updatedBy === viewerId) return;
    const fields = fieldWords(named);
    const words =
      by === undefined
        ? t('projects.work.changedElsewhere', { fields })
        : t('projects.panel.conflict', { name: by.displayName, fields });
    notes.put(item.id, { words, refused: false });
  };

  const settled = ({ item }: Asked, outcome: OutcomeOf<'settled'>): void => {
    if (outcome.changedElsewhere.length === 0) return;
    const fields = fieldWords(outcome.changedElsewhere);
    const by = personOf(outcome.changedBy);
    const words =
      by === undefined
        ? t('projects.work.changedElsewhere', { fields })
        : t('projects.work.changedBy', { name: by.displayName, fields });
    notes.put(item.id, { words, refused: false });
  };

  const send: ItemChange = (item, shown, request, then, byView, seen) => {
    notes.clear(item.id);
    // A reorder alone is the item's place, not its content (design §6.28): no write of its words makes it stale.
    const reorder = request.after !== undefined && Object.keys(request).length === 1;
    const guard: ChangeGuard = reorder ? 'none' : seen === undefined ? 'now' : { seen };
    const options = byView?.reread === true ? { reread: true } : undefined;
    const asked: Asked = { item, shown, request, then, byView };
    void changes.change(item.id, shown, request, guard, options).then((outcome) => {
      if (outcome.kind === 'settled') then?.('accepted');
      // The server's key differs from the one shown when it renumbered the siblings to make room: they are read again.
      if (
        request.after !== undefined &&
        (outcome.kind !== 'settled' || outcome.item.rank !== shown.rank)
      )
        readPlaces();
      if (outcome.kind === 'refused') refused(asked, outcome.failure);
      else if (outcome.kind === 'conflict') conflicted(asked, outcome);
      else settled(asked, outcome);
      readOverview();
    });
  };
  return { change: send, noteRefused };
};

/** What the screen does to an item's row. */
interface RowChange {
  readonly change: ItemChange;
  readonly noteRefused: NoteRefused;
}

/** None until the project is read: there is nothing to change. */
export const useRowChange = ({
  projectId,
  held: { project, items, fields, links, linkedItems },
  members,
  changes,
  notes: { put, clear },
}: {
  readonly projectId: string;
  readonly held: ProjectHeld;
  /** The workspace's members, by whom a change is said to have been made. */
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly changes: OptimisticChanges;
  readonly notes: RowNotes;
}): RowChange | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const unlink = useUnlinkRights();
  return useMemo(
    () =>
      project === undefined
        ? null
        : rowChange({
            t,
            describe,
            viewerId: user.id,
            unlink,
            members,
            project,
            held: { items, fields, links, linkedItems },
            changes,
            notes: { put, clear },
            readPlaces: () => {
              void client.invalidateQueries({
                queryKey: projectSnapshotKey(workspace.id, projectId),
              });
            },
            readOverview: () => {
              void client.invalidateQueries({
                queryKey: [...keys.workItems(workspace.id), 'overview'],
              });
            },
          }),
    [
      t,
      describe,
      user.id,
      unlink,
      members,
      project,
      items,
      fields,
      links,
      linkedItems,
      changes,
      put,
      clear,
      client,
      workspace.id,
      projectId,
    ],
  );
};
