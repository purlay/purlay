/**
 * The changes made in the item panel (`item-panel.tsx`): each is sent against the item as the person saw it when they began,
 * its refusal is said in the panel, and somebody else's write is shown and named, never overwritten unseen (`conflict.ts`).
 */
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectField, SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { codeOf, failureKey } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../i18n/types';
import { useWorkspace } from '../shell/workspace';
import { conflictOf, fieldsAsked, type ConflictField } from './conflict';
import {
  isValueField,
  placeOfValueField,
  type ValueField,
  type ValuesPatch,
} from './fields/field-values';
import { CONFLICT_TOAST_MS } from './use-description-toasts';
import { ChangedChip } from './item-fields';
import type { ChangeGuard, ChangeOutcome } from './optimistic-change';
import { useWorkToast } from './parts/work-toast';
import { linksOf, refusalWords, type useUnlinkRights } from './project-work';
import { useDescribeWorkFailure, type knownPeople } from './projects-api';
import type { PanelRefusal } from './use-panel-refusal';
import type { ProjectWork } from './views/project-views';

/** The words for an item's own field another person changed; a project's field is named by its name (`fieldWord`). */
const FIELD_WORDS: Readonly<Record<Exclude<ConflictField, ValueField>, PlainKey>> = {
  title: 'projects.work.field.title',
  statusId: 'projects.work.field.status',
  assigneeId: 'projects.work.field.assignee',
  parentId: 'projects.work.field.place',
  startsOn: 'projects.work.field.start',
  dueOn: 'projects.work.field.due',
  estimateMinutes: 'projects.work.field.estimate',
  priority: 'projects.work.field.priority',
  labelRefs: 'projects.work.field.labels',
};

/** A field another person changed, in words: an item's own by its word, a project's field by its name (D-457). */
const fieldWord = (t: Translate, fields: readonly ProjectField[], field: ConflictField): string => {
  if (!isValueField(field)) return t(FIELD_WORDS[field]);
  return fields[placeOfValueField(field)]?.name ?? t('projects.work.field.fields');
};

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
  >
> & {
  /** The project's fields it sets, by their places (D-457). */
  readonly values?: ValuesPatch;
};

interface Conflict {
  readonly itemId: string;
  readonly fields: readonly ConflictField[];
  readonly by: { readonly name: string; readonly username: string };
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
  /** "Changed by …", on a field somebody else changed. */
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
   * write somebody else made since is never overwritten unseen: the server refuses the change, the panel shows their values
   * with "Changed by …" on each field they changed and a toast naming those fields; where the person had changed the same
   * field, the toast offers Use mine, which sends the person's value again against the item as it now is. A change that
   * touched none of their fields is sent again at once.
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
        const { theirs, both } = conflictOf(outcome.shown, outcome.current, request, shown);
        if (both.length === 0) change(outcome.current, shown, request, again);
        if (theirs.length > 0)
          said(outcome.current, theirs, both.length === 0 ? null : { shown, request, again });
      }
      // A finish or a reopen can change the project's health: the overview, which the header and sidebar read, is asked again.
      void client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'overview'] });
    });
  };

  /** Another person's write, said: who, on each field they changed, and Use mine when the person's change was refused. */
  const said = (
    current: SnapshotItem,
    theirs: readonly ConflictField[],
    mine: {
      readonly shown: Shown;
      readonly request: UpdateWorkItemRequest;
      readonly again: ChangeExtras;
    } | null,
  ): void => {
    const by = people.find((person) => person.id === current.updatedBy);
    const name = by?.displayName ?? t('projects.comments.former');
    setConflict({
      itemId: current.id,
      fields: theirs,
      by: { name, username: by?.username ?? name },
    });
    show({
      message: t('projects.panel.conflict', {
        name,
        fields: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
          theirs.map((field) => fieldWord(t, work.fields, field)),
        ),
      }),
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
      conflict !== null && conflict.itemId === itemId && conflict.fields.includes(field) ? (
        <ChangedChip name={conflict.by.name} username={conflict.by.username} />
      ) : null,
    forgetConflict: (): void => {
      setConflict(null);
    },
  };
};
