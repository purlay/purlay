/** The Repeat window for who may use it (D-521): an item is set to repeat, or how it does is changed, paused, resumed and deleted. */
import { useEffect, useId, useRef, useState } from 'react';
import { ITEM_TEMPLATE_ITEMS_UNDER_MAX, type User, type ItemRepeat } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { WorkButton } from '../parts/work-button';
import { WorkConfirmDialog, WorkDialogParts } from '../parts/work-dialog';
import { FieldError, intoSight } from '../parts/work-field';
import { RepeatFieldset } from './repeat-fields';
import { Standing, StandingNote, WhatIsMade } from './repeat-parts';
import type { Makes } from './repeat-makes';
import type { RepeatReads } from './repeat-query';
import { useEditedRepeat, type Editable, type EditedRepeat } from './use-edited-repeat';

/** What is done at once, whatever the form holds, and so stands apart from its Save: it stands still for a while, or goes for good. */
const Ways = ({
  edited,
  paused,
  ended,
  title,
  onDeleted,
}: {
  readonly edited: EditedRepeat;
  readonly paused: boolean;
  /** Its last day is behind it: there is nothing left to pause. */
  readonly ended: boolean;
  readonly title: string;
  readonly onDeleted: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const cycle = useActionCycle();
  const [deleting, setDeleting] = useState(false);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {ended ? null : (
        <ActionButton
          // Its words are the next press's: another button once it has turned.
          key={paused ? 'resume' : 'pause'}
          tier="secondary"
          height="primary"
          phone="touch"
          cycle={cycle}
          labels={saveLabels(t)}
          toastSaysDone
          work={() => edited.setPaused(!paused)}
        >
          {t(paused ? 'projects.itemRepeats.resume' : 'projects.itemRepeats.pause')}
        </ActionButton>
      )}
      <WorkButton
        tier="ghost"
        height="primary"
        phone="touch"
        onClick={() => {
          setDeleting(true);
        }}
      >
        {t('projects.itemRepeats.deleteNow')}
      </WorkButton>
      <WorkConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('projects.itemRepeats.deleteTitle')}
        description={t('projects.itemRepeats.deleteAbout', { title })}
        confirmLabel={t('projects.itemRepeats.deleteNow')}
        confirmGlyph="trash"
        onConfirm={() => {
          // Its refusal is said in the window, which stays.
          edited.remove().then(onDeleted, () => undefined);
        }}
      />
    </div>
  );
};

export const RepeatEdit = ({
  projectId,
  read,
  reads,
  title,
  makes,
  people,
  elsewhere = null,
  onSet,
  onElsewhere,
  note,
  onClose,
}: {
  readonly projectId: string;
  readonly read: Editable;
  readonly reads: RepeatReads;
  /** What it is called where the person came from: an item's own page may have a newer title than the copy. */
  readonly title: string;
  /** What is made each time: of the copy, or for a new one of the item as it is. */
  readonly makes: Makes;
  readonly people: readonly User[];
  /** What somebody else did while the window was open on another form of it. */
  readonly elsewhere?: string | null;
  /** Set here while the person wrote on; never of one that repeats already. */
  readonly onSet?: (repeat: ItemRepeat) => Promise<void>;
  readonly onElsewhere: (words: string) => void;
  /** The way back to where it was opened from, where that is in the same window. */
  readonly note?: React.ReactNode;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const formId = useId();
  const cycle = useActionCycle();
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [tried, setTried] = useState(false);
  const repeat = read.kind === 'one' ? read.repeat : null;
  const edited = useEditedRepeat({ projectId, read, title, reads, onSet, onElsewhere });
  const { begun, refusal } = edited;
  // Of one that is set already the copy counts, which was kept.
  const under = repeat === null ? makes.under : 0;
  const tooMany = under > ITEM_TEMPLATE_ITEMS_UNDER_MAX;
  useEffect(() => {
    // What it was read under is gone, and the focus with it. The name is read out; the first field is one Tab on.
    heading.current?.focus({ preventScroll: true });
  }, []);

  const submit = (): void => {
    if (tooMany) return;
    if (edited.untouched) {
      onClose();
      return;
    }
    if (edited.problems.length > 0 || edited.neverAgain) {
      setTried(true);
      // Once its reason is drawn: the first field that may not be saved.
      requestAnimationFrame(() => {
        form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-wrong]')?.focus();
      });
      return;
    }
    cycle.press(edited.save, () => {
      // They have written on since: the form is theirs until the next save.
      if (!edited.writtenSince()) onClose();
    });
  };
  const save = t(repeat === null ? 'projects.itemRepeats.set' : 'projects.itemRepeats.save');

  return (
    <WorkDialogParts
      titleRef={heading}
      pinnedFooter="always"
      title={t('projects.itemRepeats.title')}
      description={title}
      note={note}
      footer={
        // One group: where the foot is too narrow for the way back too, the two keep together.
        <span className="flex gap-2">
          <WorkButton
            height="primary"
            phone="touch"
            onClick={() => {
              begun.done();
              onClose();
            }}
          >
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            type="submit"
            form={formId}
            height="primary"
            phone="touch"
            cycle={cycle}
            disabled={tooMany}
            labels={edited.savesOverTheirs ? { ...saveLabels(t), retry: save } : saveLabels(t)}
            toastSaysDone
          >
            {save}
          </ActionButton>
        </span>
      }
    >
      <form
        ref={form}
        id={formId}
        noValidate
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {elsewhere === null ? null : <StandingNote glyph="user">{elsewhere}</StandingNote>}
        {repeat === null ? null : <Standing repeat={repeat} mayChange />}
        <BegunNotice
          back={begun.back}
          meanwhile={edited.meanwhile}
          className="mt-3"
          onClear={() => {
            begun.clear();
            heading.current?.focus();
          }}
        />
        <RepeatFieldset edited={edited} tried={tried} paused={repeat?.pausedAt != null} />
        {repeat === null ? null : (
          <Ways
            edited={edited}
            paused={repeat.pausedAt !== null}
            ended={repeat.pausedAt === null && repeat.nextOn === null}
            title={title}
            onDeleted={onClose}
          />
        )}
        <WhatIsMade makes={makes} left={repeat?.left ?? null} people={people} />
        {tooMany ? (
          <FieldError>
            {t('projects.itemRepeats.failed.tooManyUnder', {
              max: ITEM_TEMPLATE_ITEMS_UNDER_MAX,
              count: under,
            })}
          </FieldError>
        ) : null}
        {refusal?.at !== 'whole' ? null : (
          <div ref={intoSight}>
            <FieldError>{refusal.words}</FieldError>
          </div>
        )}
      </form>
    </WorkDialogParts>
  );
};
