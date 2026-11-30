/**
 * The work items with no project (D-364; every issue of D-254, which projects absorbed, is one): a workspace's list of
 * things to do \u2014 make one, mark it done or open again, change its title, details and assignee, delete it.
 *
 * - **Painted from the server's answer**, not guessed: every change asks, then reads the list again, and a refusal
 *   is a toast that says why.
 * - **Delete is offered to the one who made the item and to the workspace's owners and admins**, the rule the server
 *   holds (`features/projects/work-items.ts`); anyone else is not shown the button.
 * - **The details are shown as the text they are**, a few lines of them: rendering markdown is chat's work, and the
 *   module does not borrow it.
 *
 * This file is the module's chunk (`manifest.ts`): nothing the shell loads first imports it, and `budget:web` looks for
 * `PROJECTS_SCREEN` in the initial chunks.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import {
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_TITLE_MAX,
  type WorkItem,
  type WorkItemPage,
  type WorkItemState,
  type UpdateWorkItemRequest,
  type WorkspaceMember,
} from '@purlay/types';
import { Icon, type GlyphName } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { MessageKey, Translate } from '../../i18n/types';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useArrivals, type ArrivalProps } from '../../ui/arrival';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import {
  ListCard,
  ListColumn,
  ListFilter,
  ListSkeleton,
  listRowClasses,
  ListHeader,
} from '../../ui/list-column';
import { Select } from '../../ui/select';
import { ErrorState, GlyphEmptyState } from '../../ui/states';
import { TextField } from '../../ui/text-field';
import { useToast } from '../../ui/toast';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { NavToggle } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { IssuesRedirect } from './issues-redirect';
import { OverviewScreen } from './overview-screen';
import type { ProjectsScreens } from './manifest';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import {
  SAID_WHILE_TYPING,
  bodyProblem,
  characters,
  titleProblem,
  type TitleProblem,
} from './work-item-text';

/** What `budget:web` looks for in the initial chunks: this screen's code must never be among them. */
export const PROJECTS_SCREEN = 'screen-of-the-projects-module';

const FILTERS = ['all', 'open', 'done'] as const;
type Filter = (typeof FILTERS)[number];

/** The filter an address names; All for anything else. */
export const filterIn = (search: string): Filter => {
  const named = new URLSearchParams(search).get('state');
  return FILTERS.find((filter) => filter === named) ?? 'all';
};

const pagesKey = (workspaceId: string, filter: Filter): readonly unknown[] => [
  ...keys.workItems(workspaceId),
  'pages',
  filter,
];

const useWorkItems = (
  workspaceId: string,
  filter: Filter,
): UseInfiniteQueryResult<InfiniteData<WorkItemPage>> => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: pagesKey(workspaceId, filter),
    queryFn: ({ pageParam, signal }) =>
      api.workItems(
        workspaceId,
        {
          project: 'none',
          ...(filter === 'all' ? {} : { state: filter }),
          ...(pageParam === undefined ? {} : { before: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
};

/**
 * Asks, reads the list again either way, and says why when the server refused: in a toast, unless the
 * form that asked says it beside the field it concerns (`saidInPlace` answers whether it did).
 */
const useChange = (): ((
  ask: () => Promise<unknown>,
  failed: string,
  saidInPlace?: (failure: unknown) => boolean,
) => Promise<boolean>) => {
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  return async (ask, failed, saidInPlace) => {
    try {
      await ask();
      return true;
    } catch (failure) {
      if (saidInPlace?.(failure) !== true) show({ message: `${failed} ${describe(failure)}` });
      return false;
    } finally {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    }
  };
};

type ItemField = 'title' | 'body';

/**
 * What is wrong with a field the server refused, by the field it names. The server's own words are for a
 * log (`data/failure.ts`); the rule each field breaks is the contract's (`name` and `plain-text`).
 */
const REFUSED = {
  title: 'projects.items.titleInvalid',
  body: 'projects.items.bodyInvalid',
} as const satisfies Readonly<Record<ItemField, MessageKey>>;

/** The fields of an item a refusal names, title first; none for any other failure. */
const refusedFields = (failure: unknown): readonly ItemField[] =>
  isApiError(failure) && failure.code === 'VALIDATION_FAILED'
    ? (['title', 'body'] as const).filter((field) => field in failure.fields)
    : [];

/** The sentence for each thing a title may be refused for, but its length, which says the count. */
const TITLE_REASON = {
  lineBreak: 'projects.items.title.lineBreak',
  tab: 'projects.items.title.tab',
  direction: 'projects.items.title.direction',
  control: 'projects.items.title.control',
  unsaveable: 'projects.items.titleInvalid',
  empty: 'projects.items.title.empty',
  blank: 'projects.items.title.blank',
  invisible: 'projects.items.title.invisible',
} as const satisfies Readonly<Record<Exclude<TitleProblem, 'tooLong'>, MessageKey>>;

/**
 * What is wrong with the title typed, said before anything is sent; null when nothing is, or nothing yet:
 * a title with nothing to see is only said once the person has tried to send it (`tried`).
 */
const titleReason = (t: Translate, typed: string, tried: boolean): string | null => {
  const problem = titleProblem(typed);
  if (problem === null || (!tried && !SAID_WHILE_TYPING.has(problem))) return null;
  return problem === 'tooLong'
    ? t('projects.items.title.tooLong', {
        max: WORK_ITEM_TITLE_MAX,
        count: characters(typed.trim()),
      })
    : t(TITLE_REASON[problem]);
};

const NewWorkItem = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useApi();
  const change = useChange();
  const field = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState(false);
  const problem = titleReason(t, title, tried) ?? (refused ? t(REFUSED.title) : null);
  return (
    // The button stands level with the field, not with the foot of its column, so a reason appearing under the
    // field does not move it; on a narrow window they stack and the reason sits between them.
    <form
      className="flex items-start gap-3 max-narrow:flex-col max-narrow:items-stretch"
      onSubmit={(event) => {
        event.preventDefault();
        if (titleProblem(title) !== null) {
          setTried(true);
          field.current?.focus();
          return;
        }
        setBusy(true);
        void change(
          () => api.createWorkItem(workspace.id, { title: title.trim() }),
          t('projects.items.new.failed'),
          (failure) => {
            if (!refusedFields(failure).includes('title')) return false;
            setRefused(true);
            return true;
          },
        ).then((made) => {
          if (made) {
            setTitle('');
            setTried(false);
          }
          setBusy(false);
          // A refused title is put right in its field, where its reason is.
          if (!made) field.current?.focus();
        });
      }}
    >
      <div className="min-w-0 flex-1">
        <TextField
          ref={field}
          label={t('projects.items.new.title')}
          placeholder={t('projects.items.new.placeholder')}
          value={title}
          autoComplete="off"
          {...(problem === null ? {} : { error: problem })}
          onChange={(event) => {
            setTitle(event.target.value);
            setRefused(false);
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        {/* As tall as the field's label, so the button lines up with the field itself. */}
        <span aria-hidden="true" className="text-label max-narrow:hidden">
          &nbsp;
        </span>
        <Button type="submit" variant="primary" glyph="add" busy={busy} disabled={title === ''}>
          {t('projects.items.new.add')}
        </Button>
      </div>
    </form>
  );
};

interface EditFormProps {
  readonly item: WorkItem;
  readonly members: readonly WorkspaceMember[];
  /** Closes the form: saved, nothing to save, Cancel or Escape. */
  readonly onDone: () => void;
}

const EditForm = ({ item, members, onDone }: EditFormProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const api = useApi();
  const change = useChange();
  const bodyId = useId();
  const assigneeId = useId();
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const [assignee, setAssignee] = useState(item.assigneeId ?? '');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<readonly ItemField[]>([]);
  const known = members.some((member) => member.user.id === item.assigneeId);
  const titleSaid =
    titleReason(t, title, tried) ?? (refused.includes('title') ? t(REFUSED.title) : null);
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
      setTried(true);
      titleField.current?.focus();
      return;
    }
    if (bodyProblem(body) !== null) {
      bodyField.current?.focus();
      return;
    }
    const input: UpdateWorkItemRequest = {
      ...(title.trim() === item.title ? {} : { title: title.trim() }),
      ...(body === item.body ? {} : { body }),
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
      else if (named[0] === 'body') bodyField.current?.focus();
      else titleField.current?.focus();
    });
  };

  return (
    <form
      className="flex flex-col gap-3 px-5 py-3 max-narrow:px-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        // Escape is Cancel (`UX.md` §7); Shift+Escape stays the page's, and a key that ends a composition is the IME's.
        if (event.key !== 'Escape' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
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
            bodySaid === null ? 'border-border-strong' : 'border-danger',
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
const statusPillClasses =
  'inline-flex h-badge shrink-0 items-center gap-1 rounded-pill px-2 text-caption font-medium';
const statusTone: Record<WorkItemState, string> = {
  open: 'bg-surface-200 text-ink-muted',
  done: 'bg-success-subtle text-success-text',
};
/** One mark for each status, on its pill and on the button that moves an item to it. */
const statusGlyph: Record<WorkItemState, GlyphName> = { open: 'projects', done: 'resolved' };

interface RowProps {
  readonly item: WorkItem;
  readonly members: readonly WorkspaceMember[];
  readonly canDelete: boolean;
  /** Drawn arriving once, when this item was just added to the list on screen. */
  readonly arrival: ArrivalProps;
  /** Whether this item's form is the one open: one at a time, so opening another closes this one. */
  readonly editing: boolean;
  readonly onEdit: () => void;
  readonly onEditDone: () => void;
  /** The screen's heading: where focus goes when the last item leaves the list under it. */
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
}

/**
 * Where focus goes when an item leaves the list from under it \u2014 deleted, or marked into a state the
 * filter hides: the next item's first control, else the one before's, else the heading (`UX.md` §2, as
 * Followed conversations does). Read before the change, run as the row is taken away, and only
 * when focus fell to the page with the row, or is still in the closing Delete dialog, whose own return
 * would be to the row's gone button: anywhere else, it stays where the person put it.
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
    const next = neighbours
      .find((neighbour) => neighbour?.isConnected === true)
      ?.querySelector<HTMLElement>('button');
    (next ?? heading.current)?.focus();
  };
};

const Row = ({
  item,
  members,
  canDelete,
  arrival,
  editing,
  onEdit,
  onEditDone,
  heading,
}: RowProps): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useApi();
  const change = useChange();
  const [asking, setAsking] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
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
    editButton.current?.focus();
  }, [editing]);
  const assignee =
    item.assigneeId === null
      ? null
      : (members.find((member) => member.user.id === item.assigneeId)?.user.displayName ?? null);
  const moved: WorkItemState = item.state === 'open' ? 'done' : 'open';

  if (editing) {
    return (
      <li ref={row} className={listRowClasses}>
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
    <li ref={row} {...arrival} className={cn(listRowClasses, 'data-arrived:animate-arrive')}>
      <div className="flex flex-col gap-1 px-5 py-3 max-narrow:px-4">
        <div className="flex items-baseline gap-3">
          <h2
            className={
              item.state === 'done'
                ? 'min-w-0 flex-1 text-body font-semibold text-ink-muted line-through'
                : 'min-w-0 flex-1 text-body font-semibold text-ink'
            }
          >
            {item.title}
          </h2>
          <span className={cn(statusPillClasses, statusTone[item.state])}>
            <Icon name={statusGlyph[item.state]} size="sm" />
            {t(`projects.items.state.${item.state}`)}
          </span>
        </div>
        {item.body !== '' && (
          <p className="line-clamp-3 whitespace-pre-wrap text-body text-ink-muted">{item.body}</p>
        )}
        {item.assigneeId !== null && (
          <p className="text-caption text-ink-muted">
            {assignee === null
              ? t('projects.items.assignedFormer')
              : t('projects.items.assignedTo', { name: assignee })}
          </p>
        )}
        {/* Ghost buttons have no edge: drawn out by their inset, their glyphs stand under the title's first letter. */}
        <div className="-ml-3 flex flex-wrap gap-1 pt-1">
          <Button
            variant="ghost"
            glyph={statusGlyph[moved]}
            aria-label={t(
              item.state === 'open' ? 'projects.items.markDoneOf' : 'projects.items.reopenOf',
              { title: item.title },
            )}
            onClick={() => {
              leaving.current = focusAfterLeaving(row.current, heading);
              void change(
                () => api.updateWorkItem(workspace.id, item.id, { state: moved }),
                t('projects.items.updateFailed'),
              );
            }}
          >
            {t(item.state === 'open' ? 'projects.items.markDone' : 'projects.items.reopen')}
          </Button>
          <Button
            ref={editButton}
            variant="ghost"
            glyph="edit"
            aria-label={t('projects.items.editOf', { title: item.title })}
            onClick={onEdit}
          >
            {t('projects.items.edit')}
          </Button>
          {canDelete && (
            <Button
              variant="dangerQuiet"
              glyph="delete"
              aria-label={t('projects.items.deleteOf', { title: item.title })}
              onClick={() => {
                setAsking(true);
              }}
            >
              {t('projects.items.delete')}
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.items.deleteTitle')}
        description={t('projects.items.deleteBody')}
        confirmLabel={t('projects.items.delete')}
        confirmGlyph="delete"
        onConfirm={() => {
          leaving.current = focusAfterLeaving(row.current, heading);
          void change(
            () => api.deleteWorkItem(workspace.id, item.id),
            t('projects.items.deleteFailed'),
          );
        }}
      />
    </li>
  );
};

export const NoProjectScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate, search } = useRoute();
  const { user } = useSession();
  const role = useWorkspaceRole();
  const filter = filterIn(search);
  const query = useWorkItems(workspace.id, filter);
  const members = useMembers(workspace.id).data ?? [];
  const items = useMemo(() => (query.data?.pages ?? []).flatMap((page) => page.data), [query.data]);
  const admin = role === 'owner' || role === 'admin';
  const heading = useRef<HTMLHeadingElement>(null);
  // The one item whose form is open, under the filter it was opened in: another filter shows none.
  const [editing, setEditing] = useState<{ readonly id: string; readonly filter: Filter } | null>(
    null,
  );
  const editingId = editing?.filter === filter ? editing.id : null;
  // An item just added rises into the list where it now stands; the first page, and a filter's, are not arrivals.
  const arrival = useArrivals(
    query.data === undefined ? undefined : items.map((item) => item.id),
    filter,
  );

  let body: React.JSX.Element;
  if (query.isPending) {
    body = <ListSkeleton label={t('projects.items.loading')} />;
  } else if (query.isError && query.data === undefined) {
    body = (
      <ErrorState
        framed
        title={t('projects.items.error.title')}
        body={t('projects.items.error.body')}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  } else if (items.length === 0) {
    body = (
      <GlyphEmptyState
        glyph="projects"
        tone="accent"
        title={t(`projects.items.empty.${filter}`)}
        body={t('projects.items.empty.body')}
      />
    );
  } else {
    body = (
      <>
        <ListCard label={t('projects.none.title')}>
          {items.map((item) => (
            <Row
              key={item.id}
              arrival={arrival(item.id)}
              item={item}
              members={members}
              canDelete={admin || item.createdBy === user.id}
              editing={item.id === editingId}
              onEdit={() => {
                setEditing({ id: item.id, filter });
              }}
              onEditDone={() => {
                // A save that lands after another item's form was opened leaves that one open.
                setEditing((open) => (open?.id === item.id ? null : open));
              }}
              heading={heading}
            />
          ))}
        </ListCard>
        {query.hasNextPage && (
          <div className="flex justify-center">
            <Button
              variant="secondary"
              busy={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {t('projects.items.more')}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div data-screen={PROJECTS_SCREEN} className="flex min-h-0 flex-1 flex-col">
      <ListHeader>
        <div data-header-title="" className="flex min-w-0 flex-1 items-center gap-2">
          <NavToggle />
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 text-ink-subtle max-narrow:hidden"
          >
            <Icon name="projects" size="lg" />
          </span>
          <h1 ref={heading} tabIndex={-1} className="whitespace-nowrap text-heading text-ink">
            {t('projects.none.title')}
          </h1>
        </div>
      </ListHeader>
      <ListColumn>
        <NewWorkItem />
        <ListFilter
          label={t('projects.items.filter')}
          value={filter}
          choices={FILTERS.map((choice) => ({
            value: choice,
            label: t(`projects.items.filter.${choice}`),
          }))}
          onChange={(choice) => {
            navigate(
              choice === 'all'
                ? href('projectsNone', { slug: workspace.slug })
                : `${href('projectsNone', { slug: workspace.slug })}?state=${choice}`,
            );
          }}
        />
        {body}
      </ListColumn>
    </div>
  );
};

/** What the manifest's `load` reads: the screen of each of the module's routes. */
export const screens: ProjectsScreens = {
  projectsOverview: OverviewScreen,
  projectsNone: NoProjectScreen,
  issuesRedirect: IssuesRedirect,
};
