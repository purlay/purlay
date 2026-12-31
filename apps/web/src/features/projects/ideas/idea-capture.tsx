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
import { useId, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { cn } from '../../../ui/cn';
import { PRESS_AREA } from '../../../ui/press-area';
import { Kbd } from '../../../ui/kbd';
import { useStillHere } from '../../../ui/still-here';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, areaClasses, fieldLabelClasses, WorkInput } from '../parts/work-field';
import { SEVERITY_CHOICES } from './idea-marks';
import { useEditedIdea, useNewIdea, type IdeaForm, type SavedNotice } from './idea-form';
import { draftProblem, stepsProblem, titleProblem, type CaptureDraft } from './ideas-model';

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
 * became), its fields as they are, saved over it and said by whoever opened it. An edit has no "save and stay", and its words
 * are kept with the idea it edits, never as a new one.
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
      readonly onLeft?: never;
    }
  | {
      readonly editing: Idea;
      readonly onSaved: (idea: Idea) => void;
      /** Closed with a change that is kept and not saved: whoever opened it offers it again. */
      readonly onLeft: () => void;
      readonly onOpen?: never;
      readonly announce?: never;
    }
);

export const IdeaCapture = (props: IdeaCaptureProps): React.JSX.Element =>
  props.editing === undefined ? <NewIdea {...props} /> : <EditedIdea {...props} />;

const NewIdea = ({
  onClose,
  returnFocus,
  onOpen,
  announce,
}: Extract<IdeaCaptureProps, { readonly editing?: never }>): React.JSX.Element => {
  const form = useNewIdea(onOpen, announce);
  return <IdeaDialog form={form} onClose={onClose} onCancel={onClose} returnFocus={returnFocus} />;
};

const EditedIdea = ({
  editing,
  onClose,
  returnFocus,
  onSaved,
  onLeft,
}: Extract<IdeaCaptureProps, { readonly editing: Idea }>): React.JSX.Element => {
  const form = useEditedIdea(editing, onSaved);
  return (
    <IdeaDialog
      form={form}
      editing={editing}
      onSaved={onClose}
      onClose={() => {
        onClose();
        if (form.changed) onLeft();
      }}
      onCancel={() => {
        form.done();
        onClose();
      }}
      returnFocus={returnFocus}
    />
  );
};

const IdeaDialog = ({
  form,
  editing,
  onClose,
  onSaved = onClose,
  onCancel,
  returnFocus,
}: {
  readonly form: IdeaForm;
  readonly editing?: Idea;
  readonly onClose: () => void;
  readonly onSaved?: () => void;
  readonly onCancel: () => void;
  readonly returnFocus: (() => void) | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { draft } = form;
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  // Why the last save did not go, in words.
  const [failed, setFailed] = useState<string | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const here = useStillHere();
  const fieldId = useId();
  const bug = draft.kind === 'bug';
  const problem = titleProblem(draft.title);
  const showProblem = tried ? problem : problem === 'long' ? problem : null;

  const edit = (patch: Partial<CaptureDraft>): void => {
    form.change(patch);
    setFailed(null);
  };

  /** Saves and closes, or stays for the next one. The field that stops a save takes the focus, its message already under it. */
  const save = async (stay: boolean): Promise<void> => {
    if (saving) return;
    setTried(true);
    const wrong = draftProblem(draft);
    if (wrong !== null) {
      if (wrong === 'steps') document.getElementById(`${fieldId}-steps`)?.focus();
      else titleField.current?.focus();
      return;
    }
    setSaving(true);
    try {
      await form.save(stay);
      // Closed meanwhile, there is nothing here to close: another may be open by now.
      if (!here()) return;
      if (!stay) {
        onSaved();
        return;
      }
      setTried(false);
      titleField.current?.focus();
    } catch (failure) {
      setFailed(form.why(failure));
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
      onClose={onClose}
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
          <WorkButton height="primary" className={PRESS_AREA} onClick={onCancel}>
            {t('projects.ideas.cancel')}
          </WorkButton>
          <WorkButton
            tier="primary"
            className={PRESS_AREA}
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
        <BegunNotice
          back={form.back}
          meanwhile={form.meanwhile}
          className="mt-3"
          onClear={() => {
            form.clear();
            setTried(false);
            setFailed(null);
            titleField.current?.focus();
          }}
        />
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
          className={cn(areaClasses, 'py-2')}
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
        {failed === null ? null : <FieldError>{failed}</FieldError>}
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
            className={cn(areaClasses, 'py-2')}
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
