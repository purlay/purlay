/**
 * A project's head, as the approved design draws it (2026-11-30): crumbs, the name, a line of its health, lead, due date, current
 * stage and progress; the people on it, Share and its menu (`project-menu.tsx`). The views bar and the toolbar under it are
 * `views/view-bar.tsx`'s (D-379) and `views/view-row.tsx`'s.
 *
 * Data honesty: progress is counted by items done (the design's "by estimate" needs the rollup, M4); the conversation link is
 * M7 and is not drawn; Share copies the project's address, the only sharing there is.
 */
import { memo, useMemo } from 'react';
import type { ProjectDetail, SnapshotItem, WorkspaceMember } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { Tooltip } from '../../ui/tooltip';
import { useWorkspace } from '../shell/workspace';
import { useWorkCopier } from './parts/work-toast';
import { shortDay } from './health-words';
import { useProjectOverview, useReadOverviewRow } from './overview-query';
import { Face } from './parts/face';
import { HealthPill } from './parts/health-pill';
import { WorkButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { PageTitle, pageTitleClasses } from '../../ui/page-head';
import { crumbLinkClasses } from './parts/work-page';
import { SkeletonBar } from './parts/work-states';
import { ProjectMenu } from './project-menu';
import type { Progress } from './project-tallies';
import { containerLabel } from './project-work';

const metaLabel = 'text-ink-tertiary';

/**
 * A name as a title draws it: a dash never starts a line, held to the word before it (G0a audit B6). Held by a span that does
 * not wrap, not by a no-break space, so the name read aloud and copied is the one written.
 */
const titleWords = (name: string): React.ReactNode =>
  name.split(/(\S+ [—–])/u).map((part, at) =>
    at % 2 === 1 ? (
      <span key={at} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );

/** The head's crumbs: back to Projects, and where the project stands (Active or Archived) once it is read. */
export const ProjectCrumbs = ({ trail }: { readonly trail?: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <nav
      aria-label={t('projects.panel.breadcrumb')}
      // On a phone the crumb is a finger's 40 tall, drawn up into the page's empty top padding so the title moves 10, not 20
      // (G0a audit B4).
      className="mb-2 flex items-center gap-1 text-control font-normal text-ink-tertiary max-phone:-mt-2-5"
    >
      <Link
        to="projectsOverview"
        params={{ slug: workspace.slug }}
        // On a phone drawn a finger's 40 tall, its words centred in it.
        className={cn(
          crumbLinkClasses,
          'max-phone:inline-flex max-phone:h-10 max-phone:items-center',
        )}
      >
        {t('projects.title')}
      </Link>
      {trail === undefined ? null : (
        <>
          <WorkGlyph name="chevron-right" size="xs" />
          <span>{trail}</span>
        </>
      )}
    </nav>
  );
};

/** Up to four faces of the people with items in the project, then how many more. */
const People = ({
  ids,
  members,
}: {
  readonly ids: readonly string[];
  readonly members: readonly WorkspaceMember[];
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const people = useMemo(
    () =>
      ids.flatMap((id) => {
        const user = members.find((member) => member.user.id === id)?.user;
        return user === undefined ? [] : [user];
      }),
    [ids, members],
  );
  if (people.length === 0) return null;
  const more = people.length - 4;
  return (
    <span
      role="img"
      aria-label={t('projects.head.people', { count: people.length })}
      className="inline-flex max-phone:hidden"
    >
      {people.slice(0, 4).map((person, at) => (
        <Face
          key={person.id}
          name={person.displayName}
          username={person.username}
          size="lg"
          ringed
          className={at === 0 ? '' : '-ml-0-5'}
        />
      ))}
      {more > 0 && (
        <span
          aria-hidden="true"
          className="-ml-0-5 inline-grid size-face-md place-items-center rounded-pill bg-surface-well text-initials-md text-ink-secondary shadow-face-ring"
        >
          {`+${format.number(more)}`}
        </span>
      )}
    </span>
  );
};

/** How much of the project's work is done, by count; nothing while it has none. */
const ProgressFact = ({ done, total }: Progress): React.JSX.Element | null => {
  const { t, format } = useI18n();
  if (total === 0) return null;
  const percent = Math.round((done / total) * 100);
  return (
    <span className="inline-flex items-center gap-2">
      <span className={metaLabel}>{t('projects.head.progress')}</span>
      <span
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t('projects.head.progress')}
        className="relative h-2 w-progress overflow-hidden rounded-pill bg-progress-track"
      >
        <span
          className="absolute inset-y-0 left-0 rounded-pill bg-accent transition-transform duration-layout ease-standard"
          style={{ width: `${String(percent)}%` }}
        />
      </span>
      <span className="tabular-nums">{format.percent(percent)}</span>
      <span className={cn(metaLabel, 'max-phone:hidden')}>{t('projects.head.byCount')}</span>
    </span>
  );
};

/** The line under the name: the project's health, lead, due date, current stage and progress. */
const ProjectFacts = ({
  project,
  progress,
  members,
}: {
  readonly project: ProjectDetail;
  readonly progress: Progress;
  readonly members: readonly WorkspaceMember[];
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const overview = useProjectOverview();
  const row = overview.data?.rows.find((each) => each.projectId === project.id);
  const lead = members.find((member) => member.user.id === project.leadId)?.user;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-5 text-control font-normal text-ink-secondary max-phone:gap-x-4 max-phone:gap-y-3">
      {/* The overview's read says the health and the stage, and may land after the project: their places wait as bars
          so the line does not grow, or wrap on a phone, when it lands (D-441). */}
      {row !== undefined ? (
        <HealthPill row={row} />
      ) : overview.isPending ? (
        <span aria-hidden="true" className="inline-flex items-center">
          <SkeletonBar className="h-pill w-28 rounded-pill" />
          {'\u00a0'}
        </span>
      ) : null}
      <span className="inline-flex items-center gap-2">
        <span className={metaLabel}>{t('projects.work.lead')}</span>
        {lead === undefined ? (
          <span>{t('projects.overview.lead.none')}</span>
        ) : (
          <>
            <Face name={lead.displayName} username={lead.username} size="sm" />
            {lead.displayName}
          </>
        )}
      </span>
      {project.dueOn === null ? null : (
        <span className="inline-flex items-center gap-2">
          <span className={metaLabel}>{t('projects.head.due')}</span>
          <span className="tabular-nums">{shortDay(locale, project.dueOn)}</span>
        </span>
      )}
      {row?.stage != null ? (
        <span className="inline-flex min-w-0 items-center gap-2 max-phone:hidden">
          <span className={metaLabel}>{containerLabel(t, project)}</span>
          <span className="truncate">{row.stage}</span>
        </span>
      ) : row === undefined && overview.isPending ? (
        <span aria-hidden="true" className="inline-flex items-center gap-2 max-phone:hidden">
          <span className={metaLabel}>{containerLabel(t, project)}</span>
          <SkeletonBar className="w-16" />
          {'\u00a0'}
        </span>
      ) : null}
      <ProgressFact {...progress} />
    </div>
  );
};

/** Copies the project's address. */
const ShareButton = ({ projectId }: { readonly projectId: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const copy = useWorkCopier();
  return (
    <Tooltip look="slip" side="bottom" content={t('projects.head.shareTip')}>
      <WorkButton
        glyph="link"
        className="max-phone:hidden"
        onClick={() => {
          copy(
            new URL(href('project', { slug: workspace.slug, projectId }), window.location.origin)
              .href,
            t('projects.head.linkCopied'),
          );
        }}
      >
        {t('projects.head.share')}
      </WorkButton>
    </Tooltip>
  );
};

/** Memoised, and given no items: a status change at 5 000 items leaves it as it is (D-369). */
export const ProjectHead = memo(function ProjectHead({
  project,
  progress,
  assigneeIds,
  members,
  onEdit,
  onTemplates,
  onRepeats,
  itemsNow,
}: {
  readonly project: ProjectDetail;
  /** Its progress as its items are now (`useProgress`). */
  readonly progress: Progress;
  /** The people with items in the project (`useAssigneeIds`), whose faces it draws. */
  readonly assigneeIds: readonly string[];
  readonly members: readonly WorkspaceMember[];
  readonly onEdit: () => void;
  readonly onTemplates: () => void;
  readonly onRepeats: () => void;
  /** The project's items as they are now, for its menu's delete. */
  readonly itemsNow: () => readonly SnapshotItem[];
}): React.JSX.Element {
  const { t } = useI18n();
  const archived = project.archivedAt !== null;
  return (
    <>
      <ProjectCrumbs
        trail={t(archived ? 'projects.head.crumbArchived' : 'projects.head.crumbActive')}
      />
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <PageTitle>{titleWords(project.name)}</PageTitle>
          <ProjectFacts project={project} progress={progress} members={members} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <People ids={assigneeIds} members={members} />
          <ShareButton projectId={project.id} />
          <ProjectMenu
            project={project}
            itemsNow={itemsNow}
            onEdit={onEdit}
            onTemplates={onTemplates}
            onRepeats={onRepeats}
          />
        </div>
      </div>
      {archived && (
        <p className="mt-4 flex items-center gap-2 rounded-row bg-pill-amber-bg px-3 py-2 text-note text-pill-amber-ink">
          <WorkGlyph name="archive" size="sm" />
          {t('projects.work.archived')}
        </p>
      )}
    </>
  );
});

/**
 * One place of the meta line while the project is read, drawn as the place is (`ProjectFacts`): its label and its value, a bar
 * each, so the line is about as long as it will be and wraps where it will (D-441).
 */
const WaitingPlace = ({
  desk = false,
  children,
}: {
  /** Hidden on a phone, as the place itself is. */
  readonly desk?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span className={cn('inline-flex items-center gap-2', desk && 'max-phone:hidden')}>
    {children}
    {'\u00a0'}
  </span>
);

/**
 * The head while the project is read (UX §9, D-441): the crumbs, the title's line, the meta line with its places (health, lead,
 * due date, stage, progress), and Share and the menu beside the title, each at the height and about the width it will have, so
 * the views' bar and the view under it stand where they will when the project lands. The places' names are the words they will
 * be, in the reader's language, so the line wraps on a phone where it will; bars stand for what the project says. Which
 * places the project has (a due day, a stage, any work to show progress of) the overview's row says when it is already read as
 * the head is first drawn, as it is when the project is opened from the Overview or the sidebar (D-447). It is not read again
 * while the head waits: a row landing then would move everything under the head, as the project landing would. Without it every
 * place is drawn, and a project with fewer, or with longer words, draws its line a little shorter or longer.
 */
export const ProjectHeadWaiting = ({
  health = true,
  projectId,
}: {
  /** A project's head: its health, lead, due day, stage and progress. Off, the items with no project: two counts and words. */
  readonly health?: boolean;
  /** The project read, when it is known: its overview row says which places its head has. */
  readonly projectId?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const row = useReadOverviewRow(projectId);
  return (
    <div data-head-place="">
      <ProjectCrumbs />
      <div aria-hidden="true" className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className={cn(pageTitleClasses, 'flex items-center')}>
            <SkeletonBar className="h-5 w-2/5" />
            {'\u00a0'}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-5 text-control max-phone:gap-x-4 max-phone:gap-y-3">
            {health ? (
              <>
                <WaitingPlace>
                  <SkeletonBar className="h-pill w-28 rounded-pill" />
                </WaitingPlace>
                <WaitingPlace>
                  <span className={metaLabel}>{t('projects.work.lead')}</span>
                  <SkeletonBar className="h-5 w-5 rounded-pill" />
                  <SkeletonBar className="w-20" />
                </WaitingPlace>
                {row?.dueOn === null ? null : (
                  <WaitingPlace>
                    <span className={metaLabel}>{t('projects.head.due')}</span>
                    <SkeletonBar className="w-10" />
                  </WaitingPlace>
                )}
                {row?.stage === null ? null : (
                  <WaitingPlace desk>
                    <SkeletonBar className="w-12" />
                    <SkeletonBar className="w-16" />
                  </WaitingPlace>
                )}
                {row?.totalItems === 0 ? null : (
                  <WaitingPlace>
                    <span className={metaLabel}>{t('projects.head.progress')}</span>
                    {/* The progress bar's own empty track, as it is drawn before any work is done. */}
                    <span className="block h-2 w-progress rounded-pill bg-progress-track" />
                    <SkeletonBar className="w-6" />
                    <SkeletonBar className="w-20 max-phone:hidden" />
                  </WaitingPlace>
                )}
              </>
            ) : (
              // The items with no project: their two counts, and on a desk the words that say what they are.
              <>
                <WaitingPlace>
                  <SkeletonBar className="w-12" />
                </WaitingPlace>
                <WaitingPlace>
                  <SkeletonBar className="w-12" />
                </WaitingPlace>
                <WaitingPlace desk>
                  <SkeletonBar className="w-28" />
                </WaitingPlace>
              </>
            )}
          </div>
        </div>
        {health ? (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <SkeletonBar className="h-control w-24 rounded-md max-phone:hidden" />
            <SkeletonBar className="h-control w-8 rounded-md" />
          </div>
        ) : null}
      </div>
    </div>
  );
};
