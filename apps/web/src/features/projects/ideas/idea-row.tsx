/**
 * One idea's row in Fikirler (D-451, approved design): its kind and key, its title with a bug's severity and a "back from
 * Sonra" chip (in Kararlar its reason's first line, under it), its trace, score, votes, source and who wrote it when. The
 * row is a link to the idea's panel; the list moves the focus between rows and gives a digit to the score (`ideas-list.tsx`). On a phone the
 * row is its title, its severity and its trace under it, and its score.
 */
import { ideaKey, type Idea } from '@purlay/types';
import { memo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { systemClock } from '../../../system-clock';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { shortDay } from '../health-words';
import { Face } from '../parts/face';
import { pillLook } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import { KindGlyph, scoreWords, SeverityMark, SourceMark, TraceBar } from './idea-marks';
import { decisionOf, firstLine, isReturned, scoreValueOf, traceOf } from './ideas-model';

/** The columns' widths at a desk, shared by the head and the rows so they line up. */
export const IDEA_COL = {
  key: 'w-20 shrink-0',
  trace: 'w-24 shrink-0 max-desk:hidden',
  score: 'w-14 shrink-0 text-right',
  votes: 'w-12 shrink-0',
  source: 'w-28 shrink-0 max-desk:hidden',
  author: 'w-28 shrink-0 max-desk:hidden',
} as const;

export interface IdeaRowAuthor {
  readonly name: string;
  readonly username: string;
}

interface IdeaRowProps {
  readonly idea: Idea;
  readonly slug: string;
  /** The address the row opens: the list's own, with this idea. */
  readonly search: string;
  readonly author: IdeaRowAuthor | null;
  readonly open: boolean;
  /** The row the list's arrows stand on: the one reached by Tab (roving focus). */
  readonly reachable: boolean;
}

export const IdeaRow = memo(function IdeaRow({
  idea,
  slug,
  search,
  author,
  open,
  reachable,
}: IdeaRowProps): React.JSX.Element {
  const { t, format, locale } = useI18n();
  const key = ideaKey(idea.number);
  const trace = traceOf(idea);
  const score = scoreValueOf(idea);
  const decision = decisionOf(idea);
  const returned = isReturned(idea);
  const bug = idea.detail.kind === 'bug' ? idea.detail : null;
  const reason = decision?.reason ?? null;
  return (
    <li className="not-first:border-t-hairline border-table-divider">
      <Link
        to="projectsIdeas"
        params={{ slug }}
        search={search}
        data-idea-row={idea.id}
        tabIndex={reachable ? 0 : -1}
        aria-current={open ? 'true' : undefined}
        className={cn(
          'flex min-h-12 items-center gap-3 px-4 py-2 text-row text-ink no-underline transition-colors duration-hover ease-standard focus-visible:-outline-offset-focus max-phone:items-start max-phone:gap-2 max-phone:py-3',
          open
            ? 'bg-table-selected shadow-open-row hover:bg-table-selected-hover'
            : 'hover:bg-table-hover',
        )}
      >
        <span
          className={cn(IDEA_COL.key, 'flex items-center gap-2 max-phone:w-auto max-phone:pt-0-5')}
        >
          <KindGlyph kind={idea.detail.kind} />
          <span className="text-meta text-ink-tertiary tabular-nums max-phone:hidden">{key}</span>
          <VisuallyHidden>{t(`projects.ideas.kind.${idea.detail.kind}`)}</VisuallyHidden>
        </span>
        {/* A decided idea's reason is a line of its own under its title, at a desk too: in Kararlar it is read. */}
        <span
          className={cn(
            'flex min-w-0 flex-1 flex-col gap-1',
            reason === null ? 'phone:flex-row phone:items-center phone:gap-3' : 'phone:gap-0-5',
          )}
        >
          <span className="flex min-w-0 items-center gap-3 max-phone:flex-col max-phone:items-start max-phone:gap-1">
            {/* Cut at a desk, its whole title is its tooltip. */}
            <span title={idea.title} className="min-w-0 font-medium phone:truncate">
              {idea.title}
            </span>
            {bug === null ? null : <SeverityMark severity={bug.severity} />}
            {returned ? (
              <span className={cn(pillLook('amber', 'sm'), 'shrink-0')}>
                <WorkGlyph name="clock" size="xs" />
                {t('projects.ideas.returned')}
              </span>
            ) : null}
            {decision?.value === 'later' ? (
              <span className={cn(pillLook('amber', 'sm'), 'shrink-0')}>
                <WorkGlyph name="clock" size="xs" />
                {t('projects.ideas.decision.returnsOn', {
                  day: shortDay(locale, decision.revisitOn),
                })}
              </span>
            ) : null}
          </span>
          {reason === null ? null : (
            <span
              title={reason}
              className="min-w-0 truncate text-meta text-ink-tertiary max-phone:w-full"
            >
              {firstLine(reason)}
            </span>
          )}
          <TraceBar trace={trace} className="phone:hidden" />
        </span>
        <span className={IDEA_COL.trace}>
          <TraceBar trace={trace} />
        </span>
        <span
          className={cn(
            IDEA_COL.score,
            'tabular-nums',
            score === null ? 'text-ink-tertiary' : 'font-medium text-ink',
          )}
        >
          {score === null ? (
            <>
              <span aria-hidden="true">—</span>
              <VisuallyHidden>{t('projects.ideas.score.none')}</VisuallyHidden>
            </>
          ) : (
            <>
              <VisuallyHidden>{t('projects.ideas.score.label')} </VisuallyHidden>
              {scoreWords(score, locale)}
            </>
          )}
        </span>
        <span
          className={cn(
            IDEA_COL.votes,
            'inline-flex items-center gap-1 tabular-nums max-phone:hidden',
            idea.voted ? 'font-medium text-accent-text' : 'text-ink-secondary',
          )}
        >
          <WorkGlyph name="chevron-up" size="sm" />
          <VisuallyHidden>{t('projects.ideas.votes', { count: idea.voteCount })}</VisuallyHidden>
          <span aria-hidden="true">{format.number(idea.voteCount)}</span>
        </span>
        <span className={IDEA_COL.source}>
          <SourceMark source={idea.origin.source} />
        </span>
        <span
          className={cn(
            IDEA_COL.author,
            'inline-flex items-center justify-end gap-2 text-meta text-ink-tertiary',
          )}
        >
          {author === null ? null : (
            <Face name={author.name} username={author.username} size="sm" />
          )}
          <VisuallyHidden>{author?.name ?? t('user.erased')}, </VisuallyHidden>
          <time dateTime={idea.createdAt} className="truncate tabular-nums">
            {format.time(idea.createdAt, systemClock.now())}
          </time>
        </span>
      </Link>
    </li>
  );
});
