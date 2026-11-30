/**
 * A project (design §6.10, §6.17, §6.25; D-366): its header — name, health in words with the reason, lead, dates, current stage
 * and a menu to edit, archive or delete it — and its views over the project's snapshot, List as a tree and Board, with an item
 * open in the panel beside them (`?item=`), so opening and closing an item never leaves the screen or its scroll.
 *
 * - **A change is shown at once** (`item-change.ts`): the row moves in the frame of the click, the server's answer settles
 *   it, and a refusal moves it back with the reason beside it; somebody else's write landing between is said, with their name.
 * - **Waiting has the screen's shape**: the header and a skeleton of indented rows, so nothing moves when the data lands.
 * - **Gone is not found**: a project of another workspace, or deleted, says so with the way back to the overview.
 *
 * A chunk of its own, loaded by the project's address; each view, the panel and the dialogs are chunks of theirs.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ProjectDetail, SnapshotItem, UpdateWorkItemRequest } from '@purlay/types';
import { Icon } from '../../components/icon';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { Avatar } from '../../ui/avatar';
import { cn } from '../../ui/cn';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import { IconButton } from '../../ui/icon-button';
import { ListHeader } from '../../ui/list-column';
import { Menu, MenuItem, MenuSeparator } from '../../ui/menu';
import { Select } from '../../ui/select';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { ErrorState } from '../../ui/states';
import { useToast } from '../../ui/toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { NavToggle } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { HEALTH_TONE, HEALTH_WORD, HealthMark } from './health';
import { reasonWords, shortDay } from './health-words';
import { useOptimisticChanges } from './optimistic-change';
import { useProjectOverview } from './overview-query';
import { useProjectSnapshot } from './project-store';
import { refusalWords, useProject } from './project-work';
import { useProjectsApi } from './projects-api';
import { useToday } from './today';
import { titleProblem } from './work-item-text';
import {
  GROUPINGS,
  PROJECT_VIEWS,
  SORTS,
  groupingIn,
  sortIn,
  type ItemChange,
  type ProjectViewProps,
  type ProjectWork,
} from './views/project-views';
import { VIEW_PARAM, viewIn, type ItemView } from './views/item-views';
import { ViewSwitch } from './views/view-tabs';

const ItemPanel = lazy(() => import('./item-panel'));
const EditProjectDialog = lazy(() => import('./edit-project-dialog'));

const ITEM_PARAM = 'item';

/** How long a note stays beside a row: long enough to read twice, not so long that it is stale. */
const NOTE_MS = 10_000;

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
};

/** The project screen's address with what changed in it: the view, grouping, sort and open item. */
const addressWith = (
  path: string,
  search: string,
  changes: Readonly<Record<string, string | null>>,
): string => {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const query = params.toString();
  return query === '' ? path : `${path}?${query}`;
};

/** What the screen looks like while the project comes: its header's lines and indented rows, so nothing moves. */
export const ProjectSkeleton = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus label={t('projects.work.loading')} className="flex flex-col gap-4 px-6 py-5">
      <Skeleton className="w-1/3" />
      <Skeleton className="w-1/2" />
      {['pl-0', 'pl-6', 'pl-12', 'pl-6', 'pl-0', 'pl-6'].map((indent, at) => (
        <div key={String(at)} className={indent}>
          <Skeleton />
        </div>
      ))}
    </LoadingStatus>
  );
};

/** The lead's face and name, or that there is none. */
const LeadLine = ({ project }: { readonly project: ProjectDetail }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data;
  const lead = members?.find((member) => member.user.id === project.leadId)?.user;
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="text-ink-subtle">{t('projects.work.lead')}</span>
      {project.leadId === null ? (
        <span className="text-ink-muted">{t('projects.overview.lead.none')}</span>
      ) : lead === undefined ? (
        <span className="text-ink-muted">
          {members === undefined ? '…' : t('projects.overview.lead.former')}
        </span>
      ) : (
        <>
          <Avatar size="sm" name={lead.displayName} username={lead.username} />
          <span className="truncate text-ink">{lead.displayName}</span>
        </>
      )}
    </span>
  );
};

/** The project's dates, as days: a range, a start, a due date, or none. */
const datesWords = (
  t: ReturnType<typeof useI18n>['t'],
  locale: ReturnType<typeof useI18n>['locale'],
  project: ProjectDetail,
): string => {
  const start = project.startsOn === null ? null : shortDay(locale, project.startsOn);
  const due = project.dueOn === null ? null : shortDay(locale, project.dueOn);
  if (start !== null && due !== null) return t('projects.work.dates.range', { start, due });
  if (start !== null) return t('projects.work.dates.from', { date: start });
  if (due !== null) return t('projects.work.dates.due', { date: due });
  return t('projects.work.dates.none');
};

interface HeaderProps {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[] | undefined;
  readonly onEdit: () => void;
}

const ProjectHeader = ({ project, items, onEdit }: HeaderProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const overview = useProjectOverview();
  const row = overview.data?.rows.find((each) => each.projectId === project.id);
  const [asking, setAsking] = useState(false);
  const archived = project.archivedAt !== null;
  const top = items?.filter((item) => item.depth === 1).length ?? 0;
  const below = (items?.length ?? 0) - top;

  const refresh = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };

  return (
    <>
      <ListHeader gap="sm">
        <div data-header-title="" className="flex min-w-0 flex-1 items-center gap-2">
          <NavToggle />
          <Link
            to="projectsOverview"
            params={{ slug: workspace.slug }}
            className="hidden shrink-0 text-label text-ink-muted transition-colors duration-hover ease-standard hover:text-ink narrow:inline"
          >
            {t('projects.overview.title')}
          </Link>
          <span aria-hidden="true" className="hidden text-ink-subtle narrow:inline">
            /
          </span>
          <h1 tabIndex={-1} className="min-w-0 truncate text-heading text-ink" title={project.name}>
            {project.name}
          </h1>
          {row !== undefined && (
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-pill bg-surface-200 px-2 py-0 text-caption font-medium',
                HEALTH_TONE[row.health],
              )}
            >
              <HealthMark health={row.health} />
              <span aria-hidden="true">{t(HEALTH_WORD[row.health])}</span>
            </span>
          )}
        </div>
        <Menu align="end" trigger={<IconButton label={t('projects.work.menu')} glyph="more" />}>
          <MenuItem glyph="edit" onSelect={onEdit}>
            {t('projects.work.edit')}
          </MenuItem>
          <MenuItem
            glyph="archive"
            onSelect={() => {
              void api
                .updateProject(workspace.id, project.id, { archived: !archived })
                .then(refresh)
                .catch((failure: unknown) => {
                  show({ message: `${t('projects.work.archiveFailed')} ${describe(failure)}` });
                });
            }}
          >
            {t(archived ? 'projects.work.unarchive' : 'projects.work.archive')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            glyph="delete"
            tone="danger"
            onSelect={() => {
              setAsking(true);
            }}
          >
            {t('projects.work.delete')}
          </MenuItem>
        </Menu>
      </ListHeader>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-6 pt-3 text-caption text-ink-muted max-narrow:px-4">
        {row !== undefined && (
          <span className={cn('min-w-0', HEALTH_TONE[row.health])}>
            <VisuallyHidden>{`${t(HEALTH_WORD[row.health])}: `}</VisuallyHidden>
            {reasonWords(t, locale, row)}
          </span>
        )}
        <LeadLine project={project} />
        <span className="tabular-nums">{datesWords(t, locale, project)}</span>
        {row?.stage != null && (
          <span className="min-w-0 truncate">{t('projects.work.stage', { stage: row.stage })}</span>
        )}
      </div>
      {archived && (
        <p className="mx-6 mt-3 flex items-center gap-2 rounded-lg bg-warning-subtle px-3 py-2 text-caption text-warning-text max-narrow:mx-4">
          <Icon name="archive" size="sm" />
          {t('projects.work.archived')}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.work.deleteTitle')}
        description={t('projects.work.deleteBody', {
          name: project.name,
          items: t('projects.work.deleteItems', { count: top }),
          sub: t('projects.work.deleteSub', { count: below }),
        })}
        confirmLabel={t('projects.work.delete')}
        confirmGlyph="delete"
        onConfirm={() => {
          void api
            .deleteProject(workspace.id, project.id)
            .then(async () => {
              navigate(href('projectsOverview', { slug: workspace.slug }), { replace: true });
              await refresh();
            })
            .catch((failure: unknown) => {
              show({ message: `${t('projects.work.deleteFailed')} ${describe(failure)}` });
            });
        }}
      />
    </>
  );
};

/** A new item at the top of the project: a title and Enter, the row appearing when the server has made it. */
const NewItem = ({ projectId }: { readonly projectId: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex items-center gap-2 rounded-lg border-hairline border-table-border bg-table-surface px-3 transition-colors duration-hover ease-standard focus-within:border-border-strong"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || titleProblem(title) !== null) return;
        setBusy(true);
        api
          .createWorkItem(workspace.id, { title: title.trim(), projectId })
          .then(async () => {
            setTitle('');
            await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
          })
          .catch((failure: unknown) => {
            show({ message: `${t('projects.items.new.failed')} ${describe(failure)}` });
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <Icon name="add" size="sm" />
      <label className="min-w-0 flex-1">
        <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
        <input
          value={title}
          autoComplete="off"
          aria-busy={busy}
          placeholder={t('projects.work.newItem.placeholder')}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          className="h-control w-full bg-transparent text-body text-ink outline-none placeholder:text-ink-placeholder max-narrow:h-touch"
        />
      </label>
    </form>
  );
};

/** What the list is grouped and sorted by, in the address. */
const ListControls = ({
  work,
  onChange,
}: {
  readonly work: Pick<ProjectWork, 'grouping' | 'sort'>;
  readonly onChange: (changes: Readonly<Record<string, string | null>>) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 text-caption text-ink-muted">
      <label className="flex items-center gap-1">
        {t('projects.work.group')}
        <Select
          value={work.grouping ?? 'none'}
          onChange={(event) => {
            onChange({ group: event.target.value === 'none' ? null : event.target.value });
          }}
        >
          <option value="none">{t('projects.work.group.none')}</option>
          {GROUPINGS.map((grouping) => (
            <option key={grouping} value={grouping}>
              {t(`projects.work.group.${grouping}`)}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex items-center gap-1">
        {t('projects.work.sort')}
        <Select
          value={work.sort}
          onChange={(event) => {
            onChange({ sort: event.target.value === 'created' ? null : event.target.value });
          }}
        >
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`projects.work.sort.${sort}`)}
            </option>
          ))}
        </Select>
      </label>
    </div>
  );
};

const ProjectScreen = ({
  params,
}: {
  readonly params: { readonly slug: string; readonly projectId: string };
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate, search, pathname } = useRoute();
  const describe = useDescribeFailure();
  const client = useQueryClient();
  const today = useToday();
  const projectId = params.projectId;
  const project = useProject(projectId);
  const snapshot = useProjectSnapshot(projectId);
  const members = useMembers(workspace.id).data;
  const view = viewIn<ProjectViewProps>(search, PROJECT_VIEWS);
  const grouping = view.id === 'list' ? groupingIn(search) : null;
  const sort = sortIn(search);
  const openId = new URLSearchParams(search).get(ITEM_PARAM);
  const [editing, setEditing] = useState(false);
  const [notes, setNotes] = useState<ReadonlyMap<string, { words: string; refused: boolean }>>(
    new Map(),
  );
  const [movingBack, setMovingBack] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState('');
  const focusItem = useRef<((itemId: string) => void) | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const held = timers.current;
    return (): void => {
      for (const timer of held.values()) clearTimeout(timer);
    };
  }, []);

  const go = useCallback(
    (changes: Readonly<Record<string, string | null>>, replace = false): void => {
      navigate(addressWith(pathname, search, changes), { replace });
    },
    [navigate, pathname, search],
  );

  const note = useCallback((itemId: string, words: string | null, refused = false): void => {
    const held = timers.current.get(itemId);
    if (held !== undefined) clearTimeout(held);
    setNotes((was) => {
      const next = new Map(was);
      if (words === null) next.delete(itemId);
      else next.set(itemId, { words, refused });
      return next;
    });
    if (words === null) return;
    setSaid(words);
    timers.current.set(
      itemId,
      setTimeout(() => {
        note(itemId, null);
      }, NOTE_MS),
    );
  }, []);

  const changes = useOptimisticChanges(projectId, (itemId) => {
    setMovingBack((was) => new Set(was).add(itemId));
  });

  const items = snapshot.data?.items;
  const shape = project.data;
  const change: ItemChange = useCallback(
    (item, shown, request: UpdateWorkItemRequest) => {
      if (shape === undefined) return;
      note(item.id, null);
      void changes.change(item.id, shown, request).then((outcome) => {
        if (outcome.kind === 'refused') {
          note(item.id, refusalWords(t, describe, outcome.failure, shape, items ?? [], item), true);
        } else if (outcome.changedElsewhere.length > 0) {
          const fields = [
            ...new Set(
              outcome.changedElsewhere.map((field) =>
                t(FIELD_WORDS[field] ?? 'projects.work.field.title'),
              ),
            ),
          ].join(', ');
          const by = members?.find((member) => member.user.id === outcome.changedBy)?.user;
          note(
            item.id,
            by === undefined
              ? t('projects.work.changedElsewhere', { fields })
              : t('projects.work.changedBy', { name: by.displayName, fields }),
          );
        }
        // A finish or a reopen can change the project's health: the overview, which the header and sidebar read, is asked again.
        void client.invalidateQueries({
          queryKey: [...keys.workItems(workspace.id), 'overview'],
        });
      });
    },
    [changes, client, describe, items, members, note, shape, t, workspace.id],
  );

  const work: ProjectWork | null = useMemo(
    () =>
      shape === undefined || items === undefined
        ? null
        : {
            project: shape,
            items,
            members: members ?? [],
            today,
            grouping,
            sort,
            openId,
            open: (itemId) => {
              go({ [ITEM_PARAM]: itemId });
            },
            change,
            notes,
            movingBack,
            movedBack: (itemId) => {
              setMovingBack((was) => {
                const next = new Set(was);
                next.delete(itemId);
                return next;
              });
            },
            focusItem,
          },
    [shape, items, members, today, grouping, sort, openId, go, change, notes, movingBack],
  );

  const closePanel = useCallback((): void => {
    const was = openId;
    go({ [ITEM_PARAM]: null });
    if (was !== null) focusItem.current?.(was);
  }, [go, openId]);

  if (project.isError || snapshot.isError) {
    const failure = project.error ?? snapshot.error;
    if (failureKey(codeOf(failure)) === 'failure.gone') {
      return (
        <div data-screen="project" className="flex min-h-0 flex-1 flex-col bg-table-page">
          <ListHeader>
            <NavToggle />
            <h1 className="text-heading text-ink">{t('projects.work.gone.title')}</h1>
          </ListHeader>
          <div className="flex flex-col items-start gap-3 px-6 py-8">
            <p className="text-body text-ink-muted">{t('projects.work.gone.body')}</p>
            <Link
              to="projectsOverview"
              params={{ slug: workspace.slug }}
              className="text-label text-accent-text hover:underline"
            >
              {t('projects.work.backToOverview')}
            </Link>
          </div>
        </div>
      );
    }
    return (
      <div data-screen="project" className="flex min-h-0 flex-1 flex-col bg-table-page">
        <ListHeader>
          <NavToggle />
        </ListHeader>
        <div className="px-6 py-6">
          <ErrorState
            framed
            title={t('projects.work.error.title')}
            body={describe(failure)}
            retryLabel={t('common.retry')}
            onRetry={() => {
              void project.refetch();
              void snapshot.refetch();
            }}
          />
        </div>
      </div>
    );
  }

  if (shape === undefined) {
    return (
      <div data-screen="project" className="flex min-h-0 flex-1 flex-col bg-table-page">
        <ListHeader>
          <NavToggle />
        </ListHeader>
        <ProjectSkeleton />
      </div>
    );
  }

  const content: ProjectViewProps | React.ReactNode =
    work === null ? <ProjectSkeleton /> : { work, items: work.items, label: shape.name };

  return (
    <div data-screen="project" className="relative flex min-h-0 flex-1 bg-table-page">
      <div className="flex min-w-0 flex-1 flex-col">
        <ProjectHeader
          project={shape}
          items={items}
          onEdit={() => {
            setEditing(true);
          }}
        />
        <div className="flex min-h-0 flex-1 flex-col px-6 pt-3 max-narrow:px-4">
          <ViewSwitch<ProjectViewProps>
            fill
            views={PROJECT_VIEWS}
            current={view}
            label={t('projects.views.label')}
            onChoose={(chosen: ItemView<ProjectViewProps>) => {
              go({ [VIEW_PARAM]: chosen.id === PROJECT_VIEWS[0].id ? null : chosen.id });
            }}
            aside={
              <div className="flex flex-wrap items-center gap-3">
                {shape.archivedAt === null && <NewItem projectId={projectId} />}
                {view.id === 'list' && (
                  <ListControls
                    work={{ grouping, sort }}
                    onChange={(next) => {
                      go(next, true);
                    }}
                  />
                )}
              </div>
            }
            content={content}
          />
        </div>
        <VisuallyHidden>
          <span role="status">{said}</span>
        </VisuallyHidden>
      </div>
      {openId !== null && work !== null && (
        <Suspense fallback={null}>
          <ItemPanel key={openId} itemId={openId} work={work} onClose={closePanel} />
        </Suspense>
      )}
      {editing && (
        <Suspense fallback={null}>
          <EditProjectDialog
            project={shape}
            onClose={() => {
              setEditing(false);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

export default ProjectScreen;
