/**
 * A project's labels, renamed, recoloured, ordered, added and deleted by its lead or an admin (D-528), in the lines the field
 * dialog changes a choice's options in (`field-options.tsx`). Nothing is sent before Save; closed any way but by Cancel or a
 * save, it opens again as it was left (`use-begun-form.ts`). A lazy chunk of its own (`label-chunks.ts`).
 */
import { useState } from 'react';
import { LABELS_PER_PROJECT_MAX, type ProjectLabel } from '@purlay/types';
import { begunForm, useBegunForm, type BegunSave } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { BegunNotice } from '../../../ui/begun-notice';
import { useStillHere } from '../../../ui/still-here';
import { PRESS_AREA } from '../../../ui/press-area';
import { OPTION_LIST } from '../fields/field-form';
import { FieldOptions, type OptionWords } from '../fields/field-options';
import { optionProblemsOf, type DraftOption } from '../fields/field-rules';
import { WorkButton } from '../parts/work-button';
import { WorkCancel } from '../parts/work-cancel';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError } from '../parts/work-field';

export interface LabelValues {
  readonly labels: readonly DraftOption[];
}

export interface LabelDialogProps {
  /** Whose words are kept, and the project the labels are of. */
  readonly keptFor: { readonly userId: string; readonly projectId: string };
  /** The project's labels as they stand. */
  readonly labels: readonly ProjectLabel[];
  /** How many items wear each label, by its id: a delete asks first where any does. */
  readonly usage: Readonly<Record<string, number>>;
  /** Saves what was changed, laid on the labels as they are read anew; the refusal in words, or `null` once it is saved. */
  readonly onSave: (
    against: (fresh: LabelValues) => BegunSave<LabelValues>,
  ) => Promise<string | null>;
  readonly onClose: () => void;
}

const LABELS = begunForm<LabelValues>(['labels'], { labels: OPTION_LIST });

const wordsOf = (t: Translate): OptionWords => ({
  title: t('projects.labels.dialog.list'),
  add: t('projects.labels.dialog.add'),
  keys: t('projects.labels.dialog.keys'),
  hint: t('projects.labels.dialog.hint'),
  nameless: (at) => t('projects.labels.dialog.nameless', { at }),
  row: (at, count) => t('projects.labels.dialog.row', { at, count }),
  remove: (name) => t('projects.labels.dialog.remove', { name }),
  used: (name, count) => t('projects.labels.dialog.used', { name, count }),
  confirmRemove: t('projects.labels.dialog.confirmRemove'),
  move: {
    up: (name) => t('projects.labels.dialog.up', { name }),
    down: (name) => t('projects.labels.dialog.down', { name }),
  },
  empty: t('projects.labels.problem.empty'),
  repeated: t('projects.labels.problem.repeated'),
});

const LabelDialog = ({
  keptFor,
  labels: saved,
  usage,
  onSave,
  onClose,
}: LabelDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const stillHere = useStillHere();
  const form = useBegunForm(LABELS, {
    userId: keptFor.userId,
    about: keptFor.projectId,
    now: { labels: saved },
  });
  const { labels } = form.values;
  const problems = optionProblemsOf(labels, new Set(saved.map((label) => label.id)));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (saving) return;
    if (problems.some((problem) => problem !== null)) {
      setTried(true);
      return;
    }
    setRefusal(null);
    const against = form.press();
    if (Object.keys(form.changes).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    const refused = await onSave(against);
    // Closed while it ran, another dialog may be open by now: that one is not this save's to close.
    if (!stillHere()) return;
    setSaving(false);
    if (refused === null) onClose();
    else setRefusal(refused);
  };

  return (
    <WorkDialog
      title={t('projects.labels.dialog.title')}
      description={t('projects.labels.dialog.about')}
      closeLabel={t('common.close')}
      onClose={onClose}
      footer={
        <>
          <WorkCancel className={PRESS_AREA} begun={form} onClose={onClose} />
          <WorkButton
            tier="primary"
            height="primary"
            className={PRESS_AREA}
            aria-disabled={saving || undefined}
            onClick={() => {
              void save();
            }}
          >
            {t(saving ? 'projects.fields.dialog.saving' : 'projects.fields.dialog.save')}
          </WorkButton>
        </>
      }
    >
      <form
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <BegunNotice
          back={form.back}
          joined={form.meanwhile.length === 0 ? [] : [t('projects.labels.dialog.title')]}
          className="mt-3"
          onClear={() => {
            form.clear();
            setRefusal(null);
          }}
        />
        <FieldOptions
          options={labels}
          problems={problems}
          tried={tried}
          usage={usage}
          words={wordsOf(t)}
          most={LABELS_PER_PROJECT_MAX}
          leads
          onChange={(next) => {
            form.change({ labels: next });
          }}
          onEdited={() => {
            setRefusal(null);
          }}
        />
        {refusal === null ? null : <FieldError>{refusal}</FieldError>}
        {/* A form of several fields does not send on Enter by itself. */}
        <button type="submit" hidden />
      </form>
    </WorkDialog>
  );
};

export default LabelDialog;
