/**
 * The changes made in the item panel (`item-panel.tsx`): each is sent against the item as the person saw it when they began,
 * its refusal is said in the panel, and somebody else's write is shown and named, never overwritten unseen (`conflict.ts`).
 */
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { codeOf, failureKey } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { fieldWord } from './changed-fields';
import { conflictOf, courseOf, fieldsAsked, fieldsToName, type ConflictField } from './conflict';
import type { ValuesPatch } from './fields/field-values';
import { CONFLICT_TOAST_MS } from './use-description-toasts';
import { ChangedChip } from './item-fields';
import type { ChangeGuard, ChangeOutcome } from './optimistic-change';
import { useWorkToast } from './parts/work-toast';
import { outdateAroundSnapshot } from './project-store';
import { linksOf, refusalWords, type useUnlinkRights } from './project-work';
import { useDescribeWorkFailure, type knownPeople } from './projects-api';
import type { PanelRefusal } from './use-panel-refusal';
import type { ProjectWork } from './views/project-views';

/** What a change made in the panel shows on the item's row before its answer. */
type Shown = Partial<
  Pick<
    SnapshotItem,
    | 'title'
    | 'statusId'
    | 'state'
    | 'assigneeId'
    | 'dueOn'
    | 'startsOn'
    | 'estimateMinutes'
    | 'priority'
    | 'parentId'
    | 'labelRefs'
  >
> & {
  /** The project's fields it sets, by their places (D-457). */
  readonly values?: ValuesPatch;
};

interface Conflict {
  readonly itemId: string;
  readonly fields: readonly ConflictField[];
  /** Null where the last write was the person's own, from another tab. */
  readonly by: { readonly name: string; readonly username: string } | null;
}

/** What travels with a change, and with it each time it is sent again. */
interface ChangeExtras {
  readonly accepted?: (() => void) | undefined;
  /**
   * Says a refusal itself, and answers that it did, as a field's deleted option is (#2179). `against` is the item the refused
   * write was guarded by.
   */
  readonly refused?: ((failure: unknown, against: SnapshotItem) => boolean) | undefined;
  /** The item to guard by, where the edit's own beginning is already spent. */
  readonly seen?: SnapshotItem | undefined;
}

export interface ItemEdits {
  /** The person began a field's edit: a field focused, a menu or picker opened. */
  readonly begin: (field: ConflictField) => void;
  /** The field closed: nothing sent later is part of that edit. */
  readonly end: (field: ConflictField) => void;
  readonly change: (
    item: SnapshotItem,
    shown: Shown,
    request: UpdateWorkItemRequest,
    extras?: ChangeExtras,
  ) => void;
  /** "Changed by …", on a field changed meanwhile. */
  readonly changedBy: (field: ConflictField) => React.JSX.Element | null;
  readonly forgetConflict: () => void;
}

export const useItemEdits = ({
  itemId,
  row,
  work,
  people,
  unlink,
  refusal,
}: {
  readonly itemId: string;
  /** The item's row; `undefined` until the project holds it. */
  readonly row: SnapshotItem | undefined;
  readonly work: ProjectWork;
  readonly people: NonNullable<ReturnType<typeof knownPeople>>;
  readonly unlink: ReturnType<typeof useUnlinkRights>;
  readonly refusal: PanelRefusal;
}): ItemEdits => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const [conflict, setConflict] = useState<Conflict | null>(null);

  // The item as the person saw it when they began each field's edit (a field focused, a menu or picker opened): its change is
  // sent against that, not against the snapshot as it is when the change leaves, which a write landed since would have updated
  // (#1980). Taken by the change, so a change sent again (a conflict's, Use mine) is sent against the item as it then is; and
  // let go when the field closes without one, so a change that was no part of that edit is never sent against it.
  const begun = useRef(new Map<ConflictField, SnapshotItem>());
  const takeBegun = (
    item: SnapshotItem,
    request: UpdateWorkItemRequest,
    shown: Shown,
  ): SnapshotItem | undefined => {
    const fields = fieldsAsked(request, shown);
    const seen = fields
      .map((field) => begun.current.get(field))
      .find((each) => each?.id === item.id);
    for (const field of fields) begun.current.delete(field);
    return seen;
  };

  /**
   * A change made here: shown at once and sent against the item as this panel showed it. A refusal is said in the panel. A
   * write made since is never overwritten unseen: the server refuses the change, the panel shows the values as they now are
   * with "Changed by …" on each field changed and a toast naming those fields; where the person had changed the same field, the
   * toast offers Use mine, which sends the person's value again against the item as it now is. A change that touched none of
   * those fields is sent again at once; one the item already holds is saved.
   */
  const change: ItemEdits['change'] = (item, shown, request, extras = {}) => {
    refusal.clear();
    const begunAs = takeBegun(item, request, shown);
    const seen = extras.seen ?? begunAs;
    const guard: ChangeGuard = seen === undefined ? 'now' : { seen };
    // Sent again against the item as it then is: the guard of the first sending is not carried.
    const again: ChangeExtras = { accepted: extras.accepted, refused: extras.refused };
    void work.changes.change(item.id, shown, request, guard).then((outcome: ChangeOutcome) => {
      if (outcome.kind === 'settled') extras.accepted?.();
      if (outcome.kind === 'refused' && extras.refused?.(outcome.failure, seen ?? item) !== true) {
        const { failure } = outcome;
        refusal.refuse({
          words: refusalWords(t, describe, failure, work.project, work.items, item, {
            ...linksOf(work),
            unlink,
          }),
          blocked:
            isApiError(failure) && failure.blocked !== null
              ? { ...failure.blocked, shown, request }
              : null,
          offline: failureKey(codeOf(failure)) === 'failure.network',
        });
      } else if (outcome.kind === 'conflict') {
        const { current } = outcome;
        const found = conflictOf(outcome.shown, current, request, shown);
        const course = courseOf(current, shown, found.both);
        if (course === 'held') extras.accepted?.();
        else if (course === 'resend') change(current, shown, request, again);
        const named = fieldsToName(course, found);
        if (named.length > 0)
          said(current, named, course === 'ask' ? { shown, request, again } : null);
      }
      // My work and the project's health show this item too.
      void outdateAroundSnapshot(client, workspace.id, work.project.id);
    });
  };

  /**
   * A write the person did not see, said: who, on each field changed, and Use mine when the person's change was refused. Their
   * own, from another tab, is said as a change and by nobody.
   */
  const said = (
    current: SnapshotItem,
    theirs: readonly ConflictField[],
    mine: {
      readonly shown: Shown;
      readonly request: UpdateWorkItemRequest;
      readonly again: ChangeExtras;
    } | null,
  ): void => {
    const own = current.updatedBy === user.id;
    const by = own ? undefined : people.find((person) => person.id === current.updatedBy);
    const name = by?.displayName ?? t('projects.comments.former');
    const fields = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
      theirs.map((field) => fieldWord(t, work.fields, field)),
    );
    setConflict({
      itemId: current.id,
      fields: theirs,
      by: own ? null : { name, username: by?.username ?? name },
    });
    show({
      message: own
        ? t('projects.work.changedElsewhere', { fields })
        : t('projects.panel.conflict', { name, fields }),
      ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
      durationMs: CONFLICT_TOAST_MS,
      ...(mine === null
        ? {}
        : {
            actionLabel: t('projects.panel.useMine'),
            onAction: (): void => {
              setConflict(null);
              // Sent against the item as the snapshot now holds it, their write included.
              change(current, mine.shown, mine.request, mine.again);
            },
          }),
    });
  };

  return {
    begin: (field): void => {
      if (row !== undefined) begun.current.set(field, row);
    },
    end: (field): void => {
      begun.current.delete(field);
    },
    change,
    changedBy: (field) =>
      conflict?.itemId === itemId && conflict.fields.includes(field) ? (
        <ChangedChip by={conflict.by} />
      ) : null,
    forgetConflict: (): void => {
      setConflict(null);
    },
  };
};
