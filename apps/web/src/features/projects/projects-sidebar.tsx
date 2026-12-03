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
import type { HealthReason } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import type { RouteName } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { Tooltip } from '../../ui/tooltip';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { HEALTHS, HEALTH_WORD, type Health } from './health';
import {
  ARCHIVED_TOGGLE_ID,
  useArchivedProjects,
  useOverviewFailure,
  useProjectOverview,
} from './overview-query';
import { HealthGlyph, type HealthShape } from './parts/pill';
import { useCanEditProjects, useDescribeWorkFailure } from './projects-api';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { useNewItem } from './new-item';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';

/**
 * The approved design's navigation row (spec §5): 32px, 13px words, a 16px glyph in the muted navigation ink. Where you are
 * reads at a glance (polish v5.2): a deeper fill than the pointer's, the words in semibold, the glyph in the accent.
 */
const rowClasses =
  'flex h-control w-full shrink-0 min-w-0 items-center gap-2-5 rounded-md pr-2 pl-2-5 text-left text-control text-nav-ink transition-colors duration-hover ease-standard hover:bg-nav-hover max-narrow:h-touch';
const hereClasses =
  'bg-work-nav-selected font-semibold hover:bg-work-nav-selected [&>svg]:text-accent-text';
const glyphClasses = 'text-nav-ink-muted';
const headClasses =
  'flex h-7 items-center pr-1 pl-2-5 text-fine-loose font-semibold text-nav-ink-muted';

/**
 * New item at the column's head, beside the workspace's name (design §6.34; tooltip "New item  C"): on a project's screen it opens
 * the add line of the current stage, as C does there (`screen-keys.ts`); elsewhere in Projects it opens No project with its add
 * line, and C does the same — an item in no project is moved to a project from its panel (owner question Q6: the New item
 * dialog is not drawn yet). A guest makes nothing and is offered nothing.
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
      className="ml-auto"
      onClick={open}
    />
  );
};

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
    <div role="alert" className="flex flex-col items-start gap-1 px-2-5 py-1">
      <p className="text-fine text-nav-ink-muted">{`${t(words)} ${reason}`}</p>
      <WorkButton tier="ghost" height="small" onClick={onRetry}>
        {t('common.retry')}
      </WorkButton>
    </div>
  );
};

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus label={t('common.loading')} className="flex flex-col gap-2 px-2-5 py-2">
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
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly count?: number | undefined;
}): React.JSX.Element => {
  const { format } = useI18n();
  const { workspace } = useWorkspace();
  const { match } = useRoute();
  const here =
    match.name === route || (route === 'projectsOverview' && match.name === 'projectsNew');
  return (
    <Link
      to={route}
      params={{ slug: workspace.slug }}
      {...(here ? { 'aria-current': 'page' as const } : {})}
      className={cn(rowClasses, here && hereClasses)}
    >
      <WorkGlyph name={glyph} className={glyphClasses} />
      <span className="min-w-0 truncate">{label}</span>
      {count !== undefined && (
        // Heard as it is seen: the place's name and its figure, so the name a person says is the one a voice control knows.
        <span className="ml-auto text-fine-loose font-medium text-nav-ink-muted tabular-nums">
          {format.number(count)}
        </span>
      )}
    </Link>
  );
};

/** The views of a project, listed under it while it is open: List and Board, then the two that are not here yet. */
const VIEWS = [
  { id: 'list', glyph: 'list', label: 'projects.view.list' },
  { id: 'board', glyph: 'board', label: 'projects.view.board' },
] as const satisfies readonly { id: string; glyph: WorkGlyphName; label: PlainKey }[];
const SOON = [
  { glyph: 'timeline', label: 'projects.view.timeline', tip: 'projects.view.timelineSoon' },
  { glyph: 'calendar', label: 'projects.view.calendar', tip: 'projects.view.calendarSoon' },
] as const satisfies readonly { glyph: WorkGlyphName; label: PlainKey; tip: PlainKey }[];

/** A view under its project: as tall as a row (32), its words in the regular weight unless it is where you are. */
const subRowClasses =
  'flex h-row w-full min-w-0 items-center gap-2-5 rounded-md pr-2 pl-2-5 text-left text-control text-nav-ink transition-colors duration-hover ease-standard max-narrow:h-touch';

/** A project as the sidebar lists it: a link with its health's shape and its name, the whole name for a screen reader. */
const ProjectRow = ({
  projectId,
  name,
  health,
}: {
  readonly projectId: string;
  readonly name: string;
  readonly health?: HealthShape;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, search } = useRoute();
  const open = match.name === 'project' && match.params.projectId === projectId;
  const view = new URLSearchParams(search).get('view') ?? 'list';
  const word =
    health === undefined
      ? undefined
      : t(health === 'empty' ? 'projects.health.empty' : HEALTH_WORD[health]);
  return (
    <li className="flex flex-col">
      <Link
        to="project"
        params={{ slug: workspace.slug, projectId }}
        {...(open ? { 'aria-expanded': true } : {})}
        // Where you are is the view under it (List or Board), never the project's row as well: one current place for a reader.
        aria-current={undefined}
        title={word === undefined ? name : `${name} — ${word}`}
        className={rowClasses}
      >
        {health === undefined ? (
          <WorkGlyph name="archive" size="sm" className={glyphClasses} />
        ) : (
          <HealthGlyph health={health} />
        )}
        <span className="min-w-0 truncate">{name}</span>
        {word === undefined ? null : <VisuallyHidden>{`, ${word}`}</VisuallyHidden>}
      </Link>
      {open && (
        <ul className="relative flex flex-col pl-5-5">
          <span
            aria-hidden="true"
            className="absolute inset-y-0-5 left-4-25 border-l-hairline border-work-nav-border"
          />
          {VIEWS.map((each) => {
            const chosen = view === each.id;
            return (
              <li key={each.id}>
                <Link
                  to="project"
                  params={{ slug: workspace.slug, projectId }}
                  {...(each.id === 'list' ? {} : { search: `view=${each.id}` })}
                  aria-current={chosen ? 'page' : undefined}
                  className={cn(
                    subRowClasses,
                    'hover:bg-nav-hover',
                    chosen ? hereClasses : 'font-normal',
                  )}
                >
                  <WorkGlyph name={each.glyph} className={glyphClasses} />
                  <span className="min-w-0 truncate">{t(each.label)}</span>
                </Link>
              </li>
            );
          })}
          {SOON.map((each) => (
            <li key={each.label}>
              <Tooltip look="slip" side="right" content={t(each.tip)}>
                <button
                  type="button"
                  aria-disabled="true"
                  className={cn(subRowClasses, 'cursor-default font-normal text-nav-ink-muted')}
                >
                  <WorkGlyph name={each.glyph} className={glyphClasses} />
                  <span className="min-w-0 truncate">{t(each.label)}</span>
                  <span className="ml-auto text-door font-normal text-nav-ink-muted">
                    {t('projects.view.soon')}
                  </span>
                </button>
              </Tooltip>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

/** The archived projects, asked for only when the section is opened, a page at a time. */
const ArchivedList = ({ collator }: { readonly collator: Intl.Collator }): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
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
      <p className="px-2-5 py-1 text-fine text-nav-ink-muted">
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
        <WorkButton
          tier="ghost"
          height="small"
          className="self-start"
          disabled={archived.isFetchingNextPage}
          onClick={() => {
            void archived.fetchNextPage();
          }}
        >
          {t('projects.sidebar.more')}
        </WorkButton>
      )}
    </>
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

const ProjectsSidebar = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { workspace } = useWorkspace();
  const canEdit = useCanEditProjects();
  const overview = useProjectOverview();
  const failure = useOverviewFailure();
  const [archivedAsked, setArchivedOpen] = useState<boolean | null>(null);
  const none = overview.data?.rows.length === 0;
  // The first page of the archive is asked for at once: its length is the count beside the folded section's name, and with
  // no project in use whether any is archived decides what the list says and opens the archive where one is.
  const archive = useArchivedProjects(true);
  const archivedFirst = archive.data?.pages[0];
  const archivedCount =
    archivedFirst !== undefined && !archive.hasNextPage ? archivedFirst.data.length : undefined;
  const allArchived = none && (archivedFirst?.data.length ?? 0) > 0;
  const archivedOpen = archivedAsked ?? allArchived;
  // By health, as the Overview groups them (late first), then by name as the person's language sorts: `İ` and `ı` where
  // Turkish puts them.
  const collator = useMemo(() => new Intl.Collator(locale, { sensitivity: 'base' }), [locale]);
  const rows = useMemo(
    () =>
      [...(overview.data?.rows ?? [])].sort(
        (a, b) =>
          HEALTHS.indexOf(a.health) - HEALTHS.indexOf(b.health) || collator.compare(a.name, b.name),
      ),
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
      <p className="px-2-5 py-1 text-fine text-nav-ink-muted">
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
            health={healthShapeOf(row)}
          />
        ))}
      </ul>
    );
  }

  return (
    <nav
      aria-label={t('projects.title')}
      className="work-type work-surface flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-1 pb-4"
    >
      <Place route="projectsOverview" glyph="overview" label={t('projects.overview.title')} />
      <Place
        route="projectsNone"
        glyph="tray"
        label={t('projects.none.title')}
        count={overview.data?.noProjectCount}
      />
      <section aria-labelledby="projects-sidebar-projects" className="mt-5 flex shrink-0 flex-col">
        <div className={cn(headClasses, 'mb-0-5')}>
          <h2 id="projects-sidebar-projects">{t('projects.title')}</h2>
          {/* A guest sees projects and makes none (design §6.7): nothing is offered that would be refused. */}
          {canEdit ? (
            <Tooltip look="slip" side="bottom" content={t('projects.newProject.title')}>
              <Link
                to="projectsNew"
                params={{ slug: workspace.slug }}
                aria-label={t('projects.newProject.title')}
                // 24 drawn, 32 to press (polish v5.2: no target under 24); a finger's 44 below the narrow line.
                className="press-icon relative ml-auto inline-grid size-6 place-items-center rounded-md text-nav-ink-muted after:absolute after:-inset-1 hover:bg-nav-hover hover:text-nav-ink max-narrow:size-touch"
              >
                <WorkGlyph name="plus" size="sm" />
              </Link>
            </Tooltip>
          ) : null}
        </div>
        {projects}
      </section>
      <section className="mt-5 flex shrink-0 flex-col">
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
              headClasses,
              'mb-0-5 w-full gap-1-5 rounded-md text-left max-narrow:h-touch',
            )}
          >
            <WorkGlyph
              name="chevron"
              size="xs"
              className="transition-transform duration-opening ease-standard"
              turned={!archivedOpen}
            />
            {t('projects.sidebar.archived')}
            {archivedCount === undefined || archivedCount === 0 ? null : (
              <span className="ml-auto pr-2 font-medium tabular-nums">
                <span aria-hidden="true">{format.number(archivedCount)}</span>
                <VisuallyHidden>
                  {t('projects.sidebar.archivedCount', { count: archivedCount })}
                </VisuallyHidden>
              </span>
            )}
          </button>
        </h2>
        <div id="projects-sidebar-archived" className="flex flex-col" hidden={!archivedOpen}>
          {archivedOpen && <ArchivedList collator={collator} />}
        </div>
      </section>
    </nav>
  );
};

export default ProjectsSidebar;
