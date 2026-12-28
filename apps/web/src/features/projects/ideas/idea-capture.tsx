/**
 * Writing an idea down (D-450 §3, D-451, approved design): the Projects dialog, a sheet from the bottom on a phone. Fikir or
 * Hata at its head; a title, the one thing asked for; a note; for a bug its severity, environment and steps, all optional.
 * Enter in the title saves and closes, ⌘↵ (Ctrl+Enter) saves and keeps the dialog for the next one. Closed unsaved, the draft is
 * kept and comes back the next time, saying so, with Clear. A capture is sent under an id made here, so sending it again
 * after a failure makes one idea, not two. The same dialog edits an idea already saved (Düzenle, `editing`).
 */
import {
  IDEA_ENVIRONMENT_MAX,
  IDEA_NOTE_MAX,
  IDEA_STEP_MAX,
  IDEA_STEPS_MAX,
  IDEA_TITLE_MAX,
  ideaKey,
  type Idea,
  type IdeaSeverity,
} from '@purlay/types';
import { useContext, useId, useRef, useState } from 'react';
import { isApiError } from '../../../data/errors';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { useSession } from '../../session/session';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, fieldClasses, fieldLabelClasses, WorkInput } from '../parts/work-field';
import { useWorkToast } from '../parts/work-toast';
import { SEVERITY_CHOICES } from './idea-marks';
import { newIdeaId } from './idea-id';
import { useIdeaActions } from './ideas-actions';
import {
  captureDraftOf,
  captureRequest,
  draftProblem,
  EMPTY_DRAFT,
  isEmptyDraft,
  stepsProblem,
  titleProblem,
  updateRequest,
  type CaptureDraft,
} from './ideas-model';
import { forgetWithPerson } from '../../../lib/page-person';

/**
 * The draft a closed dialog leaves, with the id it will be sent under: kept for the page's life, as the design asks (a person
 * who closed by mistake gets their words back), never stored. It is the person's in that workspace alone: signing out does
 * not reload the page, and another person or another workspace never gets it back.
 */
let kept: {
  readonly owner: string;
  readonly draft: CaptureDraft;
  readonly id: string;
} | null = null;
forgetWithPerson(() => {
  kept = null;
});

const keptFor = (owner: string): { readonly draft: CaptureDraft; readonly id: string } | null =>
  kept?.owner === owner ? kept : null;

const OPTIONAL = 'text-meta font-normal text-ink-tertiary';

const LabelRow = ({
  htmlFor,
  label,
  optional,
}: {
  readonly htmlFor?: string;
  readonly label: string;
  readonly optional: string | null;
}): React.JSX.Element => (
  <div className={cn(fieldLabelClasses, 'flex items-baseline justify-between gap-2')}>
    {htmlFor === undefined ? <span>{label}</span> : <label htmlFor={htmlFor}>{label}</label>}
    {optional === null ? null : <span className={OPTIONAL}>{optional}</span>}
  </div>
);

/**
 * A new idea, said in the Projects toast with its Open; or Düzenle of one already saved (D-450 §11.5: the idea a chat message
 * became), its fields as they are, saved over it and said by whoever opened it. An edit keeps no draft and has no "save and
 * stay": closed, it is gone, and it never comes back as a new idea under the id of one that exists.
 */
type IdeaCaptureProps = {
  readonly onClose: () => void;
  /** Where focus goes when what opened the dialog is gone (a toast's button, a menu's item). */
  readonly returnFocus?: () => void;
} & (
  | {
      /** The saved idea's Open, from its toast. */
      readonly onOpen: (idea: Idea) => void;
      /**
       * Says the saved idea, where the Projects toast is not drawn (chat's screens, D-450: New idea from a phone's header);
       * by default the Projects toast says it.
       */
      readonly announce?: (notice: SavedNotice) => void;
      readonly editing?: never;
      readonly onSaved?: never;
    }
  | {
      readonly editing: Idea;
      readonly onSaved: (idea: Idea) => void;
      readonly onOpen?: never;
      readonly announce?: never;
    }
);

/** What is said once a new idea is saved: its words and its Open. */
export interface SavedNotice {
  readonly message: string;
  readonly actionLabel: string;
  readonly onAction: () => void;
}

export const IdeaCapture = ({
  onClose,
  returnFocus,
  onOpen,
  announce,
  editing,
  onSaved,
}: IdeaCaptureProps): React.JSX.Element => {
  const { t } = useI18n();
  const phone = usePhone(useContext(NarrowPortContext));
  const actions = useIdeaActions();
  const toast = useWorkToast();
  const owner = `${useSession().user.id}/${useWorkspace().workspace.id}`;
  const [left] = useState(() => (editing === undefined ? keptFor(owner) : null));
  const back = left !== null;
  const [draft, setDraft] = useState<CaptureDraft>(
    () => left?.draft ?? (editing === undefined ? EMPTY_DRAFT : captureDraftOf(editing)),
  );
  const [id, setId] = useState(() => left?.id ?? editing?.id ?? newIdeaId());
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  // Why the last save did not go: a refusal and a gone idea are not worth trying again, a failure is.
  const [failed, setFailed] = useState<'failed' | 'refused' | 'gone' | null>(null);
  const [restored, setRestored] = useState(back);
  const titleField = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const bug = draft.kind === 'bug';
  const problem = titleProblem(draft.title);
  const showProblem = tried ? problem : problem === 'long' ? problem : null;

  const edit = (patch: Partial<CaptureDraft>): void => {
    setDraft((was) => ({ ...was, ...patch }));
    setFailed(null);
  };

  const close = (): void => {
    if (editing === undefined) kept = isEmptyDraft(draft) ? null : { owner, draft, id };
    onClose();
  };

  /** The field that stops a save takes the focus, its message already under it. */
  const focusProblem = (): void => {
    if (draftProblem(draft) === 'steps') document.getElementById(`${fieldId}-steps`)?.focus();
    else titleField.current?.focus();
  };

  const saveEdit = async (idea: Idea, done: (saved: Idea) => void): Promise<void> => {
    const request = updateRequest(draft, idea);
    if (request === null) {
      focusProblem();
      return;
    }
    setSaving(true);
    try {
      done(await actions.update(idea, request));
      onClose();
    } catch (failure) {
      setFailed(
        isApiError(failure) && failure.code === 'IDEA_DECIDERS_ONLY'
          ? 'refused'
          : isApiError(failure) && failure.code === 'IDEA_NOT_FOUND'
            ? 'gone'
            : 'failed',
      );
    } finally {
      setSaving(false);
    }
  };

  const save = async (stay: boolean): Promise<void> => {
    if (saving) return;
    setTried(true);
    if (editing !== undefined) {
      await saveEdit(editing, onSaved);
      return;
    }
    const request = captureRequest(draft, id, phone ? 'phone' : 'web');
    if (request === null) {
      focusProblem();
      return;
    }
    setSaving(true);
    try {
      const idea = await actions.capture(request);
      kept = null;
      const notice: SavedNotice = {
        message: t('projects.ideas.capture.saved', { key: ideaKey(idea.number) }),
        actionLabel: t('projects.ideas.capture.open'),
        onAction: () => {
          onOpen(idea);
        },
      };
      if (announce === undefined) toast.show({ ...notice, glyph: 'check' });
      else announce(notice);
      if (!stay) {
        onClose();
        return;
      }
      // The next one: the same kind, every field empty, a new id, the focus in the title.
      setDraft({ ...EMPTY_DRAFT, kind: draft.kind });
      setId(newIdeaId());
      setTried(false);
      setRestored(false);
      titleField.current?.focus();
    } catch {
      setFailed('failed');
    } finally {
      setSaving(false);
    }
  };

  const onFormKey = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      // An edit has no next one to stay for: ⌘↵ saves it, as Enter in its title does.
      void save(editing === undefined);
    }
  };

  const titleKey = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void save(false);
  };

  return (
    <WorkDialog
      onClose={close}
      {...(returnFocus === undefined ? {} : { returnFocus })}
      title={
        editing === undefined
          ? t(bug ? 'projects.ideas.capture.titleBug' : 'projects.ideas.capture.titleIdea')
          : t('projects.ideas.capture.titleEdit', { key: ideaKey(editing.number) })
      }
      description={t(
        editing === undefined
          ? 'projects.ideas.capture.description'
          : 'projects.ideas.capture.descriptionEdit',
      )}
      closeLabel={t('projects.ideas.close')}
      note={
        editing === undefined ? (
          <span className="inline-flex items-center gap-1 max-phone:hidden">
            <Kbd>Mod+Enter</Kbd>
            {t('projects.ideas.capture.stays')}
          </span>
        ) : undefined
      }
      footer={
        <>
          <WorkButton height="primary" onClick={close}>
            {t('projects.ideas.cancel')}
          </WorkButton>
          <WorkButton
            tier="primary"
            aria-disabled={saving || undefined}
            onClick={() => {
              void save(false);
            }}
          >
            {t(saving ? 'projects.ideas.capture.saving' : 'projects.ideas.capture.save')}
          </WorkButton>
        </>
      }
    >
      <div onKeyDown={onFormKey}>
        {/* The title first (D-450 §3): the dialog's first field takes the focus; the kind and the rest come after it. */}
        <LabelRow
          htmlFor={`${fieldId}-title`}
          label={t('projects.ideas.capture.field.title')}
          optional={null}
        />
        <WorkInput
          ref={titleField}
          id={`${fieldId}-title`}
          value={draft.title}
          autoComplete="off"
          aria-required="true"
          invalid={showProblem !== null}
          {...(showProblem === null ? {} : { 'aria-describedby': `${fieldId}-title-error` })}
          placeholder={t(
            bug
              ? 'projects.ideas.capture.placeholder.bug'
              : 'projects.ideas.capture.placeholder.idea',
          )}
          onChange={(event) => {
            edit({ title: event.target.value });
          }}
          onKeyDown={titleKey}
        />
        {showProblem === null ? null : (
          <FieldError id={`${fieldId}-title-error`}>
            {showProblem === 'missing'
              ? t('projects.ideas.capture.titleMissing')
              : t('projects.ideas.capture.titleLong', { max: IDEA_TITLE_MAX })}
          </FieldError>
        )}
        {restored ? (
          <p className="m-0 mt-3 flex items-center gap-2 rounded-md bg-surface-well px-3 py-2 text-meta text-ink-secondary">
            <span className="min-w-0 flex-1">{t('projects.ideas.capture.draftBack')}</span>
            <button
              type="button"
              className="rounded-sm font-medium text-accent-text hover:underline"
              onClick={() => {
                kept = null;
                setDraft({ ...EMPTY_DRAFT, kind: draft.kind });
                setId(newIdeaId());
                setTried(false);
                setRestored(false);
                titleField.current?.focus();
              }}
            >
              {t('projects.ideas.capture.clear')}
            </button>
          </p>
        ) : null}
        <LabelRow label={t('projects.ideas.capture.kind')} optional={null} />
        <SegmentTrack
          chosen={draft.kind}
          role="group"
          aria-label={t('projects.ideas.capture.kind')}
          className="flex w-full"
        >
          {(['idea', 'bug'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={draft.kind === kind}
              onClick={() => {
                edit({ kind });
              }}
              // As wide as the severity's track under it: one size of choice in the dialog.
              className={cn(
                segmentLook(draft.kind === kind, 'control', 'touch'),
                'min-w-0 flex-1 justify-center',
              )}
            >
              {t(`projects.ideas.kind.${kind}`)}
            </button>
          ))}
        </SegmentTrack>
        <LabelRow
          htmlFor={`${fieldId}-note`}
          label={t('projects.ideas.capture.field.note')}
          optional={t('projects.ideas.capture.optional')}
        />
        <textarea
          id={`${fieldId}-note`}
          rows={3}
          value={draft.note}
          maxLength={IDEA_NOTE_MAX}
          placeholder={t(
            bug
              ? 'projects.ideas.capture.notePlaceholder.bug'
              : 'projects.ideas.capture.notePlaceholder.idea',
          )}
          onChange={(event) => {
            edit({ note: event.target.value });
          }}
          className={cn(fieldClasses, 'field-sizing-content h-auto min-h-20 resize-none py-2')}
        />
        {bug ? (
          <BugFields
            fieldId={fieldId}
            draft={draft}
            onSeverity={(severity) => {
              edit({ severity });
            }}
            onEnvironment={(environment) => {
              edit({ environment });
            }}
            onSteps={(steps) => {
              edit({ steps });
            }}
          />
        ) : null}
        {failed === null ? null : (
          <FieldError>
            {failed === 'refused' && editing !== undefined
              ? t('projects.ideas.capture.editRefused', { key: ideaKey(editing.number) })
              : failed === 'gone' && editing !== undefined
                ? t('projects.ideas.capture.editGone', { key: ideaKey(editing.number) })
                : t(
                    editing === undefined
                      ? 'projects.ideas.capture.failed'
                      : 'projects.ideas.capture.editFailed',
                  )}
          </FieldError>
        )}
      </div>
    </WorkDialog>
  );
};

const BugFields = ({
  fieldId,
  draft,
  onSeverity,
  onEnvironment,
  onSteps,
}: {
  readonly fieldId: string;
  readonly draft: CaptureDraft;
  readonly onSeverity: (severity: IdeaSeverity | null) => void;
  readonly onEnvironment: (environment: string) => void;
  readonly onSteps: (steps: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const optional = t('projects.ideas.capture.optional');
  // Said as soon as it is typed: the steps are never cut short to what a bug holds.
  const stepsTrouble = stepsProblem(draft.steps);
  return (
    <>
      <LabelRow label={t('projects.ideas.capture.field.severity')} optional={optional} />
      <SegmentTrack
        chosen={draft.severity ?? 'none'}
        role="group"
        aria-label={t('projects.ideas.capture.field.severity')}
        className="flex w-full max-phone:flex-wrap"
      >
        {SEVERITY_CHOICES.map((severity) => (
          <button
            key={severity ?? 'none'}
            type="button"
            aria-pressed={draft.severity === severity}
            onClick={() => {
              onSeverity(severity);
            }}
            className={cn(
              segmentLook(draft.severity === severity, 'control', 'touch'),
              'min-w-0 flex-1 justify-center whitespace-nowrap max-phone:px-2',
            )}
          >
            {t(
              severity === null
                ? 'projects.ideas.severity.none'
                : `projects.ideas.severity.${severity}`,
            )}
          </button>
        ))}
      </SegmentTrack>
      <div className="grid grid-cols-2 gap-x-4 max-phone:grid-cols-1">
        <div>
          <LabelRow
            htmlFor={`${fieldId}-environment`}
            label={t('projects.ideas.capture.field.environment')}
            optional={optional}
          />
          <WorkInput
            id={`${fieldId}-environment`}
            value={draft.environment}
            autoComplete="off"
            // UTF-16 units, never more than the characters the server counts: what fits here is never refused.
            maxLength={IDEA_ENVIRONMENT_MAX}
            placeholder={t('projects.ideas.capture.environmentPlaceholder')}
            onChange={(event) => {
              onEnvironment(event.target.value);
            }}
          />
        </div>
        <div>
          <LabelRow
            htmlFor={`${fieldId}-steps`}
            label={t('projects.ideas.capture.field.steps')}
            optional={optional}
          />
          <textarea
            id={`${fieldId}-steps`}
            rows={2}
            value={draft.steps}
            aria-describedby={`${fieldId}-steps-hint`}
            aria-invalid={stepsTrouble !== null || undefined}
            onChange={(event) => {
              onSteps(event.target.value);
            }}
            className={cn(fieldClasses, 'field-sizing-content h-auto min-h-20 resize-none py-2')}
          />
          {stepsTrouble === null ? (
            <p id={`${fieldId}-steps-hint`} className="m-0 mt-1 text-meta text-ink-tertiary">
              {t('projects.ideas.capture.stepsHint')}
            </p>
          ) : (
            <FieldError id={`${fieldId}-steps-hint`}>
              {stepsTrouble === 'many'
                ? t('projects.ideas.capture.stepsMany', { max: IDEA_STEPS_MAX })
                : t('projects.ideas.capture.stepLong', { max: IDEA_STEP_MAX })}
            </FieldError>
          )}
        </div>
      </div>
    </>
  );
};
