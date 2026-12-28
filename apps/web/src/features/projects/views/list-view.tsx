/**
 * The List view of a set of work items: one dense row each, as a table of things to do is read — whether it is done, its
 * title and a line of its details, where it stands, who has it, and what can be done to it — so a long list is scanned, not
 * scrolled through cards.
 *
 * - **The keyboard walks the rows**: ↑ and ↓ move between them (Home and End to the ends), Enter opens the row's form, Escape
 *   closes it and focus returns to the row. One row is in the Tab order at a time; Tab from it reaches its own buttons.
 * - **Painted from the server's answer**, not guessed: every change asks, then reads the list again, and a refusal is said
 *   beside its field or in a toast.
 * - **Delete is quiet until it is meant**: a plain mark on every row, its danger tone only under the pointer or focus; the item
 *   goes to the trash at once, said as every delete is (`trash-acts.ts`).
 * - **The details are shown as the text they are**, one line of them: rendering markdown is chat's work.
 */
import { useEffect, useId, useRef, useState } from 'react';
import {
  WORK_ITEM_BODY_MAX,
  type UpdateWorkItemRequest,
  type WorkItem,
  type WorkItemState,
  type WorkspaceMember,
} from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { useI18n } from '../../../i18n/i18n-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { Avatar } from '../../../ui/avatar';
import { Button } from '../../../ui/button';
import { IconButton } from '../../../ui/icon-button';
import { cn } from '../../../ui/cn';
import { Select } from '../../../ui/select';
import { TextField } from '../../../ui/text-field';
import { useWorkspace } from '../../shell/workspace';
import { REFUSED, refusedFields, titleReason, useChange, type ItemField } from '../item-change';
import { bodyProblem, characters, titleProblem } from '../work-item-text';
import type { ItemViewProps } from './item-views';
import { RAISED_CONTAINER, TABLE_HEAD } from '../parts/table-frame';
import { deleteOutcomeOf } from '../delete-outcome';
import { useReadItemsAgain, useSayDeleteOutcome } from '../trash-acts';

interface EditFormProps {
  readonly item: WorkItem;
  readonly members: readonly WorkspaceMember[];
  /** Closes the form: saved, nothing to save, Cancel or Escape. */
  readonly onDone: () => void;
}

const EditForm = ({ item, members, onDone }: EditFormProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const change = useChange();
  const bodyId = useId();
  const assigneeId = useId();
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const [assignee, setAssignee] = useState(item.assigneeId ?? '');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<readonly ItemField[]>([]);
  const known = members.some((member) => member.user.id === item.assigneeId);
  // The title had words: one left with nothing to see is said as it is typed, not only on Save.
  const titleSaid =
    titleReason(t, title, true) ?? (refused.includes('title') ? t(REFUSED.title) : null);
  const bodySaid =
    bodyProblem(body) === 'tooLong'
      ? t('projects.items.body.tooLong', { max: WORK_ITEM_BODY_MAX, count: characters(body) })
      : refused.includes('body')
        ? t(REFUSED.body)
        : null;

  // Opened from Edit, by a key as by a pointer: the caret goes where the editing starts.
  useEffect(() => {
    titleField.current?.focus();
  }, []);

  const save = (): void => {
    // What would be refused is not sent: the reason is beside its field, where focus goes.
    if (titleProblem(title) !== null) {
      titleField.current?.focus();
      return;
    }
    if (bodyProblem(body) !== null) {
      bodyField.current?.focus();
      return;
    }
    const input: UpdateWorkItemRequest = {
      ...(title.trim() === item.title ? {} : { title: title.trim() }),
      // The text is edited as it is stored, so it goes back in the format it was read in: a Markdown description stays
      // Markdown, never read as plain words (D-384).
      ...(body === item.body ? {} : { body, bodyFormat: item.bodyFormat }),
      ...(assignee === (item.assigneeId ?? '')
        ? {}
        : { assigneeId: assignee === '' ? null : assignee }),
    };
    if (Object.keys(input).length === 0) {
      onDone();
      return;
    }
    setBusy(true);
    let named: readonly ItemField[] = [];
    void change(
      () => api.updateWorkItem(workspace.id, item.id, input),
      t('projects.items.updateFailed'),
      (failure) => {
        named = refusedFields(failure);
        setRefused(named);
        return named.length > 0;
      },
    ).then((saved) => {
      setBusy(false);
      if (saved) onDone();
      // Save was disabled while it asked, so focus is put back where the reason is.
      else if (named[0] === 'body') focusOnArrival(bodyField.current);
      else focusOnArrival(titleField.current);
    });
  };

  return (
    <form
      className="flex flex-col gap-3 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        // Escape is Cancel (`UX.md` §7); Shift+Escape stays the page's, and a key that ends a composition is the IME's.
        if (event.key !== 'Escape' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onDone();
      }}
    >
      <TextField
        ref={titleField}
        label={t('projects.items.editTitle')}
        value={title}
        autoComplete="off"
        {...(titleSaid === null ? {} : { error: titleSaid })}
        onChange={(event) => {
          setTitle(event.target.value);
          setRefused((was) => was.filter((field) => field !== 'title'));
        }}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={bodyId} className="text-label text-ink">
          {t('projects.items.editBody')}
        </label>
        <textarea
          ref={bodyField}
          id={bodyId}
          rows={5}
          value={body}
          aria-invalid={bodySaid === null ? undefined : true}
          aria-describedby={bodySaid === null ? `${bodyId}-hint` : `${bodyId}-hint ${bodyId}-error`}
          className={cn(
            'w-full resize-y rounded-md border-hairline bg-surface-100 px-3 py-2 text-body text-ink max-narrow:text-title max-narrow:font-normal',
            bodySaid === null ? 'border-field-edge border-b-field-edge-bottom' : 'border-danger',
          )}
          onChange={(event) => {
            setBody(event.target.value);
            setRefused((was) => was.filter((field) => field !== 'body'));
          }}
        />
        <p id={`${bodyId}-hint`} className="text-caption text-ink-muted">
          {t('projects.items.editBodyHint', { max: format.number(WORK_ITEM_BODY_MAX) })}
        </p>
        {/* Said as `TextField` says a field's error: text with a mark, announced as it appears. */}
        {bodySaid !== null && (
          <p
            id={`${bodyId}-error`}
            role="alert"
            className="flex items-center gap-1 text-caption text-danger-text"
          >
            <Icon name="failed" size="sm" />
            {bodySaid}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={assigneeId} className="text-label text-ink">
          {t('projects.items.editAssignee')}
        </label>
        <Select
          id={assigneeId}
          className="self-start max-narrow:self-stretch"
          value={assignee}
          onChange={(event) => {
            setAssignee(event.target.value);
          }}
        >
          <option value="">{t('projects.items.nobody')}</option>
          {/* Somebody who left stays what the item says, until it is given to somebody else. */}
          {!known && item.assigneeId !== null && (
            <option value={item.assigneeId}>{t('projects.items.assignedFormer')}</option>
          )}
          {members.map((member) => (
            <option key={member.user.id} value={member.user.id}>
              {member.user.displayName}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {t('projects.items.save')}
        </Button>
      </div>
    </form>
  );
};

/** Where an item stands, as a pill: open is neutral, done is the success the work came to. */
const statusTone: Record<WorkItemState, string> = {
  open: 'bg-table-head text-ink-muted',
  done: 'bg-success-subtle text-success-text',
};

/** The rows of the list: what the arrows move between. */
const rowsOf = (list: HTMLElement | null): HTMLElement[] =>
  list === null ? [] : [...list.querySelectorAll<HTMLElement>(':scope > li[data-item-row]')];

/**
 * Where focus goes when an item leaves the list from under it — deleted, or marked into a state the filter hides: the next
 * row, else the one before, else the heading (`UX.md` §2). Read before the change, run as the row is taken away, and only
 * when focus fell to the page with the row, or is still in the closing Delete dialog, whose own return would be to the row's
 * gone button: anywhere else, it stays where the person put it.
 */
const focusAfterLeaving = (
  row: HTMLElement | null,
  heading: React.RefObject<HTMLHeadingElement | null>,
): (() => void) => {
  const neighbours = [row?.nextElementSibling, row?.previousElementSibling];
  return () => {
    if (row === null || row.isConnected) return;
    const active = document.activeElement;
    const kept =
      active instanceof HTMLElement &&
      active !== document.body &&
      active.isConnected &&
      active.closest('[role="dialog"]') === null;
    if (kept) return;
    const next = neighbours.find(
      (neighbour): neighbour is HTMLElement =>
        neighbour instanceof HTMLElement &&
        neighbour.isConnected &&
        neighbour.dataset['itemRow'] !== undefined,
    );
    (next ?? heading.current)?.focus();
  };
};

/** Deletes the item, and says what became of it. A second press while the first is on its way asks nothing: it would find the item gone. */
const useDeleteOnce = (item: WorkItem): (() => Promise<void>) => {
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeWorkFailure();
  const say = useSayDeleteOutcome();
  const readAgain = useReadItemsAgain();
  const underWay = useRef(false);
  return async () => {
    if (underWay.current) return;
    underWay.current = true;
    say(await deleteOutcomeOf(api, workspace.id, item.id), item, describe);
    await readAgain();
    underWay.current = false;
  };
};

interface RowProps {
  readonly item: WorkItem;
  readonly members: readonly WorkspaceMember[];
  readonly canDelete: boolean;
  readonly arrival: ItemViewProps['arrival'];
  /** Whether this row is the one in the Tab order. */
  readonly tabStop: boolean;
  readonly onFocusRow: () => void;
  /** Whether this item's form is the one open: one at a time, so opening another closes this one. */
  readonly editing: boolean;
  readonly onEdit: () => void;
  readonly onEditDone: () => void;
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
}

const Row = ({
  item,
  members,
  canDelete,
  arrival,
  tabStop,
  onFocusRow,
  editing,
  onEdit,
  onEditDone,
  heading,
}: RowProps): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const change = useChange();
  const deleteItem = useDeleteOnce(item);
  const row = useRef<HTMLLIElement>(null);
  // Set by a change that may take the row away; run when it does, after the list is drawn without it.
  const leaving = useRef<(() => void) | null>(null);
  useEffect(() => {
    const pending = leaving;
    return (): void => {
      pending.current?.();
    };
  }, []);
  // Set when the form is closed from inside it; not when it closes because another item's form opened.
  const giveFocusBack = useRef(false);
  useEffect(() => {
    if (editing) {
      giveFocusBack.current = false;
      return;
    }
    if (!giveFocusBack.current) return;
    giveFocusBack.current = false;
    focusOnArrival(row.current);
  }, [editing]);
  const member =
    item.assigneeId === null
      ? undefined
      : members.find((candidate) => candidate.user.id === item.assigneeId)?.user;
  const moved: WorkItemState = item.state === 'open' ? 'done' : 'open';
  const done = item.state === 'done';

  if (editing) {
    return (
      <li
        ref={row}
        data-item-row=""
        tabIndex={-1}
        className="not-first:border-t-hairline border-table-divider"
      >
        <EditForm
          item={item}
          members={members}
          onDone={() => {
            giveFocusBack.current = true;
            onEditDone();
          }}
        />
      </li>
    );
  }
  return (
    <li
      ref={row}
      {...arrival(item.id)}
      data-item-row=""
      tabIndex={tabStop ? 0 : -1}
      aria-label={t('projects.items.rowLabel', {
        title: item.title,
        state: t(`projects.items.state.${item.state}`),
        assignee:
          item.assigneeId === null
            ? t('projects.items.nobody')
            : (member?.displayName ?? t('projects.items.assignedFormer')),
      })}
      onFocus={(event) => {
        if (event.target === event.currentTarget) onFocusRow();
      }}
      onKeyDown={(event) => {
        // The row's own keys; a key on one of its buttons is the button's.
        if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          onEdit();
        }
      }}
      className={cn(
        'group flex items-start gap-3 px-4 py-3 not-first:border-t-hairline border-table-divider transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus data-arrived:animate-arrive max-narrow:flex-wrap',
      )}
    >
      <IconButton
        label={t(done ? 'projects.items.reopenOf' : 'projects.items.markDoneOf', {
          title: item.title,
        })}
        tooltip={t(done ? 'projects.items.reopen' : 'projects.items.markDone')}
        glyph={done ? 'task-done' : 'task-open'}
        aria-pressed={done}
        onClick={() => {
          leaving.current = focusAfterLeaving(row.current, heading);
          void change(
            () => api.updateWorkItem(workspace.id, item.id, { state: moved }),
            t('projects.items.updateFailed'),
          );
        }}
        className={
          done ? 'text-table-success-text aria-pressed:text-table-success-text' : undefined
        }
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0 py-1">
        <span
          className={cn(
            'text-body font-medium break-words wrap-anywhere',
            done ? 'text-ink-muted line-through' : 'text-ink',
          )}
        >
          {item.title}
        </span>
        {item.body !== '' && (
          <span className="line-clamp-1 text-caption text-ink-muted wrap-anywhere">
            {item.body}
          </span>
        )}
      </div>
      <div className="flex w-1/3 shrink-0 items-center gap-3 py-1 max-narrow:order-last max-narrow:w-full max-narrow:pl-12">
        <span className="w-16 shrink-0">
          <span
            className={cn(
              'inline-flex h-badge items-center rounded-pill px-2 text-caption font-medium',
              statusTone[item.state],
            )}
          >
            {t(`projects.items.state.${item.state}`)}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2 text-caption text-ink-muted">
          {item.assigneeId === null ? (
            <span className="text-ink-muted">{t('projects.items.nobody')}</span>
          ) : member === undefined ? (
            <span className="truncate">{t('projects.items.assignedFormer')}</span>
          ) : (
            <>
              <Avatar size="sm" name={member.displayName} username={member.username} />
              <span className="truncate">{member.displayName}</span>
            </>
          )}
        </span>
      </div>
      <div className="flex w-16 shrink-0 items-center justify-end max-narrow:w-auto">
        <IconButton
          label={t('projects.items.editOf', { title: item.title })}
          tooltip={t('projects.items.edit')}
          glyph="edit"
          onClick={onEdit}
        />
        {canDelete && (
          <IconButton
            label={t('projects.items.deleteOf', { title: item.title })}
            tooltip={t('projects.items.delete')}
            glyph="delete"
            onClick={() => {
              leaving.current = focusAfterLeaving(row.current, heading);
              void deleteItem();
            }}
            // Quiet at rest on every row; its danger tone only where it is about to be used.
            className="hover:bg-danger-subtle hover:text-danger-text focus-visible:text-table-danger-text"
          />
        )}
      </div>
    </li>
  );
};

const ListView = ({
  items,
  members,
  canDelete,
  arrival,
  label,
  scope,
  heading,
}: ItemViewProps): React.JSX.Element => {
  const { t } = useI18n();
  const list = useRef<HTMLUListElement>(null);
  // The one item whose form is open, in the list it was opened in: another list shows none.
  const [editing, setEditing] = useState<{ readonly id: string; readonly scope: string } | null>(
    null,
  );
  const editingId = editing?.scope === scope ? editing.id : null;
  // The row in the Tab order: the last one focused while it is still listed, else the first.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const tabStopId = items.some((item) => item.id === focusedId)
    ? focusedId
    : (items[0]?.id ?? null);

  return (
    <section className={cn('flex flex-col overflow-hidden', RAISED_CONTAINER)}>
      {/* The columns' names, as a table's head is read by the eye; each row says them again to a screen reader. */}
      <div
        aria-hidden="true"
        className={cn(
          'flex items-center gap-3 px-4 py-2 text-caption font-medium text-ink-muted max-narrow:hidden',
          TABLE_HEAD,
        )}
      >
        <span className="w-8 shrink-0" />
        <span className="min-w-0 flex-1">{t('projects.items.column.item')}</span>
        <span className="flex w-1/3 shrink-0 items-center gap-3">
          <span className="w-16 shrink-0">{t('projects.items.column.status')}</span>
          <span className="min-w-0 flex-1">{t('projects.items.editAssignee')}</span>
        </span>
        <span className="w-16 shrink-0" />
      </div>
      <ul
        ref={list}
        aria-label={label}
        onKeyDown={(event) => {
          const rows = rowsOf(list.current);
          const at = rows.findIndex((row) => row === event.target);
          if (at === -1) return;
          const to =
            event.key === 'ArrowDown'
              ? Math.min(at + 1, rows.length - 1)
              : event.key === 'ArrowUp'
                ? Math.max(at - 1, 0)
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? rows.length - 1
                    : null;
          if (to === null) return;
          event.preventDefault();
          rows[to]?.focus();
        }}
      >
        {items.map((item) => (
          <Row
            key={item.id}
            item={item}
            members={members}
            canDelete={canDelete(item)}
            arrival={arrival}
            tabStop={item.id === tabStopId}
            onFocusRow={() => {
              setFocusedId(item.id);
            }}
            editing={item.id === editingId}
            onEdit={() => {
              setEditing({ id: item.id, scope });
            }}
            onEditDone={() => {
              // A save that lands after another item's form was opened leaves that one open.
              setEditing((open) => (open?.id === item.id ? null : open));
            }}
            heading={heading}
          />
        ))}
      </ul>
    </section>
  );
};

export default ListView;
