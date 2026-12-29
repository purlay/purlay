/**
 * A project's edit (design §6.10; D-366): its name, description and dates; its lead, which only the lead or an admin changes
 * (shown read-only to anyone else); and its shape — the types and the statuses, each list added to, renamed, reordered by
 * buttons, and an entry removed (`edit-project-shape.tsx`). A type or a status items still use is refused on its row
 * (`TYPE_IN_USE`, `STATUS_IN_USE`), the lists as they were. Closed any way but by Cancel or a save, it opens again as it was
 * left (`edit-project-form.ts`).
 *
 * A chunk of its own, asked for when Edit is chosen.
 */
import { useId, useRef } from 'react';
import type { ProjectDetail } from '@purlay/types';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { BegunNotice } from '../../ui/begun-notice';
import { cn } from '../../ui/cn';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { useEditedProject } from './edit-project-form';
import { ShapeList } from './edit-project-shape';
import { LeadPicker, nameReason } from './new-project-dialog';
import { DayField } from './parts/day-field';
import {
  FieldError,
  WorkInput,
  fieldClasses,
  fieldLabelClasses,
  intoSight,
} from './parts/work-field';
import { WorkDialog } from './parts/work-dialog';
import { ActionButton, saveLabels } from './parts/action-button';
import { useActionCycle, type ActionCycle } from './parts/action-cycle';
import { WorkButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';

/**
 * Keeps the caret of a field as something outside the dialog takes its focus: the menu that opened the dialog gives it to its
 * button once its exit has ended. Radix brings the focus back at once and selects the field, and the next key would replace it all.
 */
const keepCaret = ({
  currentTarget: field,
  relatedTarget: next,
}: React.FocusEvent<HTMLInputElement>): void => {
  if (next === null || field.closest('[role="dialog"]')?.contains(next) !== false) return;
  const { selectionStart, selectionEnd } = field;
  // After Radix, which does it in this same turn.
  queueMicrotask(() => {
    if (document.activeElement === field) field.setSelectionRange(selectionStart, selectionEnd);
  });
};

/** Cancel, which lets the begun words go (D-520), and Save. */
const EditFoot = ({
  cycle,
  disabled,
  save,
  onCancel,
  onSaved,
}: {
  readonly cycle: ActionCycle;
  readonly disabled: boolean;
  readonly save: () => Promise<unknown>;
  readonly onCancel: () => void;
  readonly onSaved: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <WorkButton height="primary" phone="touch" onClick={onCancel}>
        {t('common.cancel')}
      </WorkButton>
      <ActionButton
        phone="touch"
        cycle={cycle}
        disabled={disabled}
        labels={saveLabels(t)}
        work={save}
        afterDone={onSaved}
      >
        {t('projects.edit.save')}
      </ActionButton>
    </>
  );
};

const EditProjectDialog = ({
  project,
  onClose,
}: {
  readonly project: ProjectDetail;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const members = useMembers(workspace.id).data ?? [];
  const leadId = useId();
  const descriptionId = useId();
  const nameId = useId();
  const nameErrorId = useId();
  const startId = useId();
  const dueId = useId();
  const { saved, mayLead, begun, meanwhile, refusals, save } = useEditedProject(project);
  const { name, description, leadId: lead, startsOn: start, dueOn: due } = begun.values;
  const nameField = useRef<HTMLInputElement>(null);
  const cycle = useActionCycle();
  const nameSaid = nameReason(t, name, true);
  const leadName =
    members.find((member) => member.user.id === saved.leadId)?.user.displayName ??
    t('projects.overview.lead.none');

  return (
    <WorkDialog
      onClose={onClose}
      title={t('projects.edit.title')}
      description={project.name}
      closeLabel={t('common.close')}
      footer={
        <EditFoot
          cycle={cycle}
          disabled={nameSaid !== null}
          save={save}
          onCancel={() => {
            begun.done();
            onClose();
          }}
          onSaved={onClose}
        />
      }
    >
      <div className="flex flex-col">
        <label className={fieldLabelClasses} htmlFor={nameId}>
          {t('projects.newProject.name')}
        </label>
        <WorkInput
          ref={nameField}
          id={nameId}
          value={name}
          invalid={nameSaid !== null}
          {...(nameSaid === null ? {} : { 'aria-describedby': nameErrorId })}
          {...(begun.back ? { onBlur: keepCaret } : {})}
          onChange={(event) => {
            begun.change({ name: event.target.value });
          }}
        />
        {nameSaid === null ? null : <FieldError id={nameErrorId}>{nameSaid}</FieldError>}
        <BegunNotice
          back={begun.back}
          meanwhile={meanwhile.fields}
          joined={meanwhile.lists}
          className="mt-3"
          onClear={() => {
            begun.clear();
            nameField.current?.focus();
          }}
        />
        <label htmlFor={descriptionId} className={fieldLabelClasses}>
          {t('projects.edit.description')}
        </label>
        <textarea
          id={descriptionId}
          rows={3}
          value={description}
          onChange={(event) => {
            begun.change({ description: event.target.value });
          }}
          className={cn(
            fieldClasses,
            'field-sizing-content h-auto min-h-20 resize-none py-3 text-prose',
          )}
        />
        <div className="grid grid-cols-2 gap-x-4 max-phone:grid-cols-1">
          <div>
            <span id={leadId} className={fieldLabelClasses}>
              {t('projects.newProject.lead')}
            </span>
            {mayLead ? (
              <LeadPicker
                lead={lead ?? ''}
                me={user.id}
                members={members}
                onChange={(chosen) => {
                  begun.change({ leadId: chosen === '' ? null : chosen });
                }}
              />
            ) : (
              <p
                aria-labelledby={leadId}
                className="m-0 flex h-input items-center gap-2 text-row text-ink"
              >
                <WorkGlyph name="lock" size="sm" className="text-ink-tertiary" />
                {leadName}
                <span className="text-meta text-ink-tertiary">{t('projects.edit.leadOnly')}</span>
              </p>
            )}
          </div>
          <div />
          <div>
            <label className={fieldLabelClasses} htmlFor={startId}>
              {t('projects.newProject.start')}
            </label>
            {/* A start after the due date is refused in the picker with the reason, as an item's is in its panel. */}
            <DayField
              id={startId}
              label={t('projects.newProject.start')}
              value={start}
              max={due ?? undefined}
              range={{ from: start, to: due }}
              refusal={t('projects.panel.startAfterDue')}
              onChange={(startsOn) => {
                begun.change({ startsOn });
              }}
            />
          </div>
          <div>
            <label className={fieldLabelClasses} htmlFor={dueId}>
              {t('projects.newProject.due')}
            </label>
            <DayField
              id={dueId}
              label={t('projects.newProject.due')}
              value={due}
              min={start ?? undefined}
              range={{ from: start, to: due }}
              refusal={t('projects.panel.startAfterDue')}
              onChange={(dueOn) => {
                begun.change({ dueOn });
              }}
            />
          </div>
        </div>
        {refusals.fields !== undefined && (
          <div ref={intoSight}>
            <FieldError>{refusals.fields}</FieldError>
          </div>
        )}
        <div className="mt-7 grid grid-cols-2 gap-6 max-phone:grid-cols-1">
          {(['types', 'statuses'] as const).map((kind) => (
            <ShapeList
              key={kind}
              kind={kind}
              title={t(kind === 'types' ? 'projects.edit.types' : 'projects.edit.statuses')}
              rows={begun.values[kind]}
              changed={begun.changes[kind] !== undefined}
              onChange={(rows) => {
                begun.change({ [kind]: rows });
              }}
              refusal={refusals[kind]}
              onSave={() => save(kind)}
            />
          ))}
        </div>
      </div>
    </WorkDialog>
  );
};

export default EditProjectDialog;
