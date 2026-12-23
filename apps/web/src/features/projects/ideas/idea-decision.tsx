/**
 * An idea's decision in its panel (D-450 §5, §6, D-451, approved design). The record of one made: its pill (Yap green, Sonra
 * amber, Hayır red, each with its glyph), who decided when, the day a Sonra comes back, and the reason under a coloured edge.
 * The bar at the panel's foot, for an owner or an admin alone: Yap (Y), Sonra (S), Hayır (H); a choice opens the reason, needed
 * for Sonra and Hayır and for any change of a decision, and for Sonra the return in two weeks, a month or three months with the
 * day each falls on in the workspace's zone; ⌘↵ saves. A decided idea's bar offers its change, and a Sonra's "reconsider now".
 */
import {
  IDEA_REASON_MAX,
  REVISIT_IN_DEFAULT,
  REVISIT_INS,
  revisitDay,
  type DecideIdeaRequest,
  type Idea,
  type IdeaDecision,
  type RevisitIn,
} from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { useSession } from '../../session/session';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { shortDay } from '../health-words';
import { segmentLook } from '../parts/density-switch';
import { Face } from '../parts/face';
import { PILL_HUE, pillLook, type Hue } from '../parts/pill';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton } from '../parts/work-button';
import { FieldError, fieldClasses } from '../parts/work-field';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { characters } from '../work-item-text';
import { useWorkspaceDays } from '../workspace-days';
import { decisionDraftsOf } from './decision-drafts';
import { witnessDecision } from './decision-moment';
import { basedOnOf, decisionOf } from './ideas-model';

export type DecisionValue = IdeaDecision['value'];
const DECISION_VALUES: readonly DecisionValue[] = ['do', 'later', 'no'];

const DECISION_HUE: Readonly<Record<DecisionValue, Hue>> = {
  do: 'green',
  later: 'amber',
  no: 'red',
};
const DECISION_GLYPH: Readonly<Record<DecisionValue, WorkGlyphName>> = {
  do: 'check',
  later: 'clock',
  no: 'ban',
};
const DECISION_KEY: Readonly<Record<DecisionValue, string>> = { do: 'Y', later: 'S', no: 'H' };
const DECISION_EDGE: Readonly<Record<DecisionValue, string>> = {
  do: 'border-pill-green-dot',
  later: 'border-pill-amber-dot',
  no: 'border-pill-red-dot',
};

const DecisionPill = ({ value }: { readonly value: DecisionValue }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className={pillLook(DECISION_HUE[value], 'sm')}>
      <WorkGlyph name={DECISION_GLYPH[value]} size="xs" />
      {t(`projects.ideas.decision.${value}`)}
    </span>
  );
};

/** A decision as it was made: its pill, who and when, a Sonra's day, and its reason. */
export const DecisionRecord = ({
  decision,
  decider,
}: {
  readonly decision: IdeaDecision;
  readonly decider: { readonly name: string; readonly username: string } | null;
}): React.JSX.Element => {
  const { t, format, locale } = useI18n();
  return (
    <div className="mt-3 rounded-xl border-hairline border-edge-container bg-table-surface px-4 py-3">
      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-ink-secondary">
        <DecisionPill value={decision.value} />
        {decider === null ? null : (
          <Face name={decider.name} username={decider.username} size="sm" />
        )}
        <span>
          {t('projects.ideas.decision.by', {
            name: decider?.name ?? t('user.erased'),
            when: format.time(decision.decidedAt, systemClock.now()),
          })}
        </span>
        {decision.value === 'later' ? (
          <span>
            {t('projects.ideas.decision.returnsOn', { day: shortDay(locale, decision.revisitOn) })}
          </span>
        ) : null}
      </p>
      {decision.reason === null ? null : (
        <p
          className={cn(
            'm-0 mt-3 border-l-marker pl-3 text-row whitespace-pre-line text-ink wrap-anywhere',
            DECISION_EDGE[decision.value],
          )}
        >
          {decision.reason}
        </p>
      )}
    </div>
  );
};

interface DecisionBarProps {
  readonly idea: Idea;
  /** The choice open in the bar, or none. */
  readonly choosing: DecisionValue | null;
  readonly onChoose: (value: DecisionValue | null) => void;
  /** Sends it and answers whether it was taken; `onTaken` runs as it is, before the screen acts on it (a Yap closes its window). */
  readonly onSave: (request: DecideIdeaRequest, onTaken: () => void) => Promise<boolean>;
  readonly onReconsider: () => void;
  /**
   * What saves from the reason: ⌘↵ in the panel; in the review session ↵ too, ⇧↵ a new line (spec §5), as a session decides one
   * idea after another.
   */
  readonly submit?: 'chord' | 'enter';
  /** A Yap with no work yet: its bar offers to turn it into work (D-450 §11). */
  readonly onConvert?: () => void;
}

/** The decision bar: the three choices, or a decided idea's change, and the form a choice opens. */
export const DecisionBar = ({
  idea,
  choosing,
  onChoose,
  onSave,
  onReconsider,
  submit = 'chord',
  onConvert,
}: DecisionBarProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { zone } = useWorkspaceDays();
  const { shown } = useSingleKeys();
  const fieldId = useId();
  const decided = decisionOf(idea);
  const drafts = decisionDraftsOf(useQueryClient(), useSession().user.id, idea.id);
  const basedOn = basedOnOf(idea);
  // Words written over the decision the idea still holds fill the field; over another one they are only shown, so nobody
  // overwrites a decision they have not read with what they wrote before it (#2367).
  const draft = drafts.read();
  const current = draft?.basedOn === basedOn ? draft : undefined;
  const words = draft !== undefined && current === undefined ? draft.reason.trim() : '';
  // Words the decision itself carries were taken, only their answer was lost.
  const unsent = words === decided?.reason ? '' : words;
  const [reason, setReason] = useState(() => current?.reason ?? '');
  const [revisitIn, setRevisitIn] = useState<RevisitIn>(
    () => current?.revisitIn ?? REVISIT_IN_DEFAULT,
  );
  // Typed on after a refusal, the draft follows; before anything is sent the bar alone keeps the words.
  const follow = (next: { reason: string; revisitIn: RevisitIn }): void => {
    if (drafts.read()?.basedOn === basedOn) drafts.keep({ ...next, basedOn });
  };
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  // A reason is asked for a Sonra and a Hayır, and for any change of a decision (D-450 §6).
  const needsReason = choosing !== null && (choosing !== 'do' || decided !== null);
  const trimmed = reason.trim();
  const tooLong = characters(trimmed) > IDEA_REASON_MAX;
  const missing = needsReason && trimmed === '';
  const problem = tooLong ? 'long' : tried && missing ? 'missing' : null;

  const reasonField = useRef<HTMLTextAreaElement>(null);
  // A choice made, by a click or by Y, S or H on the screen: the focus goes to its reason, which the form has just drawn.
  // Another choice is asked afresh: a message about the last one's reason goes with it.
  useEffect(() => {
    setTried(false);
    if (choosing !== null) reasonField.current?.focus();
  }, [choosing]);
  const choiceButtons = useRef<Partial<Record<DecisionValue, HTMLButtonElement | null>>>({});
  const changeButton = useRef<HTMLButtonElement>(null);
  const decisionForm = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);

  const reset = (): void => {
    setReason('');
    setRevisitIn(REVISIT_IN_DEFAULT);
    setTried(false);
  };

  // Cancel or Escape folds the form away with the field the focus was in: it goes back to what opened it, never to the page.
  // The reason typed stays for this idea's next choice (the bar is keyed by the idea and its decision): Escape loses no words.
  const close = (): void => {
    const was = choosing;
    setTried(false);
    onChoose(null);
    requestAnimationFrame(() => {
      if (decided !== null) changeButton.current?.focus();
      else if (was !== null) choiceButtons.current[was]?.focus();
    });
  };

  const save = async (): Promise<void> => {
    if (choosing === null || saving) return;
    setTried(true);
    if (missing || tooLong) {
      // The field its message is under takes the focus, so the message is read where it is fixed.
      reasonField.current?.focus();
      return;
    }
    const request: DecideIdeaRequest =
      choosing === 'do'
        ? { value: 'do', basedOn, ...(trimmed === '' ? {} : { reason: trimmed }) }
        : choosing === 'later'
          ? { value: 'later', reason: trimmed, revisitIn, basedOn }
          : { value: 'no', reason: trimmed, basedOn };
    // A Yap is marked by its moment once it is taken (D-468): read now, while the form and Save are drawn.
    const moment =
      request.value === 'do' && decisionForm.current !== null && saveButton.current !== null
        ? witnessDecision(decisionForm.current, saveButton.current)
        : null;
    const form = { openAsTaken: false };
    setSaving(true);
    drafts.keep({ reason, revisitIn, basedOn });
    const saved = await onSave(request, () => {
      form.openAsTaken = decisionForm.current !== null;
    });
    setSaving(false);
    if (!saved) return;
    drafts.drop();
    reset();
    // A window the person closed or left while it was asked does not come back to close again.
    if (form.openAsTaken) moment?.();
  };

  if (choosing === null && decided !== null) {
    return (
      // On a phone the day it comes back is a line of its own, and the buttons share the next, each a line where both do not fit.
      <div className="flex flex-wrap items-center justify-end gap-2">
        {decided.value === 'later' ? (
          <span className="mr-auto text-meta text-ink-tertiary max-phone:basis-full">
            {t('projects.ideas.decision.backOn', { day: shortDay(locale, decided.revisitOn) })}
          </span>
        ) : null}
        {onConvert === undefined ? null : (
          <span className="mr-auto text-meta text-ink-tertiary max-phone:basis-full">
            {t('projects.ideas.convert.ready')}
          </span>
        )}
        <WorkButton
          ref={changeButton}
          tier="ghost"
          className="max-phone:flex-auto"
          onClick={() => {
            onChoose(decided.value);
          }}
        >
          {t('projects.ideas.decision.change')}
        </WorkButton>
        {decided.value === 'later' ? (
          <WorkButton className="max-phone:flex-auto" onClick={onReconsider}>
            {t('projects.ideas.decision.reconsider')}
          </WorkButton>
        ) : null}
        {onConvert === undefined ? null : (
          <WorkButton
            tier="primary"
            glyph="arrow-right"
            className="max-phone:flex-auto"
            onClick={onConvert}
          >
            {t('projects.ideas.convert.open')}
          </WorkButton>
        )}
      </div>
    );
  }

  return (
    <div
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && choosing !== null) {
          // The form's Escape is its own: the panel's next one closes the panel.
          event.preventDefault();
          close();
          return;
        }
        if (event.key !== 'Enter') return;
        const chord = event.metaKey || event.ctrlKey;
        const plain =
          submit === 'enter' &&
          !event.shiftKey &&
          !event.altKey &&
          event.target === reasonField.current;
        if (!chord && !plain) return;
        event.preventDefault();
        void save();
      }}
    >
      <div
        role="group"
        aria-labelledby={`${fieldId}-label`}
        className="flex flex-wrap items-center gap-2"
      >
        <span id={`${fieldId}-label`} className="mr-2 text-control font-semibold text-ink">
          {t('projects.ideas.decision.title')}
        </span>
        {/* The three keep a line together: where they do not fit beside the label (a 320 phone) they go under it, whole. */}
        <span className="flex gap-2 max-phone:flex-1">
          {DECISION_VALUES.map((value) => {
            const chosen = choosing === value;
            // With single keys off (D-453) the letter does nothing, so it is neither drawn nor said.
            const key = shown(DECISION_KEY[value]);
            return (
              <button
                key={value}
                ref={(button) => {
                  choiceButtons.current[value] = button;
                }}
                type="button"
                aria-pressed={chosen}
                aria-keyshortcuts={key}
                onClick={() => {
                  onChoose(chosen ? null : value);
                  setTried(false);
                }}
                // Chosen, it takes its hue and keeps its size: the bar does not move under the pointer as a choice is made.
                className={cn(
                  'press inline-flex h-control items-center gap-1-5 rounded-md border-hairline px-3 text-control whitespace-nowrap transition-colors duration-hover ease-standard max-phone:h-10 max-phone:flex-1 max-phone:justify-center',
                  chosen
                    ? cn(PILL_HUE[DECISION_HUE[value]], 'border-transparent font-medium')
                    : 'border-button-edge bg-table-surface text-ink shadow-control hover:border-button-edge-hover hover:bg-button-secondary-hover',
                )}
              >
                <WorkGlyph name={DECISION_GLYPH[value]} size="sm" />
                {t(`projects.ideas.decision.${value}`)}
                {/* Said by `aria-keyshortcuts`: the name a reader hears is the decision alone. */}
                {key === undefined ? null : (
                  <span aria-hidden="true" className="ml-1 max-phone:hidden">
                    <Kbd>{key}</Kbd>
                  </span>
                )}
              </button>
            );
          })}
        </span>
      </div>
      {choosing === null ? null : (
        <div ref={decisionForm} className="mt-3">
          {choosing === 'later' ? (
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-control text-ink-secondary" aria-hidden="true">
                {t('projects.ideas.decision.return')}
              </span>
              <SegmentTrack
                chosen={revisitIn}
                role="group"
                aria-label={t('projects.ideas.decision.return')}
                className="flex min-w-0 flex-1"
              >
                {REVISIT_INS.map((each) => (
                  <button
                    key={each}
                    type="button"
                    aria-pressed={revisitIn === each}
                    onClick={() => {
                      setRevisitIn(each);
                      follow({ reason, revisitIn: each });
                    }}
                    // On a phone a third of the width holds no "2 hafta 4 Oca" on one line: the day goes under its span.
                    className={cn(
                      segmentLook(revisitIn === each, 'control', 'touch'),
                      'min-w-0 flex-1 justify-center whitespace-nowrap max-phone:flex-col max-phone:gap-0 max-phone:px-1',
                    )}
                  >
                    <span className={revisitIn === each ? 'font-medium' : undefined}>
                      {t(`projects.ideas.revisit.${each}`)}
                    </span>
                    <span className="text-meta text-ink-tertiary tabular-nums">
                      {shortDay(locale, revisitDay(systemClock.now(), zone, each))}
                    </span>
                  </button>
                ))}
              </SegmentTrack>
            </div>
          ) : null}
          {unsent === '' ? null : (
            <div id={`${fieldId}-unsent`} className="mb-2 text-meta text-ink-tertiary">
              <p id={`${fieldId}-unsent-label`}>{t('projects.ideas.decision.unsent')}</p>
              {/* A long reason scrolls here, so it never pushes Save out of the window; the keyboard scrolls it too. */}
              <div
                role="group"
                aria-labelledby={`${fieldId}-unsent-label`}
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region is reached to be scrolled
                tabIndex={0}
                className="max-h-20 overflow-y-auto break-words whitespace-pre-wrap text-ink-secondary select-text"
              >
                {unsent}
              </div>
            </div>
          )}
          <textarea
            ref={reasonField}
            id={`${fieldId}-reason`}
            aria-label={t('projects.ideas.decision.reason')}
            rows={2}
            value={reason}
            aria-required={needsReason || undefined}
            aria-invalid={problem !== null || undefined}
            aria-describedby={[
              ...(unsent === '' ? [] : [`${fieldId}-unsent`]),
              problem === null ? `${fieldId}-note` : `${fieldId}-error`,
            ].join(' ')}
            placeholder={t(`projects.ideas.decision.placeholder.${choosing}`)}
            onChange={(event) => {
              setReason(event.target.value);
              follow({ reason: event.target.value, revisitIn });
            }}
            className={cn(fieldClasses, 'field-sizing-content h-auto min-h-20 resize-none py-2')}
          />
          {problem === null ? null : (
            <FieldError id={`${fieldId}-error`}>
              {problem === 'long'
                ? t('projects.ideas.decision.reasonLong', { max: IDEA_REASON_MAX })
                : t('projects.ideas.decision.reasonNeeded')}
            </FieldError>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {/* On a phone the note is a line of its own, and Cancel and Save share the next. */}
            <span
              id={`${fieldId}-note`}
              className="mr-auto text-meta text-ink-tertiary max-phone:basis-full"
            >
              {t(
                submit === 'enter'
                  ? 'projects.ideas.decision.noteEnter'
                  : 'projects.ideas.decision.note',
              )}
            </span>
            <WorkButton
              tier="ghost"
              onClick={() => {
                // Cancelled with the earlier words in view: they have been seen, and are let go. Escape keeps them.
                if (unsent !== '') drafts.drop();
                close();
              }}
            >
              {t('projects.ideas.cancel')}
            </WorkButton>
            <WorkButton
              ref={saveButton}
              tier="primary"
              height="control"
              aria-disabled={saving || undefined}
              onClick={() => {
                void save();
              }}
            >
              {t(saving ? 'projects.ideas.decision.saving' : 'projects.ideas.decision.save')}
            </WorkButton>
          </div>
        </div>
      )}
    </div>
  );
};
