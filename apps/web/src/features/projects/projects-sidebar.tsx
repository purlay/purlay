/**
 * Projects' sidebar data (design §6.10, left menu v1, D-376). The levels, sections and pages are declared in the manifest and the
 * shell draws them; this is the module's source, loaded with the sidebar from its own chunk, which hands up what only the
 * module's data knows: the No project count, the projects in use by health and name, the archived ones a page at a time, the
 * open project's header and the switcher's choices.
 *
 * - **One source of health** (design §6.4): the marks are read from the overview's answer for the viewer's own day, the same
 *   request the overview screen makes, so the two never disagree.
 * - **Each list owns its states**: a list that cannot load says so with Retry where it stands; the pages above it and the screen
 *   beside it stay.
 * - **The header is the project screen's own answer** (`useProject`), so opening a project asks for nothing more.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { HealthReason } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type {
  NavData,
  NavHeader,
  NavHeaderStatus,
  NavOption,
  NavRow,
  NavRows,
  NavSource,
} from '../../modules/navigation';
import { HEALTHS, HEALTH_WORD, type Health } from './health';
import { shortDay } from './health-words';
import {
  useActiveProjects,
  useArchivedProjects,
  useOverviewFailure,
  useProjectOverview,
} from './overview-query';
import { HealthGlyph, type HealthShape } from './parts/pill';
import { useCanEditProjects, useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { projectSnapshotQuery } from './project-store';
import { projectQuery, useProject } from './project-work';
import { useNewItem } from './new-item';
import { WorkGlyph } from './parts/work-glyph';
import { WorkIconButton } from './parts/work-button';
import { useWorkspace } from '../shell/workspace';
import { useWorkspaceDays } from './workspace-days';

/**
 * New item at the column's head, beside the workspace's name (design §6.34; tooltip "New item  C"): on a project's screen it opens
 * the add line of the current stage, as C does there (`screen-keys.ts`); elsewhere in Projects it opens No project with its add
 * line, and C does the same. A guest makes nothing and is offered nothing.
 */
export const NewItemHead = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const canEdit = useCanEditProjects();
  const open = useNewItem();
  if (!canEdit) return null;
  return (
    <WorkIconButton
      glyph="edit"
      inNav
      label={t('projects.toolbar.newItem')}
      shortcut="C"
      onClick={open}
    />
  );
};

/** The shape a project's health is drawn in: its health, or a faint ring while it has no items at all. */
export const healthShapeOf = (row: {
  readonly health: Health;
  readonly totalItems: number;
  readonly reason: HealthReason | null;
}): HealthShape =>
  // As the pill's words (`noWorkWord`): a project with no work and no date to answer to is empty; late or at risk says so.
  row.totalItems === 0 && row.health !== 'done' && row.reason === null ? 'empty' : row.health;

const ARCHIVED_MARK = <WorkGlyph name="archive" size="sm" className="text-nav-ink-muted" />;

/** A row that opens a project's level, with its health's shape and its name, the whole name and its health for a cut one. */
const projectRow = (
  projectId: string,
  name: string,
  mark: React.ReactNode,
  word: string | undefined,
): NavRow => ({
  id: projectId,
  label: name,
  mark,
  route: 'project',
  params: { projectId },
  opens: 'project',
  ...(word === undefined ? { title: name } : { spoken: `, ${word}`, title: `${name} — ${word}` }),
});

const STATUS_TONE: Readonly<Record<Health, NavHeaderStatus['tone']>> = {
  late: 'late',
  at_risk: 'risk',
  on_track: 'on',
  done: 'quiet',
};

const ProjectsNavSource: NavSource = ({ place, open, switching, onData }) => {
  const { t, locale } = useI18n();
  // A finish is dated on the workspace's day, as every other surface dates it (D-375).
  const { dayOf } = useWorkspaceDays();
  const canEdit = useCanEditProjects();
  const overview = useProjectOverview();
  const failure = useOverviewFailure();
  const describe = useDescribeWorkFailure();
  // The first page of the archive is asked for at once: its length is the count beside the folded section's name, and with
  // no project in use whether any is archived decides what the list says and opens the archive where one is.
  const archive = useArchivedProjects(true);
  const active = useActiveProjects(switching);
  const projectId = place.level === 'context' ? place.value : '';
  const project = useProject(projectId);
  const archivedOpen = open.has('archived');
  // By health, as the Overview groups them (late first), then by name as the person's language sorts: `İ` and `ı` where
  // Turkish puts them.
  const collator = useMemo(() => new Intl.Collator(locale, { sensitivity: 'base' }), [locale]);
  // Why a list failed, in words, as plain strings: the describers are new functions on every draw, the words are not.
  const overviewWhy = overview.error === null ? '' : failure(overview.error);
  const archiveWhy = archive.error === null ? '' : describe(archive.error);

  // A project the person reaches for in the sidebar or the switcher: its detail and snapshot are asked for ahead, so its page
  // opens on them. A fresh answer in the cache is not asked for again.
  const client = useQueryClient();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const prefetch = useCallback(
    (id: string): void => {
      // A read ahead that fails is the screen's to say, when it is opened and asks again.
      client.query(projectQuery(api, workspace.id, id)).catch(() => undefined);
      client.query(projectSnapshotQuery(api, workspace.id, id)).catch(() => undefined);
    },
    [client, api, workspace.id],
  );

  const data = useMemo((): NavData => {
    const rows = [...(overview.data?.rows ?? [])].sort(
      (a, b) =>
        HEALTHS.indexOf(a.health) - HEALTHS.indexOf(b.health) || collator.compare(a.name, b.name),
    );
    const none = overview.data?.rows.length === 0;
    const archivedFirst = archive.data?.pages[0];
    const allArchived = none && (archivedFirst?.data.length ?? 0) > 0;
    const archivedAll = (archive.data?.pages ?? [])
      .flatMap((page) => page.data)
      .sort((a, b) => collator.compare(a.name, b.name));

    let projects: NavRows;
    if (overview.isPending) projects = { kind: 'loading' };
    else if (overview.isError && overview.data === undefined) {
      projects = {
        kind: 'failed',
        words: `${t('projects.sidebar.error')} ${overviewWhy}`,
        retry: (): void => void overview.refetch(),
      };
    } else {
      projects = {
        kind: 'ready',
        rows: rows.map((row) => {
          const shape = healthShapeOf(row);
          return projectRow(
            row.projectId,
            row.name,
            <HealthGlyph health={shape} />,
            t(shape === 'empty' ? 'projects.health.empty' : HEALTH_WORD[shape]),
          );
        }),
        empty: t(
          allArchived ? 'projects.overview.allArchived.title' : 'projects.overview.empty.title',
        ),
      };
    }

    const archivedCount =
      archivedFirst !== undefined && !archive.hasNextPage ? archivedFirst.data.length : undefined;
    const counted =
      archivedCount === undefined || archivedCount === 0
        ? {}
        : {
            count: {
              value: archivedCount,
              spoken: t('projects.sidebar.archivedCount', { count: archivedCount }),
            },
          };
    const unfold = allArchived ? { unfold: true } : {};
    let archived: NavRows;
    if (!archivedOpen) archived = { kind: 'ready', rows: [], ...counted, ...unfold };
    else if (archive.isPending) archived = { kind: 'loading' };
    else if (archive.isError && archive.data === undefined) {
      archived = {
        kind: 'failed',
        words: `${t('projects.sidebar.error')} ${archiveWhy}`,
        retry: (): void => void archive.refetch(),
      };
    } else {
      archived = {
        kind: 'ready',
        rows: archivedAll.map((each) => projectRow(each.id, each.name, ARCHIVED_MARK, undefined)),
        empty: t('projects.sidebar.archivedEmpty'),
        ...(archive.hasNextPage
          ? {
              more: {
                label: t('projects.sidebar.more'),
                busy: archive.isFetchingNextPage,
                load: (): void => void archive.fetchNextPage(),
              },
            }
          : {}),
        ...counted,
        ...unfold,
      };
    }

    let header: NavHeader | null = null;
    if (place.level === 'context') {
      const row = overview.data?.rows.find((each) => each.projectId === projectId);
      if (project.isPending) header = { kind: 'loading' };
      else if (project.isError && project.data === undefined) {
        header = {
          kind: 'failed',
          words: t('projects.work.error.title'),
          retry: (): void => void project.refetch(),
        };
      } else {
        const detail = project.data;
        const archivedNow = detail.archivedAt !== null;
        const shape = row === undefined ? undefined : healthShapeOf(row);
        const late = row?.health === 'late' && row.daysOver !== null;
        let status: NavHeaderStatus | undefined;
        if (!archivedNow && row !== undefined && shape !== 'empty' && row.health !== 'done') {
          status = late
            ? { words: t('nav.projects.daysLate', { count: row.daysOver ?? 0 }), tone: 'late' }
            : { words: t(HEALTH_WORD[row.health]), tone: STATUS_TONE[row.health] };
        }
        let meta: string | undefined;
        if (archivedNow) meta = t('nav.projects.archived');
        else if (shape === 'empty') meta = t('projects.health.empty');
        else if (row?.health === 'done' && row.finishedAt !== null)
          meta = t('nav.projects.doneOn', {
            date: shortDay(locale, dayOf(row.finishedAt)),
          });
        else if (!late && detail.dueOn !== null)
          meta = t('nav.projects.due', { date: shortDay(locale, detail.dueOn) });
        header = {
          kind: 'ready',
          name: detail.name,
          key: detail.key,
          // An active project's mark waits in the faint ring until the overview says its health; an archived one has the box.
          mark: archivedNow ? ARCHIVED_MARK : <HealthGlyph health={shape ?? 'empty'} />,
          ...(status === undefined ? {} : { status }),
          ...(meta === undefined ? {} : { meta }),
        };
      }
    }

    let options: readonly NavOption[] | null = null;
    // The choices wait for the projects in use; the archived ones and the keys join as their pages come.
    if (switching && !overview.isPending) {
      const keys = new Map(
        (active.data?.pages ?? []).flatMap((page) => page.data).map((each) => [each.id, each.key]),
      );
      options = [
        ...rows.map((row) => ({
          id: row.projectId,
          name: row.name,
          key: keys.get(row.projectId) ?? '',
          mark: <HealthGlyph health={healthShapeOf(row)} />,
        })),
        ...archivedAll.map((each) => ({
          id: each.id,
          name: each.name,
          key: each.key,
          mark: ARCHIVED_MARK,
        })),
      ];
    }

    return {
      counters: { noProject: overview.data?.noProjectCount },
      rows: { projects, archived },
      actions: { projects: canEdit },
      header,
      options,
      prefetch,
    };
  }, [
    prefetch,
    overview.data,
    overview.isPending,
    overview.isError,
    overviewWhy,
    overview.refetch,
    archive.data,
    archive.isPending,
    archive.isError,
    archiveWhy,
    archive.hasNextPage,
    archive.isFetchingNextPage,
    archive.refetch,
    archive.fetchNextPage,
    active.data,
    project.data,
    project.isPending,
    project.isError,
    project.refetch,
    place.level,
    projectId,
    archivedOpen,
    switching,
    canEdit,
    collator,
    t,
    dayOf,
    locale,
  ]);

  // While the switcher is open every project is offered: the rest of the pages with keys and of the archive are asked for.
  useEffect(() => {
    if (!switching) return;
    // A page that failed is not asked for again on every draw: the switcher offers what came.
    if (active.hasNextPage && !active.isFetchingNextPage && !active.isFetchNextPageError)
      void active.fetchNextPage();
    if (archive.hasNextPage && !archive.isFetchingNextPage && !archive.isFetchNextPageError)
      void archive.fetchNextPage();
  }, [switching, active, archive]);

  useEffect(() => {
    onData(data);
  }, [data, onData]);
  return null;
};

export default ProjectsNavSource;
