/**
 * `/w/:slug/projects` — the Overview (design §6.5), the module's front door. Until the overview's table is built it draws
 * only what is already true of the workspace: how many projects are in use and how each health counts, against the viewer's
 * own day, and the line to the items with no project. With no project in use, the overview's final empty state.
 */
import { lazy, Suspense } from 'react';
import type { ProjectOverview } from '@purlay/types';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { projectInSearch } from '../../router/project-addresses';
import { Link, useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { ListColumn, ListHeader, ListSkeleton } from '../../ui/list-column';
import { ErrorState, GlyphEmptyState } from '../../ui/states';
import { NavToggle } from '../shell/nav';
import { useWorkspace } from '../shell/workspace';
import { HEALTHS, HEALTH_TONE, HEALTH_WORD, HealthMark } from './health';
import { useOverviewFailure, useProjectOverview } from './overview-query';

// Its own chunk: only an address the find made asks for it.
const OpenedProject = lazy(() => import('./opened-project'));

/** The line to the items with no project, drawn only while there are some. */
const NoProjectLine = ({ count }: { readonly count: number }): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  if (count === 0) return null;
  return (
    <p className="text-body text-ink-muted">
      <Link
        to="projectsNone"
        params={{ slug: workspace.slug }}
        className="inline-flex items-center gap-1 rounded-sm text-accent-text hover:underline"
      >
        <Icon name="task-list" size="sm" />
        {t('projects.overview.noProject', { count })}
      </Link>
    </p>
  );
};

/** How many projects stand in each health, in the overview's order; a health with none is not drawn. */
const HealthCounts = ({ rows }: { readonly rows: ProjectOverview['rows'] }): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <section aria-labelledby="projects-overview-health" className="flex flex-col gap-2">
      <h2 id="projects-overview-health" className="text-label text-ink-muted">
        {t('projects.overview.health')}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {HEALTHS.map((health) => {
          const count = rows.filter((row) => row.health === health).length;
          if (count === 0) return null;
          return (
            <li
              key={health}
              className="inline-flex items-center gap-2 rounded-lg border-hairline border-border-subtle bg-surface-100 px-3 py-2 shadow-card"
            >
              <HealthMark health={health} />
              <span className={cn('text-label', HEALTH_TONE[health])} aria-hidden="true">
                {t(HEALTH_WORD[health])}
              </span>
              <span className="font-mono text-label text-ink">{format.number(count)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export const OverviewScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { search } = useRoute();
  const opened = projectInSearch(search);
  const overview = useProjectOverview();
  const failure = useOverviewFailure();
  const rows = overview.data?.rows ?? [];

  let body: React.JSX.Element;
  if (overview.isPending) {
    body = <ListSkeleton label={t('projects.overview.loading')} />;
  } else if (overview.isError && overview.data === undefined) {
    body = (
      <ErrorState
        framed
        title={t('projects.overview.error.title')}
        body={failure(overview.error)}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void overview.refetch();
        }}
      />
    );
  } else if (rows.length === 0) {
    body = (
      <>
        {opened !== null && (
          <Suspense fallback={null}>
            <OpenedProject key={opened} projectId={opened} rows={rows} />
          </Suspense>
        )}
        <GlyphEmptyState
          glyph="table"
          tone="accent"
          title={t('projects.overview.empty.title')}
          body={t('projects.overview.empty.body')}
        />
        <NoProjectLine count={overview.data.noProjectCount} />
      </>
    );
  } else {
    body = (
      <>
        {opened !== null && (
          <Suspense fallback={null}>
            <OpenedProject key={opened} projectId={opened} rows={rows} />
          </Suspense>
        )}
        <HealthCounts rows={rows} />
        <NoProjectLine count={overview.data.noProjectCount} />
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListHeader>
        <div data-header-title="" className="flex min-w-0 flex-1 items-center gap-2">
          <NavToggle />
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 text-ink-subtle max-narrow:hidden"
          >
            <Icon name="table" size="lg" />
          </span>
          <h1 tabIndex={-1} className="whitespace-nowrap text-heading text-ink">
            {t('projects.overview.title')}
          </h1>
          {rows.length > 0 && (
            <span className="truncate text-label text-ink-muted max-narrow:hidden">
              {t('projects.overview.count', { count: rows.length })}
            </span>
          )}
        </div>
      </ListHeader>
      <ListColumn>{body}</ListColumn>
    </div>
  );
};
