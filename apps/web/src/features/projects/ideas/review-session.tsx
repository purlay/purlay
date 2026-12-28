/**
 * The review session, Gözden geçir (D-450 §5, approved design): over the whole page, one idea at a time, in the queue taken
 * when it opens (critical bugs, high ones, then the oldest; `review-model.ts`). Its head says where the session is (a segment
 * per idea, n / m), the shortcuts and Finish (Esc); its card the idea as the panel tells it, with its evaluation; its foot the
 * panel's own decision bar, where ↵ saves and moves on (⇧↵ a new line), and Skip (J). Keys (D-452, `keys.ts`): 1…9 a score
 * step, Y S H a decision, J or → skip, K or ← the idea before, its decision there to change (written "changed the decision" in
 * its history, as the panel writes it); Esc drops an open decision first, then ends. The summary says what was looked at,
 * decided and skipped, and leads to the Yap decisions or back to Bekleyen.
 *
 * A dialog of its own: Tab goes round it and the toasts (`ui/toast-round`), so a decision's Undo is reached from the keyboard.
 */
import {
  ideaKey,
  type DecideIdeaRequest,
  type Idea,
  type IdeaLevel,
  type WorkspaceMember,
} from '@purlay/types';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useAnnounce } from '../../../ui/announcer';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { barAtFoot } from '../../../ui/window-foot';
import { useShortcutsDoor } from '../../shell/overlay';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { ideaKeyFrom, typingAt } from '../keys';
import { Face } from '../parts/face';
import { TOAST_STACK } from '../../../ui/layers';
import { tabRound } from '../../../ui/toast-round';
import { pillLook } from '../parts/pill';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkError, WorkState } from '../parts/work-states';
import { DecisionBar, DecisionRecord, type DecisionValue } from './idea-decision';
import { KindGlyph, SeverityMark, SourceMark } from './idea-marks';
import { IdeaScore } from './idea-score';
import { useIdeaActions } from './ideas-actions';
import { useDecidesIdeas } from './ideas-api';
import { decisionOf, isReturned, stepOfDigit, type ScoreAxis } from './ideas-model';
import { useIdeaDetail, useIdeaList } from './ideas-queries';
import {
  backOne,
  decidedHere,
  endReview,
  isOver,
  reviewQueue,
  skipOne,
  startReview,
  summaryOf,
  undoneHere,
  type ReviewSession as Session,
} from './review-model';

/** The queue is read whole, in the server's review order, before the session starts (`IdeaQuery` `sort=severity`). */
const QUEUE_ADDRESS = { tab: 'awaiting', sort: 'severity', kind: null, source: null } as const;
/** Up to this many ideas the head draws a segment for each; past it, one bar filled as far as the session has come. */
const SEGMENTS_MAX = 30;

/** Escape on a toast (its Undo reached by Tab) closes that toast alone, never the decision or the session under it. */
const onToast = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(TOAST_STACK) !== null;

interface Person {
  readonly name: string;
  readonly username: string;
}

const personOf = (
  members: readonly WorkspaceMember[] | undefined,
  id: string | null,
): Person | null => {
  if (id === null) return null;
  const member = members?.find((each) => each.user.id === id);
  return member === undefined
    ? null
    : { name: member.user.displayName, username: member.user.username };
};

interface ReviewSessionProps {
  readonly members: readonly WorkspaceMember[] | undefined;
  /** Closed: by Finish on the summary, Esc there, or Back to Bekleyen. */
  readonly onClose: () => void;
  /** "Go to Yap decisions": Kararlar, where the Yap group leads. */
  readonly onToDecided: () => void;
}

/** Its own chunk, loaded when a session opens (`ideas-screen.tsx`). */
const ReviewSession = ({
  members,
  onClose,
  onToDecided,
}: ReviewSessionProps): React.JSX.Element => {
  const { t } = useI18n();
  const titleId = useId();
  const reduced = useReducedMotion();
  const [session, setSession] = useState<Session | null>(null);
  // The ideas as the queue was read, for a card drawn before its own read arrives.
  const [taken, setTaken] = useState<ReadonlyMap<string, Idea>>(new Map());
  const list = useIdeaList(QUEUE_ADDRESS, session === null);
  const describe = useDescribeFailure();

  // Every page of what awaits a decision, then the queue, once: a decision made in the session never reorders it.
  const { hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, fetchNextPage, data } =
    list;
  useEffect(() => {
    // A page that failed stops the reading: its error is shown with a retry, never asked for again on its own.
    if (session !== null || data === undefined || isFetchNextPageError) return;
    if (hasNextPage) {
      if (!isFetchingNextPage) void fetchNextPage();
      return;
    }
    if (isFetching) return;
    const ideas = data.pages.flatMap((page) => page.data);
    setTaken(new Map(ideas.map((idea) => [idea.id, idea])));
    setSession(startReview(reviewQueue(ideas)));
  }, [
    session,
    data,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  ]);

  const over = session !== null && isOver(session);
  const done = useCallback((): void => {
    setSession((was) => (was === null ? was : endReview(was)));
  }, []);

  let body: React.ReactNode;
  if (session === null) {
    body = list.isError ? (
      <WorkError
        className="mt-12"
        title={t('projects.ideas.review.failed')}
        body={describe(list.error)}
        retryLabel={t('common.retry')}
        failure={list.error}
        onRetry={() => void (isFetchNextPageError ? fetchNextPage() : list.refetch())}
      />
    ) : (
      <WorkState
        className="mt-12"
        glyph="waiting"
        title={t('projects.ideas.review.loading')}
        body=""
      />
    );
  } else if (over) {
    body = <ReviewSummary session={session} onClose={onClose} onToDecided={onToDecided} />;
  } else {
    body = (
      <ReviewCard
        // Keyed by the idea: its decision bar, its evaluation and the asked step are its own.
        key={session.queue[session.at]}
        session={session}
        taken={taken}
        members={members}
        onSession={setSession}
        onEnd={done}
      />
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-idea-review=""
      onKeyDown={(event) => {
        tabRound(event, event.currentTarget);
      }}
      className={cn(
        'work-type work-surface fixed inset-0 z-overlay flex flex-col bg-table-surface text-ink',
        !reduced && 'animate-work-panel-in',
      )}
    >
      <ReviewHead titleId={titleId} session={session} over={over} onEnd={over ? onClose : done} />
      {body}
    </div>
  );
};

export default ReviewSession;

const ReviewHead = ({
  titleId,
  session,
  over,
  onEnd,
}: {
  readonly titleId: string;
  readonly session: Session | null;
  readonly over: boolean;
  readonly onEnd: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const openShortcuts = useShortcutsDoor();
  const total = session?.queue.length ?? 0;
  const at = session === null ? 0 : Math.min(session.at + 1, total);
  return (
    <div className="flex h-header shrink-0 items-center gap-4 border-b-hairline border-edge-container px-8 max-phone:gap-3 max-phone:px-4">
      <p id={titleId} className="m-0 shrink-0 text-control font-semibold text-ink">
        {t('projects.ideas.review.title')}
      </p>
      {session === null || over || total === 0 ? null : (
        <>
          <ReviewProgress session={session} />
          <span className="shrink-0 text-meta text-ink-secondary tabular-nums">
            <span aria-hidden="true">
              {format.number(at)} / {format.number(total)}
            </span>
            <VisuallyHidden>
              {t('projects.ideas.review.position', {
                at: format.number(at),
                total: format.number(total),
              })}
            </VisuallyHidden>
          </span>
        </>
      )}
      <span className="flex-1" />
      {openShortcuts === null || over ? null : (
        <WorkButton tier="ghost" className="max-phone:hidden" onClick={openShortcuts}>
          {t('projects.ideas.review.shortcuts')}
          <Kbd>Mod+/</Kbd>
        </WorkButton>
      )}
      <WorkButton tier="ghost" aria-keyshortcuts="Escape" onClick={onEnd}>
        {t(over ? 'projects.ideas.review.close' : 'projects.ideas.review.end')}
        <Kbd>Esc</Kbd>
      </WorkButton>
    </div>
  );
};

/** Where the session is: a segment per idea (the one shown in ink, those passed in grey), or one bar past `SEGMENTS_MAX`. */
const ReviewProgress = ({ session }: { readonly session: Session }): React.JSX.Element => {
  const total = session.queue.length;
  if (total > SEGMENTS_MAX)
    return (
      <span aria-hidden="true" className="flex h-1 w-30 min-w-0 overflow-hidden rounded-pill">
        <span style={{ flexGrow: session.at + 1 }} className="block basis-0 bg-ink" />
        <span
          style={{ flexGrow: Math.max(0, total - session.at - 1) }}
          className="block basis-0 bg-progress-track"
        />
      </span>
    );
  return (
    <span aria-hidden="true" className="flex w-84 min-w-0 shrink gap-1 max-phone:hidden">
      {session.queue.map((id, index) => (
        <i
          key={id}
          className={cn(
            'block h-1 min-w-0 flex-1 rounded-pill trace-step-forced',
            index === session.at
              ? 'bg-ink'
              : session.marks[id] === undefined
                ? 'bg-progress-track'
                : 'bg-ink-faint',
          )}
        />
      ))}
    </span>
  );
};

const ReviewCard = ({
  session,
  taken,
  members,
  onSession,
  onEnd,
}: {
  readonly session: Session;
  readonly taken: ReadonlyMap<string, Idea>;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly onSession: React.Dispatch<React.SetStateAction<Session | null>>;
  readonly onEnd: () => void;
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const announce = useAnnounce();
  const ideaId = session.queue[session.at] ?? '';
  const detail = useIdeaDetail(ideaId);
  // The idea as it is now (a decision made here a moment ago, another person's score), else as the queue read it.
  const idea = detail.data?.idea ?? taken.get(ideaId);
  const decides = useDecidesIdeas();
  const actions = useIdeaActions();
  const singleKeys = useSingleKeys();
  const [choosing, setChoosing] = useState<DecisionValue | null>(null);
  const [asked, setAsked] = useState<{
    readonly axis: ScoreAxis;
    readonly level: IdeaLevel;
  } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Shown: seen (it leaves the rail's count, as the panel's opening does), its title takes the focus, and where the session is
  // is said with it. Once per idea shown, whatever else draws the card again.
  const markSeen = useRef(actions.seen);
  markSeen.current = actions.seen;
  const shown = idea !== undefined;
  const said = useRef('');
  said.current =
    idea === undefined
      ? ''
      : t('projects.ideas.review.announce', {
          key: ideaKey(idea.number),
          at: format.number(session.at + 1),
          // Not its title: the focus on the title says that already.
          total: format.number(session.queue.length),
        });
  useEffect(() => {
    if (!shown) return;
    markSeen.current(ideaId);
    focusOnArrival(heading.current, { preventScroll: true });
    announce('polite', said.current);
  }, [ideaId, shown, announce]);

  const skip = useCallback((): void => {
    onSession((was) => (was === null ? was : skipOne(was)));
  }, [onSession]);
  const back = useCallback((): void => {
    onSession((was) => (was === null ? was : backOne(was)));
  }, [onSession]);

  // The card's single keys (D-452): never while typing, in a menu or another dialog over it, never with a modifier.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (typingAt(event.target)) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented || event.isComposing || onToast(event.target)) return;
        event.preventDefault();
        // An open decision is dropped first, wherever the focus is; the next Escape ends the session.
        if (choosing !== null) setChoosing(null);
        else onEnd();
        return;
      }
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
      if (
        plain &&
        !event.defaultPrevented &&
        (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      ) {
        event.preventDefault();
        if (event.key === 'ArrowRight') skip();
        else back();
        return;
      }
      const press = ideaKeyFrom(event, 'review', singleKeys.allowed);
      if (press === null) return;
      if (press.kind === 'step') {
        event.preventDefault();
        if (press.by === 1) skip();
        else back();
        return;
      }
      if (idea === undefined || idea.state.status === 'merged') return;
      if (press.kind === 'score') {
        const step = stepOfDigit(press.digit);
        if (step === null) return;
        event.preventDefault();
        setAsked(step);
        return;
      }
      if (press.kind !== 'decide' || !decides) return;
      event.preventDefault();
      setChoosing(press.value);
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [idea, decides, choosing, skip, back, onEnd, singleKeys.allowed]);

  const save = async (request: DecideIdeaRequest, onTaken: () => void): Promise<boolean> => {
    if (idea === undefined) return false;
    const saved = await actions.decide(idea, request, (undone) => {
      onSession((was) => (was === null ? was : undoneHere(was, undone.id)));
    });
    if (saved) {
      onTaken();
      setChoosing(null);
      onSession((was) => (was === null ? was : decidedHere(was, idea.id, request.value)));
    }
    return saved;
  };

  // Never so: the queue is made of the ideas it read, each kept in `taken`, so a card always has one to draw while its own
  // read is on the way or has failed.
  if (idea === undefined) return null;

  const decision = decisionOf(idea);
  const merged = idea.state.status === 'merged';
  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto px-8 pt-8 pb-12 max-phone:px-4 max-phone:pt-5">
        <article aria-labelledby={`review-title-${idea.id}`} className="mx-auto max-w-dialog-wide">
          <IdeaFacts idea={idea} members={members} />
          <h2
            ref={heading}
            id={`review-title-${idea.id}`}
            tabIndex={-1}
            className="m-0 mt-3 text-page-title text-balance text-ink outline-none wrap-anywhere max-phone:text-page-title-narrow"
          >
            {idea.title}
          </h2>
          <IdeaText idea={idea} />
          {merged ? null : (
            <IdeaScore
              idea={idea}
              scoredBy={
                idea.score === null ? null : (personOf(members, idea.score.scoredBy)?.name ?? null)
              }
              asked={asked}
              onAskedDone={() => {
                setAsked(null);
              }}
              onScore={(score) => actions.score(idea, score)}
            />
          )}
          {decision === null ? null : (
            <section className="mt-7">
              <h3 className="m-0 text-control font-semibold text-ink">
                {t('projects.ideas.decision.title')}
              </h3>
              <DecisionRecord decision={decision} decider={personOf(members, decision.decidedBy)} />
            </section>
          )}
        </article>
      </div>
      <div
        // It grows with an open decision's reason: the toasts stand above it, never over its controls.
        ref={barAtFoot}
        className="shrink-0 border-t-hairline border-table-divider bg-table-surface px-8 py-3 max-phone:px-4"
      >
        <div className="mx-auto flex max-w-dialog-wide items-start gap-4 max-phone:flex-col max-phone:items-stretch max-phone:gap-2">
          <div className="min-w-0 flex-1">
            {merged ? null : decides ? (
              <DecisionBar
                key={`${idea.id}-${decision?.eventId ?? 'awaiting'}`}
                idea={idea}
                choosing={choosing}
                onChoose={setChoosing}
                onSave={save}
                onReconsider={() => {
                  void actions.reconsider(idea);
                }}
                submit="enter"
              />
            ) : (
              <p className="m-0 flex min-h-control items-center gap-2 text-meta text-ink-tertiary">
                <WorkGlyph name="lock" size="sm" />
                {t('projects.ideas.review.membersNote')}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1 max-phone:justify-between">
            <WorkButton
              tier="ghost"
              glyph="arrow-left"
              // With single keys off (D-453) the arrow is the one key left.
              aria-keyshortcuts={singleKeys.on ? 'K ArrowLeft' : 'ArrowLeft'}
              // Nothing before the first idea: its room kept, so Skip never moves under the pointer.
              className={session.at === 0 ? 'invisible' : undefined}
              onClick={back}
            >
              {t('projects.ideas.review.back')}
              {singleKeys.on ? <Kbd>K</Kbd> : null}
            </WorkButton>
            <WorkButton
              tier="ghost"
              aria-keyshortcuts={singleKeys.on ? 'J ArrowRight' : 'ArrowRight'}
              onClick={skip}
            >
              {t('projects.ideas.review.skip')}
              {singleKeys.on ? <Kbd>J</Kbd> : null}
            </WorkButton>
          </div>
        </div>
      </div>
    </>
  );
};

/** The line over the title: the key and the kind, a bug's severity, back from Sonra, who wrote it when, and from where. */
const IdeaFacts = ({
  idea,
  members,
}: {
  readonly idea: Idea;
  readonly members: readonly WorkspaceMember[] | undefined;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const author = personOf(members, idea.authorId);
  const bug = idea.detail.kind === 'bug' ? idea.detail : null;
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-secondary">
      <span className="text-ink-tertiary tabular-nums">{ideaKey(idea.number)}</span>
      <span className={pillLook(bug === null ? 'neutral' : 'red', 'sm')}>
        <KindGlyph kind={idea.detail.kind} size="sm" />
        {t(`projects.ideas.kind.${idea.detail.kind}`)}
      </span>
      {bug === null ? null : <SeverityMark severity={bug.severity} />}
      {isReturned(idea) ? (
        <span className={pillLook('amber', 'sm')}>
          <WorkGlyph name="clock" size="xs" />
          {t('projects.ideas.returned')}
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1-5">
        {author === null ? null : <Face name={author.name} username={author.username} size="sm" />}
        {t('projects.ideas.panel.by', {
          name: author?.name ?? t('user.erased'),
          when: format.time(idea.createdAt, systemClock.now()),
        })}
      </span>
      <SourceMark source={idea.origin.source} />
    </p>
  );
};

/** The note, and a bug's steps and environment, as the panel shows them. */
const IdeaText = ({ idea }: { readonly idea: Idea }): React.JSX.Element | null => {
  const { t } = useI18n();
  const bug = idea.detail.kind === 'bug' ? idea.detail : null;
  const environment = bug?.environment ?? null;
  if (idea.note === null && bug?.steps == null && environment === null) return null;
  return (
    <div className="mt-4 flex flex-col gap-3 text-row text-ink">
      {idea.note === null ? null : (
        <p className="m-0 whitespace-pre-line text-ink-secondary wrap-anywhere">{idea.note}</p>
      )}
      {bug?.steps == null ? null : (
        <ol className="m-0 list-decimal pl-5">
          {bug.steps.map((each, index) => (
            <li key={index} className="wrap-anywhere">
              {each}
            </li>
          ))}
        </ol>
      )}
      {environment === null ? null : (
        <dl className="m-0 flex items-start gap-4">
          <dt className="w-24 shrink-0 text-ink-secondary">
            {t('projects.ideas.capture.field.environment')}
          </dt>
          <dd className="m-0 min-w-0 wrap-anywhere">{environment}</dd>
        </dl>
      )}
    </div>
  );
};

const SUMMARY_COUNTS = ['do', 'later', 'no', 'skipped'] as const;
/** A member decides nothing, so their summary counts only what they left. */
const MEMBER_COUNTS = ['skipped'] as const;

const ReviewSummary = ({
  session,
  onClose,
  onToDecided,
}: {
  readonly session: Session;
  readonly onClose: () => void;
  readonly onToDecided: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const summary = summaryOf(session);
  const decides = useDecidesIdeas();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    focusOnArrival(heading.current, { preventScroll: true });
  }, []);
  // Esc on the summary closes the session, as its Close says.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        typingAt(event.target) ||
        onToast(event.target)
      )
        return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);
  const decided = summary.do + summary.later + summary.no;
  const sentence = [
    t('projects.ideas.review.looked', { count: summary.looked }),
    summary.skipped > 0 ? t('projects.ideas.review.skippedNote', { count: summary.skipped }) : '',
    decided > 0 ? t('projects.ideas.review.recorded') : '',
  ]
    .filter((each) => each !== '')
    .join(' ');
  const words = useMemo(
    () => ({
      do: t('projects.ideas.decision.do'),
      later: t('projects.ideas.decision.later'),
      no: t('projects.ideas.decision.no'),
      skipped: t('projects.ideas.review.skipped'),
    }),
    [t],
  );
  return (
    <div className="min-h-0 flex-1 overflow-auto px-8 pt-12 pb-12 max-phone:px-4 max-phone:pt-8">
      <section aria-labelledby="review-summary" className="mx-auto max-w-dialog-wide">
        <h2
          id="review-summary"
          ref={heading}
          tabIndex={-1}
          className="m-0 text-page-title text-balance text-ink outline-none max-phone:text-page-title-narrow"
        >
          {summary.left > 0
            ? t('projects.ideas.review.left', { count: summary.left })
            : t('projects.ideas.review.noneLeft')}
        </h2>
        <p className="m-0 mt-3 text-row text-ink-secondary">{sentence}</p>
        <dl
          aria-label={t('projects.ideas.review.counts')}
          className="m-0 mt-6 flex flex-wrap gap-x-8 gap-y-3"
        >
          {(decides ? SUMMARY_COUNTS : MEMBER_COUNTS).map((count) => (
            <div key={count} className="flex flex-col-reverse gap-1">
              <dd className="m-0 text-page-title text-ink tabular-nums">
                {format.number(summary[count])}
              </dd>
              <dt className="text-meta text-ink-secondary">{words[count]}</dt>
            </div>
          ))}
        </dl>
        <div className="mt-8 flex flex-wrap gap-2">
          {summary.do > 0 ? (
            <WorkButton tier="primary" onClick={onToDecided}>
              {t('projects.ideas.review.toDecided', { count: summary.do })}
            </WorkButton>
          ) : null}
          <WorkButton height="primary" onClick={onClose}>
            {t('projects.ideas.review.toAwaiting')}
          </WorkButton>
        </div>
      </section>
    </div>
  );
};
