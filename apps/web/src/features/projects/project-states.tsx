/**
 * A project's screen while there is no project to draw, or not yet: waiting in the shape its view will have, failed with Retry
 * where the items would be, or gone, with the way back to the Overview.
 */
import type { ProjectStatus } from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { PageTitle, pageTitleClasses } from '../../ui/page-head';
import { useWorkspace } from '../shell/workspace';
import { hueOfTone } from './parts/pill';
import { workButtonClasses } from './parts/work-button';
import { WorkPage } from './parts/work-page';
import { SkeletonRows, WorkError } from './parts/work-states';
import { ProjectCrumbs } from './project-head';
import type { FailedRead } from './project-source';
import { SkeletonBoard } from './views/board-skeleton';
import { SkeletonCalendar } from './views/calendar-skeleton';
import type { ShippedViewKind } from './views/shipped-views';
import { SkeletonTimeline } from './views/timeline-skeleton';

/**
 * A view while it loads, in its own shape, so nothing moves when it lands: the List's rows (the approved design's skeleton); the
 * Board's columns in their statuses' tones once the project's statuses are known, rows until then (D-392); the Timeline's
 * outline and scale with a few bars (D-398); the Calendar's weekday row and five weeks of days (D-406).
 */
export const ViewSkeleton = ({
  kind,
  statuses,
}: {
  readonly kind: ShippedViewKind;
  readonly statuses: readonly ProjectStatus[] | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (kind === 'timeline') return <SkeletonTimeline label={t('projects.timeline.loading')} />;
  if (kind === 'calendar') return <SkeletonCalendar label={t('projects.calendar.loading')} />;
  if (kind === 'board' && statuses !== undefined)
    return (
      <SkeletonBoard
        label={t('projects.work.loading')}
        hues={statuses.map((status) => hueOfTone(status.tone))}
        wipRow={statuses.some((status) => status.wipLimit !== null)}
      />
    );
  return <SkeletonRows label={t('projects.work.loading')} rows={8} />;
};

/**
 * The head of a project that could not be read (addendum Q11): its crumb back to Projects, and the title's place left empty —
 * no skeleton bars over an error, which would say something is still coming. The error and Retry are the view's.
 */
export const FailedHead = (): React.JSX.Element => (
  <div data-head-place="">
    <ProjectCrumbs />
    {/* The title's height, empty, so the view switch and the error stand where they will. */}
    <div aria-hidden="true" className={cn(pageTitleClasses, 'invisible')}>
      {'\u00a0'}
    </div>
  </div>
);

/** The project or its items could not be read: why, and Retry, in the view's place. */
export const ProjectError = ({
  read: { failure, retry },
}: {
  readonly read: FailedRead;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  return (
    <WorkError
      className="mt-6"
      title={t('projects.work.error.title')}
      body={describe(failure)}
      failure={failure}
      retryLabel={t('common.retry')}
      onRetry={retry}
    />
  );
};

/** A project of another workspace, or deleted. */
export const GoneProject = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <WorkPage title={t('projects.work.gone.title')}>
      <div data-screen="project" className="flex flex-col items-start gap-3">
        <PageTitle barred>{t('projects.work.gone.title')}</PageTitle>
        <p className="text-row text-ink-secondary">{t('projects.work.gone.body')}</p>
        <Link
          to="projectsOverview"
          params={{ slug: workspace.slug }}
          className={workButtonClasses('secondary')}
        >
          {t('projects.work.backToOverview')}
        </Link>
      </div>
    </WorkPage>
  );
};
