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
import {
  itemKeyOf,
  type ProjectDetail,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type WorkspaceMember,
} from '@purlay/types';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import { useWorkToast } from './parts/work-toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { useOptimisticChanges } from './optimistic-change';
import { WorkGlyph } from './parts/work-glyph';
import { WorkMenuItem, WorkMenuSeparator } from './parts/work-menu';
import { WorkPage, pageTitleClasses } from './parts/work-page';
import { SkeletonRows, WorkError, WorkState } from './parts/work-states';
import { WorkButton } from './parts/work-button';
import { ProjectHead, ViewRow } from './project-head';
import { useProjectSnapshot } from './project-store';
import { itemsShown, refusalWords, useProject } from './project-work';
import { useProjectsApi } from './projects-api';
import { useToday } from './today';
import { titleProblem } from './work-item-text';
import {
  ONLY_PARAM,
  PROJECT_VIEWS,
  groupingIn,
  onlyIn,
  sortIn,
  type ItemChange,
  type ProjectViewProps,
  type ProjectWork,
} from './views/project-views';
import { VIEW_PARAM, viewIn } from './views/item-views';
import { componentOf, preloadView } from './views/view-tabs';
import { preloadable, usePreloadWhenIdle } from './parts/preloadable';

const { Component: ItemPanel, preload: preloadItemPanel } = preloadable(
  () => import('./item-panel'),
);
const NEXT_CHUNKS = [
  preloadItemPanel,
  ...PROJECT_VIEWS.map((view) => (): Promise<unknown> => preloadView(view)),
];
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
/** A project's screen while it loads: the List's rows in their shape (the approved design's skeleton). */
const ProjectSkeleton = (): React.JSX.Element => {
  const { t } = useI18n();
  return <SkeletonRows label={t('projects.work.loading')} rows={8} />;
};

interface HeaderProps {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  readonly members: readonly WorkspaceMember[];
  readonly onEdit: () => void;
}

/** The project's head with its menu: edit, archive or bring back, and delete after asking with what goes with it. */
const ProjectHeader = ({ project, items, members, onEdit }: HeaderProps): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const [asking, setAsking] = useState(false);
  const archived = project.archivedAt !== null;
  const top = items.filter((item) => item.depth === 1).length;
  const below = items.length - top;

  const refresh = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };

  return (
    <>
      <ProjectHead
        project={project}
        items={items}
        members={members}
        menu={
          <>
            <WorkMenuItem glyph="edit" onSelect={onEdit}>
              {t('projects.work.edit')}
            </WorkMenuItem>
            <WorkMenuSeparator />
            <WorkMenuItem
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
            </WorkMenuItem>
            <WorkMenuItem
              glyph="trash"
              danger
              onSelect={() => {
                setAsking(true);
              }}
            >
              {t('projects.work.delete')}
            </WorkMenuItem>
          </>
        }
      />
      {archived && (
        <p className="mt-4 flex items-center gap-2 rounded-lg bg-pill-amber-bg px-3 py-2 text-note text-pill-amber-ink">
          <WorkGlyph name="archive" size="sm" />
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

/**
 * A new item at the project's top (approved design's add row, editing): a title and Enter, the row appearing when the server
 * has made it; Escape closes it.
 */
const NewItem = ({
  projectId,
  onClose,
}: {
  readonly projectId: string;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-4 flex h-row-comfortable items-center gap-2 rounded-md bg-table-surface pl-11 shadow-title-focus-inset"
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
      <WorkGlyph name="task" className="text-ink-tertiary" />
      <label className="min-w-0 flex-1">
        <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
        <input
          // The add row opens to be typed in: the person asked for it with New item.
          autoFocus
          value={title}
          autoComplete="off"
          aria-busy={busy}
          placeholder={t('projects.work.newItem.placeholder')}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
          }}
          className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
        />
      </label>
    </form>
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
  usePreloadWhenIdle(NEXT_CHUNKS);
  const members = useMembers(workspace.id).data;
  const view = viewIn<ProjectViewProps>(search, PROJECT_VIEWS);
  const grouping = view.id === 'list' ? groupingIn(search) : null;
  const sort = sortIn(search);
  const openId = new URLSearchParams(search).get(ITEM_PARAM);
  const only = onlyIn(search);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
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

  const allItems = snapshot.data?.items;
  const shape = project.data;
  const { user } = useSession();
  // What the search and the filter leave: the items that match, with every container above them, so the tree still reads.
  const items = useMemo(
    () =>
      allItems === undefined || shape === undefined
        ? allItems
        : itemsShown(allItems, {
            query,
            only,
            me: user.id,
            today,
            keyOf: (item) => itemKeyOf(shape.key, item.number),
          }),
    [allItems, shape, query, only, user.id, today],
  );
  const overdueCount = useMemo(
    () =>
      (allItems ?? []).filter(
        (item) => item.state === 'open' && item.dueOn !== null && item.dueOn < today,
      ).length,
    [allItems, today],
  );
  const change: ItemChange = useCallback(
    (item, shown, request: UpdateWorkItemRequest) => {
      if (shape === undefined) return;
      note(item.id, null);
      void changes.change(item.id, shown, request).then((outcome) => {
        if (outcome.kind === 'refused') {
          note(
            item.id,
            refusalWords(t, describe, outcome.failure, shape, allItems ?? [], item),
            true,
          );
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
    [changes, client, describe, allItems, members, note, shape, t, workspace.id],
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
            open: (itemId): void => {
              go({ [ITEM_PARAM]: itemId });
            },
            change,
            notes,
            movingBack,
            dismissNote: (itemId): void => {
              note(itemId, null);
            },
            movedBack: (itemId): void => {
              setMovingBack((was) => {
                const next = new Set(was);
                next.delete(itemId);
                return next;
              });
            },
            focusItem,
          },
    [shape, items, members, today, grouping, sort, openId, go, change, notes, movingBack, note],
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
        <WorkPage title={t('projects.work.gone.title')}>
          <div data-screen="project" className="flex flex-col items-start gap-3">
            <h1 className={pageTitleClasses}>{t('projects.work.gone.title')}</h1>
            <p className="text-row text-ink-secondary">{t('projects.work.gone.body')}</p>
            <Link
              to="projectsOverview"
              params={{ slug: workspace.slug }}
              className="text-control text-accent-text hover:underline"
            >
              {t('projects.work.backToOverview')}
            </Link>
          </div>
        </WorkPage>
      );
    }
    return (
      <WorkPage title={t('projects.title')}>
        <div data-screen="project">
          <WorkError
            title={t('projects.work.error.title')}
            body={describe(failure)}
            retryLabel={t('common.retry')}
            onRetry={() => {
              void project.refetch();
              void snapshot.refetch();
            }}
          />
        </div>
      </WorkPage>
    );
  }

  if (shape === undefined || work === null || allItems === undefined) {
    return (
      <WorkPage title={shape?.name ?? t('projects.title')}>
        <div data-screen="project">
          <ProjectSkeleton />
        </div>
      </WorkPage>
    );
  }

  const View = componentOf<ProjectViewProps>(view);
  const archived = shape.archivedAt !== null;

  return (
    <WorkPage
      title={shape.name}
      fill
      overlays={
        <>
          {openId !== null && (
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
        </>
      }
    >
      <div data-screen="project" className="flex min-h-0 flex-1 flex-col">
        <ProjectHeader
          project={shape}
          items={allItems}
          members={members ?? []}
          onEdit={() => {
            setEditing(true);
          }}
        />
        <ViewRow
          onView={(chosen) => {
            go({ [VIEW_PARAM]: chosen === PROJECT_VIEWS[0].id ? null : chosen });
          }}
          toolbar={{
            view: view.id === 'board' ? 'board' : 'list',
            query,
            onQuery: setQuery,
            only,
            overdueCount,
            onOnly: (next) => {
              go({ [ONLY_PARAM]: next }, true);
            },
            grouping,
            onGrouping: (next) => {
              go({ group: next }, true);
            },
            sort,
            onSort: (next) => {
              go({ sort: next === 'created' ? null : next }, true);
            },
            ...(archived
              ? {}
              : {
                  onNewItem: (): void => {
                    setAdding(true);
                  },
                }),
          }}
        />
        {adding && !archived && (
          <NewItem
            projectId={projectId}
            onClose={() => {
              setAdding(false);
            }}
          />
        )}
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          {allItems.length === 0 && !adding ? (
            <WorkState
              className="mt-6"
              glyph="projects"
              title={t('projects.list.emptyTitle', { name: shape.name })}
              body={t('projects.list.emptyBody')}
              {...(archived
                ? {}
                : {
                    actions: (
                      <WorkButton
                        tier="primary"
                        glyph="plus"
                        onClick={() => {
                          setAdding(true);
                        }}
                      >
                        {t('projects.toolbar.newItem')}
                      </WorkButton>
                    ),
                  })}
            />
          ) : query.trim() !== '' && work.items.length === 0 ? (
            <p className="px-2 py-12 text-center text-row text-ink-tertiary">
              {t('projects.toolbar.noMatch', { query: query.trim() })}{' '}
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                }}
                className="font-medium text-accent-text hover:underline"
              >
                {t('projects.toolbar.clearSearch')}
              </button>
            </p>
          ) : (
            <Suspense fallback={<ProjectSkeleton />}>
              <View work={work} items={work.items} label={shape.name} />
            </Suspense>
          )}
        </div>
        <VisuallyHidden>
          <span role="status">{said}</span>
        </VisuallyHidden>
      </div>
    </WorkPage>
  );
};

export default ProjectScreen;
