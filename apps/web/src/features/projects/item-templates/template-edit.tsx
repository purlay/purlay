/**
 * One template being changed (D-516), in the Templates window's place: its name, the item it makes in New item's own fields, and
 * the titles of what is under it, with the ways to save it and back to the others. What goes deeper is changed by replacing it
 * with an item.
 */
import { useId, useRef } from 'react';
import type { ItemTemplate, ItemTemplateSummary, ProjectDetail } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import type { BegunWords } from '../../../ui/cancel-begun';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle, type ActionCycle } from '../parts/action-cycle';
import { WorkButton } from '../parts/work-button';
import { WorkCancel } from '../parts/work-cancel';
import { WorkDialogParts } from '../parts/work-dialog';
import { FieldError, WorkInput, fieldLabelClasses, intoSight } from '../parts/work-field';
import { itemItself } from './template-fill';
import { TemplateItemFields } from './template-item-fields';
import { TemplateUnder } from './template-under';
import { alsoHeldWords, leftWords, listed } from './template-words';
import { useEditedTemplate } from './use-edited-template';
import type { TemplateChanges } from './use-template-changes';

const partClasses =
  'm-0 mt-6 mb-3 border-t-hairline border-table-divider pt-4 text-control font-semibold text-ink';
const quietClasses = 'm-0 mt-4 text-control text-ink-secondary';

/** Cancel and Save, one group: where the foot is too narrow for them and All templates, the two keep together. */
const EditFoot = ({
  form,
  cycle,
  savesOverTheirs,
  onCancel,
  begun,
}: {
  readonly form: string;
  readonly cycle: ActionCycle;
  readonly savesOverTheirs: boolean;
  readonly begun: BegunWords;
  readonly onCancel: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="flex gap-2">
      {/* As Edit project's: what was written is let go, where All templates keeps it (D-520). */}
      <WorkCancel phone="touch" begun={begun} onClose={onCancel} />
      <ActionButton
        type="submit"
        form={form}
        height="primary"
        phone="touch"
        cycle={cycle}
        labels={
          savesOverTheirs
            ? { ...saveLabels(t), retry: t('projects.itemTemplates.save') }
            : saveLabels(t)
        }
      >
        {t('projects.itemTemplates.save')}
      </ActionButton>
    </span>
  );
};

export const TemplateEdit = ({
  project,
  template,
  others,
  changes,
  titleRef,
  onBack,
  onClose,
}: {
  readonly project: ProjectDetail;
  readonly template: ItemTemplate;
  /** The project's other templates, whose names it cannot take. */
  readonly others: readonly ItemTemplateSummary[];
  readonly changes: TemplateChanges;
  readonly titleRef: React.RefObject<HTMLHeadingElement | null>;
  /** To all of them. What is not saved is kept. */
  readonly onBack: () => void;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const ids = useId();
  const cycle = useActionCycle();
  const form = useRef<HTMLFormElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const edited = useEditedTemplate(template, others, changes, () => {
    // Its Save goes, and the focus with it.
    titleRef.current?.focus();
  });
  const { over, begun, nameSaid, withoutPlace } = edited;
  const itself = itemItself(over.definition);
  const left = leftWords(t, locale, over.left);
  const also = alsoHeldWords(t, locale, itself);

  const submit = (): void => {
    if (edited.mayBeSaved()) {
      cycle.press(edited.save, () => {
        if (!edited.writtenSince()) onBack();
      });
      return;
    }
    // Once its reason is drawn: the first field that may not be saved.
    requestAnimationFrame(() => {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  };

  return (
    <WorkDialogParts
      titleRef={titleRef}
      pinnedFooter="always"
      title={t('projects.itemTemplates.editTitle')}
      description={t('projects.itemTemplates.editAbout')}
      note={
        <WorkButton tier="ghost" height="primary" phone="touch" glyph="arrow-left" onClick={onBack}>
          {t('projects.itemTemplates.back')}
        </WorkButton>
      }
      footer={
        edited.gone ? null : (
          <EditFoot
            form={`${ids}-form`}
            cycle={cycle}
            savesOverTheirs={edited.savesOverTheirs}
            begun={begun}
            onCancel={onBack}
          />
        )
      }
    >
      <form
        ref={form}
        id={`${ids}-form`}
        noValidate
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (!edited.gone) submit();
        }}
      >
        <label htmlFor={`${ids}-name`} className={fieldLabelClasses}>
          {t('projects.itemTemplates.name')}
        </label>
        <WorkInput
          ref={nameField}
          id={`${ids}-name`}
          value={begun.values.name}
          autoComplete="off"
          invalid={nameSaid !== null}
          {...(nameSaid === null ? {} : { 'aria-describedby': `${ids}-name-said` })}
          onChange={(event) => {
            begun.change({ name: event.target.value });
          }}
        />
        {nameSaid === null ? null : (
          <div ref={edited.nameRefused ? intoSight : undefined}>
            <FieldError id={`${ids}-name-said`}>{nameSaid}</FieldError>
          </div>
        )}
        <BegunNotice
          back={begun.back}
          meanwhile={edited.meanwhile.fields}
          joined={edited.meanwhile.lists}
          className="mt-3"
          onClear={() => {
            begun.clear();
            nameField.current?.focus();
          }}
        />
        {withoutPlace.length === 0 ? null : (
          <p role="status" className={quietClasses}>
            {t('projects.itemTemplates.underGone', { titles: listed(locale, withoutPlace) })}
          </p>
        )}
        {left === null ? null : <p className={quietClasses}>{left}</p>}

        <h3 className={partClasses}>{t('projects.itemTemplates.itemPart')}</h3>
        <TemplateItemFields
          project={project}
          contains={over.definition.contains}
          edited={edited}
          onEscape={onClose}
        />
        {also === null ? null : <p className={quietClasses}>{also}</p>}
        {over.definition.items.length === 1 ? null : (
          <>
            <h3 className={partClasses}>{t('projects.itemTemplates.underPart')}</h3>
            <TemplateUnder nodes={over.definition.items} edited={edited} />
          </>
        )}
        {edited.refusal === null ? null : (
          <div ref={intoSight}>
            <FieldError>{edited.refusal}</FieldError>
          </div>
        )}
      </form>
    </WorkDialogParts>
  );
};
