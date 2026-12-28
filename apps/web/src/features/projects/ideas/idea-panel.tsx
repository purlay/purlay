/**
 * An idea's panel in Fikirler (D-451, approved design): beside the list at a desk, covering the page on a phone (a dialog of its
 * own there). Its head says the key and the kind, with the previous and next idea (K, J) and Close (Esc); its body the title,
 * who wrote it from where and when, the trace, Vote and Follow, the note and a bug's details, the evaluation, the decision
 * made, the work it became, and the notes and the history. Its foot is the decision bar for an owner or an admin, a sentence saying who decides
 * for anyone else. Opening it marks the idea seen, so it leaves the rail's count.
 */
import {
  IDEA_NOTE_MAX,
  ideaKey,
  type DecideIdeaRequest,
  type Idea,
  type IdeaEvent,
  type IdeaLevel,
  type IdeaNote,
  type WorkspaceMember,
} from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { KEEPS_FOCUS } from '../../../ui/main';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { barAtFoot } from '../../../ui/window-foot';
import { ItemReference } from '../../content/references/item-reference';
import { useSession } from '../../session/session';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { Face } from '../parts/face';
import { PANEL_BODY, PANEL_FRAME, PANEL_HEAD } from '../parts/panel-waiting';
import { tabRound } from '../../../ui/toast-round';
import { pillLook } from '../parts/pill';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { fieldClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkError, WorkState } from '../parts/work-states';
import { convertRefusal } from './convert-model';
import { DecisionBar, DecisionRecord, type DecisionValue } from './idea-decision';
import { KindGlyph, SeverityMark, SourceMark, TraceBar } from './idea-marks';
import { IdeaScore } from './idea-score';
import { newIdeaId } from './idea-id';
import { useIdeaActions } from './ideas-actions';
import { useDecidesIdeas } from './ideas-api';
import { decisionOf, traceOf, type ScoreAxis } from './ideas-model';
import { listedIdea, useIdeaDetail } from './ideas-queries';
import { useDescribeFailure } from '../../../data/failure';
import { ofThePerson } from '../../../lib/page-person';

interface Person {
  readonly name: string;
  readonly username: string;
}

export interface IdeaPanelProps {
  readonly ideaId: string;
  readonly members: readonly WorkspaceMember[] | undefined;
  /** The idea a step lands on (J, K and the head's arrows), or none past either end. */
  readonly stepFrom: (by: 1 | -1) => string | null;
  readonly onOpen: (ideaId: string) => void;
  readonly onClose: () => void;
  /** A decision saved: the screen moves on from an idea that left the tab. */
  readonly onDecided: (idea: Idea) => void;
  /** Its Undo put it back: the screen shows it again. */
  readonly onUndone: (idea: Idea) => void;
  /** A score step asked for by a digit, on the idea's row before the panel opened or in the panel. */
  readonly askedStep: { readonly axis: ScoreAxis; readonly level: IdeaLevel } | null;
  /** The evaluation took the step. */
  readonly onAskedStepDone: () => void;
  /** A decision asked for from the keyboard (Y, S, H) on the screen. */
  readonly askedDecision: DecisionValue | null;
  readonly onAskedDone: () => void;
  /** Its decision bar's Turn into work, on a Yap with no work yet. */
  readonly onConvert: () => void;
}

/** The panel's foot, its decision bar or a member's note: the toasts stand above it while it is shown, so none covers it. */
const PanelFoot = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => {
  return (
    <div
      ref={barAtFoot}
      className="shrink-0 border-t-hairline border-table-divider bg-table-surface px-6 py-3 max-phone:px-4"
    >
      {children}
    </div>
  );
};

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

export const IdeaPanel = ({
  ideaId,
  members,
  stepFrom,
  onOpen,
  onClose,
  onDecided,
  onUndone,
  askedStep,
  onAskedStepDone,
  askedDecision,
  onAskedDone,
  onConvert,
}: IdeaPanelProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const phone = usePhone(useContext(NarrowPortContext));
  const reduced = useReducedMotion();
  const singleKeys = useSingleKeys();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const decides = useDecidesIdeas();
  const actions = useIdeaActions();
  const describe = useDescribeFailure();
  const detail = useIdeaDetail(ideaId);
  const idea = detail.data?.idea ?? listedIdea(client, workspace.id, ideaId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [choosing, setChoosing] = useState<DecisionValue | null>(null);
  const headingId = useId();

  // Opened: seen, and the focus on its title, so a screen reader says which idea; another idea starts its bar afresh. Once
  // per idea opened, whatever else draws the panel again.
  const markSeen = useRef(actions.seen);
  markSeen.current = actions.seen;
  useEffect(() => {
    markSeen.current(ideaId);
    setChoosing(null);
  }, [ideaId]);
  // The title takes the focus once it is drawn: at once from the list, after its read when the address opened it.
  const shown = idea !== undefined;
  useEffect(() => {
    if (shown) focusOnArrival(heading.current, { preventScroll: true });
  }, [ideaId, shown]);

  // Y, S or H pressed on the screen: the bar opens on that choice (and puts the focus in its reason).
  useEffect(() => {
    if (askedDecision === null || !decides || idea === undefined) return;
    setChoosing(askedDecision);
    onAskedDone();
  }, [askedDecision, decides, idea, onAskedDone]);

  const step = (by: 1 | -1): void => {
    const next = stepFrom(by);
    if (next !== null) onOpen(next);
  };

  const save = async (request: DecideIdeaRequest, onTaken: () => void): Promise<boolean> => {
    if (idea === undefined) return false;
    const saved = await actions.decide(idea, request, onUndone);
    if (saved) {
      onTaken();
      setChoosing(null);
      onDecided(idea);
    }
    return saved;
  };

  let body: React.ReactNode;
  if (idea === undefined) {
    body = detail.isError ? (
      <WorkError
        as="h3"
        title={t('projects.ideas.panel.loadFailed')}
        body={describe(detail.error)}
        retryLabel={t('common.retry')}
        failure={detail.error}
        onRetry={() => void detail.refetch()}
      />
    ) : (
      <WorkState as="h3" glyph="waiting" title={t('projects.ideas.panel.loading')} body="" />
    );
  } else {
    body = (
      <IdeaBody
        idea={idea}
        headingId={headingId}
        heading={heading}
        members={members}
        notes={detail.data?.notes}
        events={detail.data?.events}
        askedStep={askedStep}
        onAskedStepDone={onAskedStepDone}
      />
    );
  }

  const decision = idea === undefined ? null : decisionOf(idea);
  const merged = idea?.state.status === 'merged';
  // Whether it is a Yap with no work yet, which an owner or an admin turns into work.
  const convertible = idea !== undefined && convertRefusal(idea, true) === null;

  return (
    <aside
      aria-labelledby={headingId}
      data-idea-panel=""
      {...(phone ? { role: 'dialog', 'aria-modal': true } : {})}
      onKeyDown={(event) => {
        if (phone) tabRound(event, event.currentTarget);
        // An open decision form takes the first Escape itself (`DecisionBar`); the next closes the panel.
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        event.preventDefault();
        onClose();
      }}
      className={cn(PANEL_FRAME, !reduced && 'animate-work-panel-in')}
    >
      <div className={PANEL_HEAD}>
        <div className="flex min-w-0 items-center gap-2 text-control text-ink-tertiary">
          {idea === undefined ? null : (
            <>
              <span className="tabular-nums text-ink-secondary">{ideaKey(idea.number)}</span>
              <span className={pillLook('neutral', 'sm')}>
                <KindGlyph kind={idea.detail.kind} size="sm" />
                {t(`projects.ideas.kind.${idea.detail.kind}`)}
              </span>
            </>
          )}
        </div>
        <span className="flex-1" />
        <WorkIconButton
          glyph="chevron-up"
          label={t('projects.ideas.panel.previous')}
          shortcut={singleKeys.shown('K')}
          disabled={stepFrom(-1) === null}
          onClick={() => {
            step(-1);
          }}
        />
        <WorkIconButton
          glyph="chevron"
          label={t('projects.ideas.panel.next')}
          shortcut={singleKeys.shown('J')}
          disabled={stepFrom(1) === null}
          onClick={() => {
            step(1);
          }}
        />
        <WorkIconButton
          glyph="close"
          label={t('projects.ideas.close')}
          shortcut="Esc"
          onClick={onClose}
        />
      </div>
      <div className={PANEL_BODY}>{body}</div>
      {idea === undefined || merged ? null : (
        <PanelFoot>
          {decides ? (
            <DecisionBar
              key={`${idea.id}-${decision?.eventId ?? 'awaiting'}`}
              idea={idea}
              choosing={choosing}
              onChoose={setChoosing}
              onSave={save}
              onReconsider={() => {
                void actions.reconsider(idea);
              }}
              {...(convertible ? { onConvert } : {})}
            />
          ) : (
            <p className="m-0 flex items-center gap-2 text-meta text-ink-tertiary">
              <WorkGlyph name="lock" size="sm" />
              {t(
                convertible
                  ? 'projects.ideas.convert.membersNote'
                  : 'projects.ideas.decision.membersNote',
              )}
              {decision === null ? null : (
                <span className="ml-auto text-ink-secondary">
                  {t(`projects.ideas.decision.${decision.value}`)} ·{' '}
                  {format.time(decision.decidedAt, systemClock.now())}
                </span>
              )}
            </p>
          )}
        </PanelFoot>
      )}
    </aside>
  );
};

/** A line of a bug's details: its name in a column of its own, what was written beside it. */
const BUG_LINE = 'flex items-start gap-4';
const BUG_TERM = 'w-24 shrink-0 text-ink-secondary';

const IdeaBody = ({
  idea,
  headingId,
  heading,
  members,
  notes,
  events,
  askedStep,
  onAskedStepDone,
}: {
  readonly idea: Idea;
  readonly headingId: string;
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly notes: readonly IdeaNote[] | undefined;
  readonly events: readonly IdeaEvent[] | undefined;
  readonly askedStep: { readonly axis: ScoreAxis; readonly level: IdeaLevel } | null;
  readonly onAskedStepDone: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const actions = useIdeaActions();
  const author = personOf(members, idea.authorId);
  const decision = decisionOf(idea);
  const bug = idea.detail.kind === 'bug' ? idea.detail : null;
  return (
    <>
      <h2
        ref={heading}
        id={headingId}
        tabIndex={-1}
        {...{ [KEEPS_FOCUS]: true }}
        className="m-0 text-panel-title text-ink outline-none wrap-anywhere"
      >
        {idea.title}
      </h2>
      <p className="m-0 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-secondary">
        <span className="inline-flex items-center gap-1-5">
          {author === null ? null : (
            <Face name={author.name} username={author.username} size="sm" />
          )}
          {t('projects.ideas.panel.by', {
            name: author?.name ?? t('user.erased'),
            when: format.time(idea.createdAt, systemClock.now()),
          })}
        </span>
        <SourceMark source={idea.origin.source} />
      </p>
      <TraceBar trace={traceOf(idea)} labelled className="mt-5" />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={idea.voted}
          onClick={() => {
            void actions.vote(idea);
          }}
          className={cn(
            pillLook(idea.voted ? 'blue' : 'neutral', 'md'),
            'press h-control px-3 font-medium hover:shadow-pill-hover max-phone:h-10',
          )}
        >
          <WorkGlyph name="chevron-up" size="sm" />
          {t('projects.ideas.votes', { count: idea.voteCount })}
          <VisuallyHidden>{t('projects.ideas.panel.voteHint')}</VisuallyHidden>
        </button>
        <button
          type="button"
          aria-pressed={idea.following}
          onClick={() => {
            void actions.follow(idea);
          }}
          className={cn(
            pillLook(idea.following ? 'blue' : 'neutral', 'md'),
            'press h-control px-3 font-medium hover:shadow-pill-hover max-phone:h-10',
          )}
        >
          <WorkGlyph name="eye" size="sm" />
          {t(idea.following ? 'projects.ideas.panel.following' : 'projects.ideas.panel.follow')}
        </button>
      </div>
      {idea.note === null ? null : (
        <section className="mt-7">
          <h3 className="m-0 text-control font-semibold text-ink">
            {t('projects.ideas.panel.note')}
          </h3>
          <p className="m-0 mt-2 text-row whitespace-pre-line text-ink wrap-anywhere">
            {idea.note}
          </p>
        </section>
      )}
      {bug === null ? null : (
        <section className="mt-7">
          <h3 className="m-0 text-control font-semibold text-ink">
            {t('projects.ideas.panel.bug')}
          </h3>
          <dl className="m-0 mt-2 flex flex-col gap-2 text-row">
            <div className={BUG_LINE}>
              <dt className={BUG_TERM}>{t('projects.ideas.capture.field.severity')}</dt>
              <dd className="m-0">
                <SeverityMark severity={bug.severity} />
              </dd>
            </div>
            {bug.environment === null ? null : (
              <div className={BUG_LINE}>
                <dt className={BUG_TERM}>{t('projects.ideas.capture.field.environment')}</dt>
                <dd className="m-0 min-w-0 text-ink wrap-anywhere">{bug.environment}</dd>
              </div>
            )}
            {bug.steps === null ? null : (
              <div className={BUG_LINE}>
                <dt className={BUG_TERM}>{t('projects.ideas.capture.field.steps')}</dt>
                <dd className="m-0 min-w-0">
                  <ol className="m-0 list-decimal pl-5 text-ink">
                    {bug.steps.map((each, index) => (
                      <li key={index} className="wrap-anywhere">
                        {each}
                      </li>
                    ))}
                  </ol>
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}
      {idea.state.status === 'merged' ? null : (
        <IdeaScore
          key={`score-${idea.id}`}
          idea={idea}
          scoredBy={
            idea.score === null ? null : (personOf(members, idea.score.scoredBy)?.name ?? null)
          }
          asked={askedStep}
          onAskedDone={onAskedStepDone}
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
      <IdeaWorkSection works={idea.works} />
      {/* Keyed by the idea: a note being written stays with its idea, never carried by J or K to the next one. */}
      <IdeaNotesAndHistory
        key={`notes-${idea.id}`}
        idea={idea}
        members={members}
        notes={notes}
        events={events}
      />
    </>
  );
};

/**
 * The work the idea became, as a link that stays: its own item (the single item, or the epic, first in `works`) drawn as an
 * item's chip, with its key, title and status for this reader; an epic's sub-items are counted, not linked, as they are the
 * epic's. Nothing for an idea with no work.
 */
const IdeaWorkSection = ({ works }: { readonly works: Idea['works'] }): React.ReactNode => {
  const { t } = useI18n();
  const headingId = useId();
  const [own, ...under] = works;
  if (own === undefined) return null;
  return (
    <section aria-labelledby={headingId} className="mt-7">
      <h3 id={headingId} className="m-0 text-control font-semibold text-ink">
        {t('projects.ideas.panel.work')}
      </h3>
      <p className="m-0 mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-meta text-ink-secondary">
        <ItemReference id={own.itemId} label={t('projects.ideas.panel.work')} />
        {under.length === 0 ? null : (
          <span>{t('projects.ideas.panel.workSubItems', { count: under.length })}</span>
        )}
      </p>
    </section>
  );
};

const TABS = ['notes', 'history'] as const;
type Tab = (typeof TABS)[number];

const IdeaNotesAndHistory = ({
  idea,
  members,
  notes,
  events,
}: {
  readonly idea: Idea;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly notes: readonly IdeaNote[] | undefined;
  readonly events: readonly IdeaEvent[] | undefined;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const [tab, setTab] = useState<Tab>('notes');
  const id = useId();
  return (
    <section className="mt-8">
      <div
        role="tablist"
        aria-label={t('projects.ideas.panel.more')}
        className="flex gap-4 border-b-hairline border-table-divider"
      >
        {TABS.map((each) => (
          <button
            key={each}
            id={`${id}-${each}`}
            type="button"
            role="tab"
            aria-selected={tab === each}
            aria-controls={`${id}-${each}-panel`}
            tabIndex={tab === each ? 0 : -1}
            onClick={() => {
              setTab(each);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const next = each === 'notes' ? 'history' : 'notes';
              setTab(next);
              document.getElementById(`${id}-${next}`)?.focus();
            }}
            className={cn(
              'relative -mb-hair inline-flex h-control items-center gap-1 text-control transition-colors duration-hover ease-standard max-phone:h-touch',
              tab === each
                ? 'font-medium text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0-5 after:rounded-pill after:bg-accent'
                : 'text-ink-secondary hover:text-ink',
            )}
          >
            {t(each === 'notes' ? 'projects.ideas.panel.notes' : 'projects.ideas.panel.history')}
            {each === 'notes' ? (
              <span className="text-ink-tertiary tabular-nums">
                {format.number(idea.noteCount)}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div
        id={`${id}-${tab}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${tab}`}
        className="pt-4"
      >
        {tab === 'notes' ? (
          <IdeaNotes idea={idea} members={members} notes={notes} />
        ) : (
          <IdeaHistory members={members} events={events} />
        )}
      </div>
    </section>
  );
};

/**
 * Notes written and not yet added, by person and idea, for the page's life; never stored. Each keeps the id it was given, so
 * a try again after a lost answer is the same note, however often the notes are drawn again in between.
 */
const noteDrafts = ofThePerson(new Map<string, { readonly text: string; readonly id: string }>());

const IdeaNotes = ({
  idea,
  members,
  notes,
}: {
  readonly idea: Idea;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly notes: readonly IdeaNote[] | undefined;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const actions = useIdeaActions();
  const draftKey = `${useSession().user.id}/${idea.id}`;
  const [draft, setDraft] = useState(
    () => noteDrafts.get(draftKey) ?? { text: '', id: newIdeaId() },
  );
  const text = draft.text;
  // A note being written outlives the panel (Escape, J, K, History): it is there again, with its id, when the idea is opened.
  const setText = (next: string): void => {
    const kept = { text: next, id: draft.id };
    setDraft(kept);
    if (next === '') noteDrafts.delete(draftKey);
    else noteDrafts.set(draftKey, kept);
  };
  const [busy, setBusy] = useState(false);
  const id = useId();
  const add = async (): Promise<void> => {
    const body = text.trim();
    if (body === '' || busy) return;
    setBusy(true);
    const note = await actions.addNote(idea, { id: draft.id, body });
    setBusy(false);
    if (note === null) return;
    noteDrafts.delete(draftKey);
    setDraft({ text: '', id: newIdeaId() });
  };
  return (
    <>
      {notes === undefined ? null : notes.length === 0 ? (
        <p className="m-0 text-meta text-ink-tertiary">{t('projects.ideas.panel.noNotes')}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-4 p-0">
          {notes.map((note) => {
            const writer = personOf(members, note.authorId);
            return (
              <li key={note.id} className="flex gap-3">
                {writer === null ? null : (
                  <Face name={writer.name} username={writer.username} size="sm" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="m-0 flex items-baseline gap-2 text-meta">
                    <span className="font-medium text-ink">{writer?.name ?? t('user.erased')}</span>
                    <time dateTime={note.createdAt} className="text-ink-tertiary">
                      {format.time(note.createdAt, systemClock.now())}
                    </time>
                  </p>
                  <p className="m-0 mt-1 text-row whitespace-pre-line text-ink wrap-anywhere">
                    {note.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <textarea
          id={`${id}-note`}
          aria-label={t('projects.ideas.panel.addNote')}
          rows={2}
          value={text}
          maxLength={IDEA_NOTE_MAX}
          placeholder={t('projects.ideas.panel.addNote')}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            if (!(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            void add();
          }}
          className={cn(fieldClasses, 'field-sizing-content h-auto min-h-20 resize-none py-2')}
        />
        <div className="mt-2 flex justify-end">
          <WorkButton type="submit" aria-disabled={busy || text.trim() === '' || undefined}>
            {t('projects.ideas.panel.saveNote')}
          </WorkButton>
        </div>
      </form>
    </>
  );
};

const IdeaHistory = ({
  members,
  events,
}: {
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly events: readonly IdeaEvent[] | undefined;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  if (events === undefined)
    return <p className="m-0 text-meta text-ink-tertiary">{t('projects.ideas.panel.loading')}</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {events.toReversed().map((event) => {
        const actor = personOf(members, event.actorId);
        return (
          <li key={event.id} className="flex items-baseline gap-3 text-meta">
            <time
              dateTime={event.occurredAt}
              className="w-20 shrink-0 text-ink-tertiary tabular-nums"
            >
              {format.time(event.occurredAt, systemClock.now())}
            </time>
            <span className="min-w-0 text-ink-secondary">
              {t(`projects.ideas.event.${event.kind}`, {
                // Purlay only for what nobody did (its day came, its work was done); a person who left is a deleted user.
                name:
                  actor?.name ??
                  t(event.actorId === null ? 'projects.ideas.event.system' : 'user.erased'),
              })}
              {event.reason === null ? null : (
                <span className="mt-0-5 block text-ink-tertiary wrap-anywhere">{event.reason}</span>
              )}
              {event.kind !== 'converted' || event.workItemId === null ? null : (
                <span className="mt-1 block">
                  <ItemReference id={event.workItemId} label={t('projects.ideas.panel.work')} />
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
};
