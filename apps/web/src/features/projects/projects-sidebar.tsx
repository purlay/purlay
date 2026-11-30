/**
 * Projects' sidebar (design §6.10), drawn by the shell between the workspace's band and the account row while a screen of
 * the module is open: the Overview, the items with no project and how many, then the projects in use by name, each with its
 * health, and a folded section of the archived ones.
 *
 * - **One source of health** (design §6.4): the marks are read from the overview's answer for the viewer's own day, the
 *   same request the overview screen makes, so the two never disagree.
 * - **Each list owns its states**: a list that cannot load says so with Retry where it stands; the links above it and the
 *   screen beside it stay.
 * - **A project is a link to its screen**, marked while it is open, with its views (List, Board) under it then, so the pages of
 *   what is open are where the product's pages are; **New project** is the heading's `+`.
 *
 * Loaded from the manifest's `sidebar` (a chunk of its own); the shell carries none of it.
 */
import { useMemo, useState } from 'react';
import { Icon, type GlyphName } from '../../components/icon';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import type { RouteName } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { navRowAwayClasses, navRowClasses, navRowHereClasses } from '../../ui/nav-row';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useWorkspace } from '../shell/workspace';
import { HealthMark } from './health';
import {
  ARCHIVED_TOGGLE_ID,
  useArchivedProjects,
  useOverviewFailure,
  useProjectOverview,
} from './overview-query';

const headingClasses = 'px-2 text-caption font-semibold text-nav-ink-muted';

/** A list's failure where the list stands: what failed and Retry, nothing more. */
const ListFailure = ({
  words,
  reason,
  onRetry,
}: {
  readonly words: PlainKey;
  /** Why, as the failure says it: a refusal is not a server that did not answer. */
  readonly reason: string;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-start gap-1 px-2 py-1">
      <p className="text-caption text-nav-ink-muted">{`${t(words)} ${reason}`}</p>
      <Button variant="ghost" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
};

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus label={t('common.loading')} className="flex flex-col gap-2 px-2 py-1">
      <Skeleton />
      <Skeleton />
    </LoadingStatus>
  );
};

/** A place of the module: a link with its glyph, marked while its screen is open, and a count where it has one. */
const Place = ({
  route,
  glyph,
  label,
  count,
}: {
  readonly route: RouteName & ('projectsOverview' | 'projectsNone');
  readonly glyph: GlyphName;
  readonly label: string;
  readonly count?: number | undefined;
}): React.JSX.Element => {
  const { format } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const here = match.name === route;
  return (
    <Link
      to={route}
      params={{ slug: workspace.slug }}
      className={cn(navRowClasses, here ? navRowHereClasses : navRowAwayClasses)}
    >
      <Icon name={glyph} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && (
        // Heard as it is seen: the place's name and its figure, so the name a person says is the one a voice control knows.
        <span className="font-mono text-caption text-nav-ink-muted">{format.number(count)}</span>
      )}
    </Link>
  );
};

/** The views of a project, listed under it while it is open. */
const VIEWS = [
  { id: 'list', glyph: 'bullet-list', label: 'projects.view.list' },
  { id: 'board', glyph: 'board', label: 'projects.view.board' },
] as const satisfies readonly { id: string; glyph: GlyphName; label: PlainKey }[];

/** A project as the sidebar lists it: a link with its health and its name, the whole name for a screen reader. */
const ProjectRow = ({
  projectId,
  name,
  health,
}: {
  readonly projectId: string;
  readonly name: string;
  readonly health?: Parameters<typeof HealthMark>[0]['health'];
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, search } = useRoute();
  const here = match.name === 'project' && match.params.projectId === projectId;
  const view = new URLSearchParams(search).get('view') ?? 'list';
  return (
    <li className="flex flex-col">
      <Link
        to="project"
        params={{ slug: workspace.slug, projectId }}
        className={cn(navRowClasses, here ? navRowHereClasses : navRowAwayClasses)}
      >
        {health === undefined ? (
          <span aria-hidden="true" className="inline-flex shrink-0 text-nav-ink-muted">
            <Icon name="archive" size="sm" />
          </span>
        ) : (
          <HealthMark health={health} />
        )}
        {/* A long name is cut to the column; the pointer reads it whole. */}
        <span className="min-w-0 flex-1 truncate" title={name}>
          {name}
        </span>
      </Link>
      {here && (
        <ul className="flex flex-col pl-6">
          {VIEWS.map((each) => {
            const chosen = view === each.id;
            return (
              <li key={each.id}>
                <Link
                  to="project"
                  params={{ slug: workspace.slug, projectId }}
                  {...(each.id === 'list' ? {} : { search: `view=${each.id}` })}
                  aria-current={chosen ? 'page' : undefined}
                  className={cn(navRowClasses, chosen ? navRowHereClasses : navRowAwayClasses)}
                >
                  <Icon name={each.glyph} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{t(each.label)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
};

/** The archived projects, asked for only when the section is opened, a page at a time. */
const ArchivedList = ({ collator }: { readonly collator: Intl.Collator }): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const archived = useArchivedProjects(true);
  const names = useMemo(
    () =>
      (archived.data?.pages ?? [])
        .flatMap((page) => page.data)
        .sort((a, b) => collator.compare(a.name, b.name)),
    [archived.data, collator],
  );
  if (archived.isPending) return <Waiting />;
  if (archived.isError && archived.data === undefined) {
    return (
      <ListFailure
        words="projects.sidebar.error"
        reason={describe(archived.error)}
        onRetry={() => {
          void archived.refetch();
        }}
      />
    );
  }
  if (names.length === 0) {
    return (
      <p className="px-2 py-1 text-caption text-nav-ink-muted">
        {t('projects.sidebar.archivedEmpty')}
      </p>
    );
  }
  return (
    <>
      <ul className="flex flex-col">
        {names.map((project) => (
          <ProjectRow key={project.id} projectId={project.id} name={project.name} />
        ))}
      </ul>
      {archived.hasNextPage && (
        <Button
          variant="ghost"
          className="self-start"
          busy={archived.isFetchingNextPage}
          onClick={() => {
            void archived.fetchNextPage();
          }}
        >
          {t('projects.sidebar.more')}
        </Button>
      )}
    </>
  );
};

const ProjectsSidebar = (): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const overview = useProjectOverview();
  const failure = useOverviewFailure();
  const [archivedAsked, setArchivedOpen] = useState<boolean | null>(null);
  const none = overview.data?.rows.length === 0;
  // With no project in use, whether any is archived decides what the list says, and opens the archive where one is.
  const archive = useArchivedProjects(none);
  const allArchived = none && (archive.data?.pages[0]?.data.length ?? 0) > 0;
  const archivedOpen = archivedAsked ?? allArchived;
  // By name, as the person's language sorts: `İ` and `ı` where Turkish puts them.
  const collator = useMemo(() => new Intl.Collator(locale, { sensitivity: 'base' }), [locale]);
  const rows = useMemo(
    () => [...(overview.data?.rows ?? [])].sort((a, b) => collator.compare(a.name, b.name)),
    [overview.data, collator],
  );

  let projects: React.JSX.Element;
  if (overview.isPending) projects = <Waiting />;
  else if (overview.isError && overview.data === undefined) {
    projects = (
      <ListFailure
        words="projects.sidebar.error"
        reason={failure(overview.error)}
        onRetry={() => {
          void overview.refetch();
        }}
      />
    );
  } else if (rows.length === 0) {
    projects = (
      <p className="px-2 py-1 text-caption text-nav-ink-muted">
        {t(allArchived ? 'projects.overview.allArchived.title' : 'projects.overview.empty.title')}
      </p>
    );
  } else {
    projects = (
      <ul className="flex flex-col">
        {rows.map((row) => (
          <ProjectRow
            key={row.projectId}
            projectId={row.projectId}
            name={row.name}
            health={row.health}
          />
        ))}
      </ul>
    );
  }

  return (
    <nav
      aria-label={t('projects.title')}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pt-3 pb-4"
    >
      <div className="flex flex-col gap-1">
        <Place route="projectsOverview" glyph="table" label={t('projects.overview.title')} />
        <Place
          route="projectsNone"
          glyph="task-list"
          label={t('projects.none.title')}
          count={overview.data?.noProjectCount}
        />
      </div>
      <section aria-labelledby="projects-sidebar-projects" className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <h2 id="projects-sidebar-projects" className={headingClasses}>
            {t('projects.title')}
          </h2>
          <Link
            to="projectsNew"
            params={{ slug: workspace.slug }}
            aria-label={t('projects.newProject.title')}
            title={t('projects.newProject.title')}
            className="inline-flex size-control items-center justify-center rounded-md text-nav-ink-muted transition-colors duration-hover ease-standard hover:bg-nav-hover hover:text-nav-ink max-narrow:size-touch"
          >
            <Icon name="add" size="sm" />
          </Link>
        </div>
        {projects}
      </section>
      <section className="flex flex-col gap-1">
        <h2>
          <button
            type="button"
            aria-expanded={archivedOpen}
            aria-controls="projects-sidebar-archived"
            id={ARCHIVED_TOGGLE_ID}
            onClick={() => {
              setArchivedOpen(!archivedOpen);
            }}
            className={cn(
              headingClasses,
              'flex h-control w-full items-center gap-1 rounded-md text-left transition-colors duration-hover ease-standard hover:text-nav-ink max-narrow:h-touch',
            )}
          >
            <Icon name={archivedOpen ? 'collapse' : 'expand'} size="sm" />
            {t('projects.sidebar.archived')}
          </button>
        </h2>
        <div id="projects-sidebar-archived" className="flex flex-col gap-1" hidden={!archivedOpen}>
          {archivedOpen && <ArchivedList collator={collator} />}
        </div>
      </section>
    </nav>
  );
};

export default ProjectsSidebar;
