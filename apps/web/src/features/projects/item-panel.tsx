/**
 * An item, in the project's right panel (design §6.10; approved design, 2026-11-30): 540px over the work area, no dimming
 * behind it, sliding in from the window's edge; full width on a phone. Its head says where it is (stage › parent › its key),
 * Follow, Copy link, More and Close; then its title, its properties (status, assignee, due, start, estimate, priority,
 * stage), its description, its sub-items with how many are done, and its activity: its making and its comments.
 *
 * - **Every edit is shown at once** (`optimistic-change.ts`), and a refusal is said here with the reason.
 * - **Somebody else's change is said**: when an answer shows another person changed a field while this panel showed an older
 *   value, the field says "Changed by …" and a toast offers **Use mine**, which sends back the value that was shown.
 * - **Escape closes it**, focus going back to the item's row or card.
 *
 * A chunk of its own: the project screen asks for it the first time an item is opened.
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_DEPTH_MAX,
  WORK_ITEM_PRIORITIES,
  itemKeyOf,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type WorkItem,
  type WorkItemPriority,
} from '@purlay/types';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { projectItemHref } from '../../router/project-addresses';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import { useReducedMotion } from '../../ui/reduced-motion';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useWorkToast } from './parts/work-toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useCopier } from '../content/content-ports';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { mineOf } from './conflict';
import { FollowButton } from './follow-button';
import { useCanDelete } from './item-change';
import { useOptimisticChanges, type ChangeOutcome } from './optimistic-change';
import { useProjectOverview } from './overview-query';
import { DOT_TEXT, PriorityMark, StatusGlyph, hueOfTone, pillLook } from './parts/pill';
import { Face } from './parts/face';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './parts/work-menu';
import { shortDay, daysFrom } from './health-words';
import { patchSnapshot, removeFromSnapshot, snapshotItemOf } from './project-store';
import { allowedParents, branchOf, refusalWords } from './project-work';
import { useProjectsApi } from './projects-api';
import { bodyProblem, characters, titleProblem } from './work-item-text';
import type { ProjectWork } from './views/project-views';

const ItemComments = lazy(() => import('./item-comments'));

/** The words for a field another person changed, as the answer names it. */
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
};

/** A sub-menu's card, as the design's menu draws it. */
const subContentClasses =
  'work-type z-popover max-h-palette-list min-w-menu overflow-y-auto rounded-xl bg-table-surface p-1 text-ink shadow-float-edge data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';
const subItemClasses =
  'flex h-control w-full cursor-pointer items-center gap-2-5 rounded-md px-2-5 text-left text-control font-normal text-ink outline-none data-[highlighted]:bg-table-hover data-[state=open]:bg-table-hover';

/** The ancestors of an item, top first. */
const ancestorsOf = (items: readonly SnapshotItem[], item: SnapshotItem): SnapshotItem[] => {
  const chain: SnapshotItem[] = [];
  let parentId = item.parentId;
  while (parentId !== null) {
    const parent = items.find((each) => each.id === parentId);
    if (parent === undefined) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
};

/** Minutes as the design writes them: 6h, 1h 30m, 45m. */
const timeWords = (t: ReturnType<typeof useI18n>['t'], minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t('projects.panel.minutes', { minutes: rest });
  return rest === 0
    ? t('projects.panel.hours', { hours })
    : t('projects.panel.hoursMinutes', { hours, minutes: rest });
};

/** A property's row: its name with its glyph in the 112px column, its value beside it. */
const Prop = ({
  glyph,
  label,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex">
    <dt className="flex h-8 w-props-label shrink-0 items-center gap-2 text-control font-normal text-ink-tertiary max-phone:w-props-label-narrow">
      <WorkGlyph name={glyph} size="sm" />
      {label}
    </dt>
    <dd className="m-0 flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-2">{children}</dd>
  </div>
);

/** A property's value that opens its choices: the design's quiet button, its fill only under the pointer. */
const propButtonClasses =
  '-ml-2 inline-flex min-h-7 items-center gap-2 rounded-segment px-2 py-0-5 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover data-[state=open]:bg-table-hover';

/** The amber note beside a field another person changed. */
const ChangedChip = ({
  name,
  username,
}: {
  readonly name: string;
  readonly username: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="inline-flex h-5-5 animate-fade-in items-center gap-1-5 rounded-pill bg-pill-amber-bg pr-2 pl-1 text-pill text-pill-amber-ink">
      <Face name={name} username={username} size="xs" />
      {t('projects.panel.changedBy', { name })}
    </span>
  );
};

/** The title, changed in place: Enter or leaving the field saves it, Escape puts it back. */
const TitleField = ({
  item,
  onChange,
}: {
  readonly item: SnapshotItem;
  readonly onChange: (title: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  useEffect(() => {
    setTitle(item.title);
  }, [item.title]);
  const problem = titleProblem(title);
  const save = (): void => {
    if (problem !== null || title.trim() === item.title) {
      if (problem !== null) setTitle(item.title);
      return;
    }
    onChange(title.trim());
  };
  return (
    <label className="block">
      <VisuallyHidden>{t('projects.items.editTitle')}</VisuallyHidden>
      <textarea
        rows={1}
        value={title}
        spellCheck={false}
        onChange={(event) => {
          setTitle(event.target.value.replace(/[\r\n]+/g, ' '));
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape' && title !== item.title) {
            event.stopPropagation();
            setTitle(item.title);
          }
        }}
        className="-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 py-0-5 text-panel-title text-ink outline-none transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus"
      />
    </label>
  );
};

/** The description, as text: saved by its button, not on every key. */
const Description = ({ item }: { readonly item: WorkItem }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const id = useId();
  const [body, setBody] = useState(item.body);
  const [busy, setBusy] = useState(false);
  const tooLong = bodyProblem(body) === 'tooLong';
  return (
    <section aria-labelledby={id} className="mt-7">
      <div className="mb-2 flex items-center gap-2">
        <h3 id={id} className="m-0 text-control font-semibold text-ink">
          {t('projects.panel.description')}
        </h3>
      </div>
      <textarea
        aria-labelledby={id}
        value={body}
        placeholder={t('projects.panel.description.placeholder')}
        aria-invalid={tooLong ? true : undefined}
        aria-describedby={tooLong ? `${id}-hint` : undefined}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        className={cn(
          '-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 text-prose text-ink-secondary outline-none placeholder:text-ink-tertiary transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus',
          tooLong && 'shadow-title-focus',
        )}
      />
      {tooLong && (
        <p id={`${id}-hint`} role="alert" className="mt-1-5 text-meta text-pill-red-ink">
          {t('projects.items.body.tooLong', { max: WORK_ITEM_BODY_MAX, count: characters(body) })}
        </p>
      )}
      {body !== item.body && (
        <div className="mt-2 flex justify-end">
          <WorkButton
            tier="primary"
            small
            disabled={tooLong || busy}
            aria-busy={busy || undefined}
            onClick={() => {
              setBusy(true);
              api
                .updateWorkItem(workspace.id, item.id, { body })
                .then(async () => {
                  await client.invalidateQueries({
                    queryKey: [...keys.workItems(workspace.id), 'one', item.id],
                  });
                })
                .catch((failure: unknown) => {
                  show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
                })
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            {t('projects.panel.description.save')}
          </WorkButton>
        </div>
      )}
    </section>
  );
};

/** A status's hue and shape, as the project names them. */
const statusLook = (
  work: ProjectWork,
  statusId: string,
): {
  readonly name: string;
  readonly hue: ReturnType<typeof hueOfTone>;
  readonly shape: 'dashed' | 'half' | 'three_quarters' | 'check';
} => {
  const status = work.project.statuses.find((each) => each.id === statusId);
  return {
    name: status?.name ?? '',
    hue: hueOfTone(status?.tone ?? 'neutral'),
    shape: status?.glyph ?? 'dashed',
  };
};

/** Its sub-items: how many are done, a bar, each a row that opens in the panel; Add where a level is left. */
const SubItems = ({
  work,
  item,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const id = useId();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const children = work.items.filter((each) => each.parentId === item.id);
  const done = children.filter((child) => child.state === 'done').length;
  const canAdd =
    item.depth < WORK_ITEM_DEPTH_MAX && item.state === 'open' && work.project.archivedAt === null;
  if (children.length === 0 && !canAdd) return null;
  const share = children.length === 0 ? 0 : Math.round((done / children.length) * 100);
  return (
    <section aria-labelledby={id} className="mt-7">
      <div className="mb-2 flex items-center gap-2">
        <h3 id={id} className="m-0 text-control font-semibold text-ink">
          {t('projects.panel.children')}
        </h3>
        {children.length > 0 && (
          <span className="text-meta-loose text-ink-tertiary tabular-nums">
            {t('projects.panel.subItemsDone', { done, count: children.length })}
          </span>
        )}
        {canAdd && (
          <WorkIconButton
            glyph="plus"
            label={t('projects.panel.addChild')}
            className="ml-auto"
            onClick={() => {
              setAdding(true);
            }}
          />
        )}
      </div>
      {children.length > 0 && (
        <>
          <div
            aria-hidden="true"
            className="mb-2 h-1 w-full overflow-hidden rounded-bar bg-surface-well"
          >
            <i
              className="block h-full rounded-bar bg-accent"
              style={{ width: `${String(share)}%` }}
            />
          </div>
          <ul className="m-0 border-t-hairline border-table-divider p-0">
            {children.map((child) => {
              const look = statusLook(work, child.statusId);
              const assignee = work.members.find(
                (member) => member.user.id === child.assigneeId,
              )?.user;
              const late =
                child.state !== 'done' && child.dueOn !== null && child.dueOn < work.today;
              return (
                <li key={child.id} className="list-none">
                  <button
                    type="button"
                    data-sub-item=""
                    onClick={() => {
                      work.open(child.id);
                    }}
                    className="flex min-h-10 w-full items-center gap-2-5 border-b-hairline border-table-divider px-1 text-left text-counter font-normal transition-colors duration-hover ease-standard hover:bg-table-hover"
                  >
                    <span className={DOT_TEXT[look.hue]}>
                      <StatusGlyph shape={look.shape} size="sm" />
                    </span>
                    <VisuallyHidden>{`${look.name}: `}</VisuallyHidden>
                    <span className="min-w-12 shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                      {itemKeyOf(work.project.key, child.number)}
                    </span>
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate max-phone:whitespace-normal',
                        child.state === 'done' ? 'text-ink-tertiary' : 'text-ink',
                      )}
                    >
                      {child.title}
                    </span>
                    {child.dueOn !== null && (
                      <span
                        className={cn(
                          'shrink-0 text-meta-loose whitespace-nowrap tabular-nums',
                          late ? 'font-medium text-pill-red-ink' : 'text-ink-secondary',
                        )}
                      >
                        {shortDay(locale, child.dueOn)}
                      </span>
                    )}
                    {assignee !== undefined && (
                      <Face
                        name={assignee.displayName}
                        username={assignee.username}
                        size="sm"
                        label={assignee.displayName}
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {adding && (
        <form
          className="mt-2 flex h-11 items-center gap-2 rounded-md bg-table-surface px-2 shadow-title-focus-inset"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || titleProblem(title) !== null) return;
            setBusy(true);
            api
              .createWorkItem(workspace.id, {
                title: title.trim(),
                projectId: work.project.id,
                parentId: item.id,
              })
              .then(async (made) => {
                setTitle('');
                const row = snapshotItemOf(made);
                if (row !== null) patchSnapshot(client, workspace.id, work.project.id, row);
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({
                  message: `${t('projects.items.new.failed')} ${refusalWords(t, describe, failure, work.project, work.items, item)}`,
                });
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          <WorkGlyph name="task" className="text-ink-tertiary" />
          <label className="min-w-0 flex-1">
            <VisuallyHidden>{t('projects.panel.addChild')}</VisuallyHidden>
            <input
              // The field is what Add sub-item asked for: it takes focus when it appears.
              autoFocus
              value={title}
              autoComplete="off"
              aria-busy={busy}
              placeholder={t('projects.panel.addChild.placeholder')}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setAdding(false);
                  setTitle('');
                }
              }}
              className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
            />
          </label>
        </form>
      )}
    </section>
  );
};

/** A sub-menu of the More menu: a label, then its choices. */
const SubMenu = ({
  glyph,
  label,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.Sub>
    <RadixMenu.SubTrigger className={subItemClasses}>
      <WorkGlyph name={glyph} className="text-ink-tertiary" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <WorkGlyph name="chevron-right" size="sm" className="text-ink-tertiary" />
    </RadixMenu.SubTrigger>
    <RadixMenu.Portal>
      <RadixMenu.SubContent className={subContentClasses} sideOffset={4} collisionPadding={8}>
        {children}
      </RadixMenu.SubContent>
    </RadixMenu.Portal>
  </RadixMenu.Sub>
);

interface Conflict {
  readonly itemId: string;
  readonly fields: readonly string[];
  readonly by: { readonly name: string; readonly username: string };
}

const ItemPanel = ({
  itemId,
  work,
  onClose,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const reduced = useReducedMotion();
  const canDelete = useCanDelete();
  const copy = useCopier();
  const { show } = useWorkToast();
  const heading = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [editingDue, setEditingDue] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [moved, setMoved] = useState<{ words: string; projectId: string; name: string } | null>(
    null,
  );
  const row = work.items.find((each) => each.id === itemId);
  const full = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  const overview = useProjectOverview();
  const changes = useOptimisticChanges(work.project.id, () => undefined);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    setConflict(null);
    setRefusal(null);
  }, [itemId]);

  const close = (): void => {
    if (reduced) onClose();
    else setLeaving(true);
  };
  const parents = useMemo(
    () => (row === undefined ? [] : allowedParents(work.project, work.items, row)),
    [row, work.project, work.items],
  );

  /**
   * A change made here: shown at once, sent, and its answer read — a refusal said in the panel, another person's change of
   * a field this panel showed older said beside the field with Use mine.
   */
  const change = (
    item: SnapshotItem,
    shown: Parameters<ProjectWork['change']>[1],
    request: UpdateWorkItemRequest,
  ): void => {
    setRefusal(null);
    void changes.change(item.id, shown, request).then((outcome: ChangeOutcome) => {
      if (outcome.kind === 'refused') {
        setRefusal(refusalWords(t, describe, outcome.failure, work.project, work.items, item));
      } else if (
        outcome.changedElsewhere.length > 0 &&
        outcome.changedBy !== null &&
        outcome.changedBy !== user.id
      ) {
        const by = work.members.find((member) => member.user.id === outcome.changedBy)?.user;
        if (by !== undefined) {
          setConflict({
            itemId: item.id,
            fields: outcome.changedElsewhere,
            by: { name: by.displayName, username: by.username },
          });
          const mine = mineOf(item, outcome.changedElsewhere);
          const fields = [
            ...new Set(
              outcome.changedElsewhere.map((field) =>
                t(FIELD_WORDS[field] ?? 'projects.work.field.title'),
              ),
            ),
          ].join(', ');
          show({
            message: t('projects.panel.conflict', { name: by.displayName, fields }),
            face: { name: by.displayName, username: by.username },
            durationMs: 7000,
            ...(mine === null
              ? {}
              : {
                  actionLabel: t('projects.panel.useMine'),
                  onAction: (): void => {
                    setConflict(null);
                    const current = work.items.find((each) => each.id === item.id) ?? item;
                    change(current, mine.shown, mine.request);
                  },
                }),
          });
        }
      }
      // A finish or a reopen can change the project's health: the overview, which the header and sidebar read, is asked again.
      void client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'overview'] });
    });
  };

  const changedBy = (field: string): React.JSX.Element | null =>
    conflict !== null && conflict.itemId === itemId && conflict.fields.includes(field) ? (
      <ChangedChip name={conflict.by.name} username={conflict.by.username} />
    ) : null;

  const gone = full.isError && failureKey(codeOf(full.error)) === 'failure.gone';
  const ancestors = row === undefined ? [] : ancestorsOf(work.items, row);
  // The stage is the top of its branch; a stage itself has none above it.
  const stage = ancestors[0];
  const parent = ancestors.length > 1 ? ancestors.at(-1) : undefined;
  const key = row === undefined ? '' : itemKeyOf(work.project.key, row.number);

  let body: React.ReactNode;
  if (moved !== null) {
    body = (
      <div role="status" className="flex flex-col items-start gap-3">
        <p className="m-0 text-row text-ink">{moved.words}</p>
        <Link
          to="project"
          params={{ slug: workspace.slug, projectId: moved.projectId }}
          className="text-control text-accent-text hover:underline"
        >
          {t('projects.panel.openProject', { project: moved.name })}
        </Link>
      </div>
    );
  } else if (row === undefined) {
    body =
      gone || full.data !== undefined ? (
        <p role="status" className="m-0 text-row text-ink-tertiary">
          {t('projects.opened.gone')}
        </p>
      ) : (
        <LoadingStatus label={t('projects.opened.loading')} className="flex flex-col gap-3">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      );
  } else {
    const branch = branchOf(work.items, row.id).size - 1;
    const look = statusLook(work, row.statusId);
    const assignee = work.members.find((member) => member.user.id === row.assigneeId)?.user;
    const overdue =
      row.state !== 'done' && row.dueOn !== null && row.dueOn < work.today
        ? daysFrom(row.dueOn, work.today)
        : 0;
    const children = work.items.filter((each) => each.parentId === row.id);
    const childEstimates = children.flatMap((child) =>
      child.estimateMinutes === null ? [] : [child.estimateMinutes],
    );
    const statuses = work.project.statuses;
    const choose = (statusId: string): void => {
      const chosen = statuses.find((each) => each.id === statusId);
      if (chosen === undefined || chosen.id === row.statusId) return;
      change(row, { statusId, state: chosen.category }, { status: statusId });
    };
    const priority = row.priority;
    body = (
      <>
        <TitleField
          item={row}
          onChange={(title) => {
            change(row, { title }, { title });
          }}
        />
        {refusal !== null && (
          <p
            role="alert"
            className="mt-2 flex items-start gap-2-5 rounded-lg bg-pill-red-bg px-3 py-2-5 text-note text-pill-red-ink"
          >
            <WorkGlyph name="lock" className="mt-hair" />
            <span className="min-w-0 flex-1">{refusal}</span>
          </p>
        )}
        <dl className="mt-4 mb-0 flex flex-col gap-0-5 text-control">
          <Prop glyph="task" label={t('projects.panel.status')}>
            <WorkMenu
              label={t('projects.panel.status')}
              open={statusOpen}
              onOpenChange={setStatusOpen}
              trigger={
                <button
                  type="button"
                  aria-label={t('projects.work.statusOf', { title: row.title, status: look.name })}
                  className={cn(pillLook(look.hue, 'md'), 'hover:shadow-pill-hover')}
                >
                  <StatusGlyph shape={look.shape} />
                  {look.name}
                </button>
              }
            >
              <div
                onKeyDown={(event) => {
                  const at = Number(event.key) - 1;
                  const chosen = statuses[at];
                  if (Number.isInteger(at) && chosen !== undefined) {
                    event.preventDefault();
                    choose(chosen.id);
                    setStatusOpen(false);
                  }
                }}
              >
                <WorkMenuLabel>{t('projects.panel.status')}</WorkMenuLabel>
                {statuses.map((each, at) => {
                  const shape = statusLook(work, each.id);
                  return (
                    <WorkMenuChoice
                      key={each.id}
                      checked={each.id === row.statusId}
                      {...(at < 9 ? { shortcut: String(at + 1) } : {})}
                      mark={
                        <span className={DOT_TEXT[shape.hue]}>
                          <StatusGlyph shape={shape.shape} size="sm" />
                        </span>
                      }
                      onSelect={() => {
                        choose(each.id);
                      }}
                    >
                      {each.name}
                    </WorkMenuChoice>
                  );
                })}
              </div>
            </WorkMenu>
            {changedBy('statusId') ?? changedBy('state')}
          </Prop>
          <Prop glyph="user" label={t('projects.panel.assignee')}>
            <WorkMenu
              label={t('projects.panel.assignee')}
              trigger={
                <button type="button" className={propButtonClasses}>
                  {assignee === undefined ? (
                    <span className="text-ink-tertiary">
                      {row.assigneeId === null
                        ? t('projects.items.nobody')
                        : t('projects.items.assignedFormer')}
                    </span>
                  ) : (
                    <>
                      <Face name={assignee.displayName} username={assignee.username} size="sm" />
                      {assignee.displayName}
                    </>
                  )}
                </button>
              }
            >
              <WorkMenuChoice
                checked={row.assigneeId === null}
                onSelect={() => {
                  change(row, { assigneeId: null }, { assigneeId: null });
                }}
              >
                {t('projects.items.nobody')}
              </WorkMenuChoice>
              {work.members.map((member) => (
                <WorkMenuChoice
                  key={member.user.id}
                  checked={row.assigneeId === member.user.id}
                  mark={
                    <Face
                      name={member.user.displayName}
                      username={member.user.username}
                      size="sm"
                    />
                  }
                  onSelect={() => {
                    change(row, { assigneeId: member.user.id }, { assigneeId: member.user.id });
                  }}
                >
                  {member.user.displayName}
                </WorkMenuChoice>
              ))}
            </WorkMenu>
            {changedBy('assigneeId')}
          </Prop>
          <Prop glyph="calendar" label={t('projects.panel.due')}>
            {editingDue ? (
              <label className="-ml-2 inline-flex">
                <VisuallyHidden>{t('projects.panel.due')}</VisuallyHidden>
                <input
                  type="date"
                  // The field is what a click on the date asked for: it takes focus when it appears.
                  autoFocus
                  defaultValue={row.dueOn ?? ''}
                  onBlur={(event) => {
                    setEditingDue(false);
                    const dueOn =
                      event.currentTarget.value === '' ? null : event.currentTarget.value;
                    if (dueOn !== row.dueOn) change(row, { dueOn }, { dueOn });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') {
                      event.stopPropagation();
                      event.currentTarget.value = row.dueOn ?? '';
                      setEditingDue(false);
                    }
                  }}
                  className="h-small rounded-md border-hairline border-accent bg-table-surface px-2 text-control font-normal text-ink shadow-input-focus outline-none"
                />
              </label>
            ) : (
              <button
                type="button"
                aria-label={`${t('projects.panel.due')}: ${row.dueOn === null ? '—' : shortDay(locale, row.dueOn)}`}
                onClick={() => {
                  setEditingDue(true);
                }}
                className={cn(propButtonClasses, overdue > 0 && 'font-medium text-pill-red-ink')}
              >
                <span className="tabular-nums">
                  {row.dueOn === null ? '—' : shortDay(locale, row.dueOn)}
                </span>
                {overdue > 0 && (
                  <span className="font-normal text-ink-tertiary">
                    {t('projects.panel.overdueDays', { count: overdue })}
                  </span>
                )}
              </button>
            )}
            {changedBy('dueOn')}
          </Prop>
          <Prop glyph="calendar" label={t('projects.panel.start')}>
            <span className="tabular-nums text-ink">
              {row.startsOn === null ? '—' : shortDay(locale, row.startsOn)}
            </span>
            {changedBy('startsOn')}
          </Prop>
          <Prop glyph="clock" label={t('projects.panel.estimate')}>
            <span className="tabular-nums text-ink">
              {row.estimateMinutes === null ? '—' : timeWords(t, row.estimateMinutes)}
            </span>
            {childEstimates.length > 0 && (
              <span className="text-ink-tertiary">
                {t('projects.panel.subItemsAdd', {
                  time: timeWords(
                    t,
                    childEstimates.reduce((sum, each) => sum + each, 0),
                  ),
                })}
              </span>
            )}
            {changedBy('estimateMinutes')}
          </Prop>
          <Prop glyph="signal" label={t('projects.panel.priority')}>
            <WorkMenu
              label={t('projects.panel.priority')}
              trigger={
                <button type="button" className={propButtonClasses}>
                  <PriorityMark priority={priority} label={t(`projects.priority.${priority}`)} />
                  {priority === 'none' && (
                    <VisuallyHidden>{t('projects.priority.none')}</VisuallyHidden>
                  )}
                </button>
              }
            >
              {[...WORK_ITEM_PRIORITIES].reverse().map((each: WorkItemPriority) => (
                <WorkMenuChoice
                  key={each}
                  checked={priority === each}
                  onSelect={() => {
                    if (each !== priority) change(row, {}, { priority: each });
                  }}
                >
                  {t(`projects.priority.${each}`)}
                </WorkMenuChoice>
              ))}
            </WorkMenu>
          </Prop>
          <Prop glyph="flag" label={t('projects.panel.stage')}>
            {stage === undefined ? (
              <span className="text-ink-faint">—</span>
            ) : (
              <span className="inline-flex h-pill items-center rounded-pill bg-surface-well pr-2-25 pl-2 text-pill whitespace-nowrap text-ink-secondary">
                {stage.title}
              </span>
            )}
          </Prop>
        </dl>
        {full.data !== undefined ? (
          <Description key={full.data.updatedAt} item={full.data} />
        ) : full.isError && !gone ? (
          <p className="mt-7 text-meta text-pill-red-ink">{describe(full.error)}</p>
        ) : (
          <div className="mt-7">
            <Skeleton />
          </div>
        )}
        <SubItems work={work} item={row} />
        <section aria-labelledby={`activity-${row.id}`} className="mt-7">
          <div className="mb-2 flex items-center gap-2">
            <h3 id={`activity-${row.id}`} className="m-0 text-control font-semibold text-ink">
              {t('projects.panel.activity')}
            </h3>
          </div>
          <Suspense fallback={<Skeleton />}>
            <ItemComments
              itemId={row.id}
              members={work.members}
              created={
                full.data === undefined
                  ? null
                  : { by: full.data.createdBy, at: full.data.createdAt }
              }
            />
          </Suspense>
        </section>
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('projects.items.deleteTitle')}
          description={
            branch === 0
              ? t('projects.items.deleteBody', { title: row.title })
              : t('projects.panel.deleteBranch', { title: row.title, count: branch })
          }
          confirmLabel={t('projects.items.delete')}
          confirmGlyph="delete"
          onConfirm={() => {
            const ids = [...branchOf(work.items, row.id)];
            void api
              .deleteWorkItem(workspace.id, row.id)
              .then(async () => {
                for (const id of ids) removeFromSnapshot(client, workspace.id, work.project.id, id);
                onClose();
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({ message: `${t('projects.items.deleteFailed')} ${describe(failure)}` });
              });
          }}
        />
      </>
    );
  }

  const others = (overview.data?.rows ?? []).filter((each) => each.projectId !== work.project.id);
  const holds = row !== undefined && work.items.some((each) => each.parentId === row.id);
  const moveTo = (to: { readonly projectId: string; readonly name: string }): void => {
    if (row === undefined) return;
    void (async (): Promise<void> => {
      try {
        const done = await api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId });
        removeFromSnapshot(client, workspace.id, work.project.id, row.id);
        const there = await api.project(workspace.id, to.projectId);
        setMoved({
          words: t('projects.panel.moved', {
            project: to.name,
            type: there.types.find((type) => type.id === done.typeId)?.name ?? '',
            status: there.statuses.find((status) => status.id === done.statusId)?.name ?? '',
          }),
          projectId: to.projectId,
          name: to.name,
        });
        await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      } catch (failure) {
        show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
      }
    })();
  };
  const link = (): void => {
    copy(
      new URL(projectItemHref(workspace.slug, work.project.id, itemId), window.location.origin)
        .href,
      t('projects.panel.linkCopied'),
    );
  };

  return (
    <aside
      aria-labelledby={`panel-${itemId}`}
      data-item-panel=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        event.preventDefault();
        close();
      }}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'work-type absolute inset-y-0 right-0 z-overlay flex w-item-panel max-w-full flex-col border-table-divider bg-table-surface text-ink shadow-float max-phone:w-full phone:border-l-hairline',
        !reduced && (leaving ? 'animate-work-panel-out' : 'animate-work-panel-in'),
      )}
    >
      <div className="flex h-13 shrink-0 items-center gap-1 border-b-hairline border-table-divider pr-3 pl-5">
        <div
          ref={heading}
          id={`panel-${itemId}`}
          tabIndex={-1}
          className="flex min-w-0 items-center gap-1-5 text-control font-normal text-ink-tertiary outline-none"
        >
          <VisuallyHidden>{row?.title ?? t('projects.panel.label')}</VisuallyHidden>
          {stage !== undefined && (
            <>
              <WorkGlyph name="flag" size="xs" className="max-phone:hidden" />
              <button
                type="button"
                onClick={() => {
                  work.open(stage.id);
                }}
                className="min-w-0 truncate hover:text-ink max-phone:hidden"
              >
                {stage.title}
              </button>
            </>
          )}
          {parent !== undefined && (
            <>
              <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
              <button
                type="button"
                onClick={() => {
                  work.open(parent.id);
                }}
                className="shrink-0 tabular-nums hover:text-ink max-phone:hidden"
              >
                {itemKeyOf(work.project.key, parent.number)}
              </button>
            </>
          )}
          {row !== undefined && (
            <>
              {stage !== undefined && (
                <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
              )}
              <span aria-hidden="true" className="shrink-0 text-ink-secondary tabular-nums">
                {key}
              </span>
            </>
          )}
        </div>
        <span className="flex-1" />
        {row !== undefined && <FollowButton itemId={row.id} />}
        <WorkIconButton glyph="link" label={t('projects.panel.copyLink')} onClick={link} />
        {row !== undefined && (
          <WorkMenu
            align="end"
            label={t('projects.panel.more')}
            trigger={<WorkIconButton glyph="more" label={t('projects.panel.more')} />}
          >
            <WorkMenuItem glyph="link" onSelect={link}>
              {t('projects.panel.copyLink')}
            </WorkMenuItem>
            <WorkMenuSeparator />
            {parents.length > 0 && (
              <SubMenu glyph="sub" label={t('projects.panel.moveUnder')}>
                <RadixMenu.Item
                  className={subItemClasses}
                  onSelect={() => {
                    if (row.parentId !== null) change(row, { parentId: null }, { parentId: null });
                  }}
                >
                  {t('projects.panel.parent.none')}
                </RadixMenu.Item>
                {parents.map((each) => (
                  <RadixMenu.Item
                    key={each.id}
                    className={subItemClasses}
                    onSelect={() => {
                      if (each.id !== row.parentId)
                        change(row, { parentId: each.id }, { parentId: each.id });
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {`${'· '.repeat(each.depth - 1)}${each.title}`}
                    </span>
                    {each.id === row.parentId && (
                      <WorkGlyph name="check" className="ml-auto text-accent-text" />
                    )}
                  </RadixMenu.Item>
                ))}
              </SubMenu>
            )}
            {!holds && others.length > 0 && (
              <SubMenu glyph="arrow-right" label={t('projects.panel.moveToProjectMenu')}>
                {others.map((each) => (
                  <RadixMenu.Item
                    key={each.projectId}
                    className={subItemClasses}
                    onSelect={() => {
                      moveTo(each);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{each.name}</span>
                  </RadixMenu.Item>
                ))}
              </SubMenu>
            )}
            {full.data !== undefined && canDelete(full.data) && (
              <>
                <WorkMenuSeparator />
                <WorkMenuItem
                  glyph="trash"
                  danger
                  onSelect={() => {
                    setAsking(true);
                  }}
                >
                  {t('projects.items.delete')}
                </WorkMenuItem>
              </>
            )}
          </WorkMenu>
        )}
        <WorkIconButton
          glyph="close"
          label={t('projects.panel.close')}
          shortcut="Esc"
          onClick={close}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-8 max-phone:px-4 max-phone:pt-4">
        {body}
      </div>
    </aside>
  );
};

export default ItemPanel;
