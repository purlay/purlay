/**
 * The trash of a project, or of the items in no project (D-508): what was deleted, the last first, each put back or deleted for good
 * by whoever may, and all of it emptied at once. Every member reads it; a guest has none. It is reached from the project's menu,
 * or from the head of the items with no project, and its trail leads back there.
 */
import { TRASH_KEPT_DAYS, type ProjectDetail } from '@purlay/types';
import { useRef } from 'react';
import { codeOf, useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { PageHead } from '../../../ui/page-head';
import { cn } from '../../../ui/cn';
import { useWorkspace } from '../../shell/workspace';
import { workButtonClasses } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { crumbLinkClasses, WorkPage } from '../parts/work-page';
import { SkeletonBar, WorkError, WorkState } from '../parts/work-states';
import { GoneProject } from '../project-states';
import { useProject } from '../project-work';
import { useCanEditProjects } from '../projects-api';
import { EmptyTrashButton } from './empty-trash';
import { TrashList, TrashWaiting } from './trash-list';
import { useTrash } from './trash-queries';

/** Back to where the items are: the project's own screen, or that of the items in no project. */
const HomeLink = ({
  projectId,
  className,
  children,
}: {
  readonly projectId: string | null;
  readonly className: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { slug } = useWorkspace().workspace;
  return projectId === null ? (
    <Link to="projectsNone" params={{ slug }} className={className}>
      {children}
    </Link>
  ) : (
    <Link to="project" params={{ slug, projectId }} className={className}>
      {children}
    </Link>
  );
};

const TrashCrumbs = ({
  projectId,
  name,
}: {
  readonly projectId: string | null;
  /** The project's name, once it is known. */
  readonly name: string | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { slug } = useWorkspace().workspace;
  return (
    <nav
      aria-label={t('projects.panel.breadcrumb')}
      className="mb-2 flex items-center gap-1 text-control font-normal text-ink-tertiary"
    >
      <Link to="projectsOverview" params={{ slug }} className={crumbLinkClasses}>
        {t('projects.title')}
      </Link>
      {name === undefined ? null : (
        <>
          <WorkGlyph name="chevron-right" size="xs" />
          {/* It clips what is too long, so it is as tall as the link's press: 44 on a phone, taking no room. */}
          <span className="min-w-0 truncate py-1 -my-1 max-phone:-my-3 max-phone:py-3">
            <HomeLink projectId={projectId} className={crumbLinkClasses}>
              {name}
            </HomeLink>
          </span>
        </>
      )}
    </nav>
  );
};

/** How many items are in it, and for how long: a bar holds the number's place until it is read. */
const TrashCount = ({
  items,
  waiting,
}: {
  readonly items: number | undefined;
  readonly waiting: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p
      className={cn(
        'mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-control font-normal text-ink-secondary max-phone:mt-0',
        // As tall as the button beside it, before it is there too.
        items !== 0 && 'max-phone:min-h-touch',
      )}
    >
      {/* The count last: it comes with the answer, and moves nothing when it does. */}
      <span className="text-ink-tertiary max-phone:hidden">
        {t('projects.trash.kept', { days: TRASH_KEPT_DAYS })}
      </span>
      {waiting ? <SkeletonBar className="w-10" /> : null}
      {items === undefined || items === 0 ? null : (
        <span className="tabular-nums">{t('projects.trash.items', { count: items })}</span>
      )}
    </p>
  );
};

const TrashPlace = ({ projectId }: { readonly projectId: string | null }): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const project = useProject(projectId ?? '');
  const trash = useTrash(projectId);
  const title = useRef<HTMLHeadingElement>(null);
  const [first] = trash.data?.pages ?? [];
  if (codeOf(trash.error) === 'PROJECT_NOT_FOUND') return <GoneProject />;
  const detail: ProjectDetail | undefined = project.data;
  const name = projectId === null ? t('projects.none.title') : detail?.name;
  const newest = first?.data[0];
  return (
    <WorkPage title={t('projects.trash.title')}>
      <TrashCrumbs projectId={projectId} name={name} />
      <PageHead
        title={t('projects.trash.title')}
        titleRef={title}
        actions={
          first !== undefined && newest?.mayPurge === true ? (
            <EmptyTrashButton
              projectId={projectId}
              items={first.items}
              through={newest.deletionId}
              title={title}
            />
          ) : null
        }
      >
        <TrashCount items={first?.items} waiting={first === undefined && !trash.isError} />
      </PageHead>
      {/* A phone's line has the count and the button; how long the items stay has the next to itself. */}
      <p className="mt-2 mb-0 text-control font-normal text-ink-tertiary phone:hidden">
        {t('projects.trash.kept', { days: TRASH_KEPT_DAYS })}
      </p>
      {detail?.archivedAt == null ? null : (
        <p className="mt-4 mb-0 flex items-start gap-2 rounded-row bg-pill-amber-bg px-3 py-2 text-note text-pill-amber-ink">
          <WorkGlyph name="archive" size="sm" className="mt-0-5" />
          {t('projects.trash.archived')}
        </p>
      )}
      {trash.data === undefined ? (
        trash.isError ? (
          <WorkError
            className="mt-6"
            title={t('projects.trash.error')}
            body={describe(trash.error)}
            failure={trash.error}
            retryLabel={t('common.retry')}
            onRetry={() => {
              void trash.refetch();
            }}
          />
        ) : (
          <TrashWaiting keyed={projectId !== null} />
        )
      ) : newest === undefined ? (
        <WorkState
          className="mt-6"
          glyph="trash"
          title={t('projects.trash.none.title')}
          body={t(
            projectId === null ? 'projects.trash.none.bodyNoProject' : 'projects.trash.none.body',
          )}
          actions={
            <HomeLink
              projectId={projectId}
              className={workButtonClasses('secondary', undefined, undefined, 'touch')}
            >
              {t(
                projectId === null
                  ? 'projects.trash.none.backNoProject'
                  : 'projects.trash.none.back',
              )}
            </HomeLink>
          }
        />
      ) : (
        <TrashList trash={trash} project={detail} noProject={projectId === null} title={title} />
      )}
    </WorkPage>
  );
};

const TrashScreen = ({ projectId }: { readonly projectId: string | null }): React.JSX.Element => {
  const { t } = useI18n();
  if (useCanEditProjects()) return <TrashPlace projectId={projectId} />;
  return (
    <WorkPage title={t('projects.trash.title')}>
      <PageHead title={t('projects.trash.title')} />
      <WorkState
        className="mt-6"
        glyph="lock"
        title={t('projects.trash.guest.title')}
        body={t('projects.trash.guest.body')}
      />
    </WorkPage>
  );
};

export default TrashScreen;
