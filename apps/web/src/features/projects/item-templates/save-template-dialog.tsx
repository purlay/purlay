/**
 * Save as a template (D-516): an item's menu asks for a name and says what of the item is kept and what is not, by what this item
 * has. The template is a copy: nothing of the item changes.
 */
import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  messageId,
  savedViewName,
  type SnapshotItem,
} from '@purlay/types';
import { codeOf } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useWorkspace } from '../../shell/workspace';
import { ActionButton, saveLabels } from '../parts/action-button';
import { useActionCycle } from '../parts/action-cycle';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { FieldError, WorkInput, fieldLabelClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { useItemTemplateList, useItemTemplates } from './item-templates-query';
import { factsOf, heldWords, type ItemFacts, type ProjectItems } from './template-facts';
import { tooLongToKeep } from './template-words';
import { nameFromTitle, nameReason } from './template-name';

const KeptAndNot = ({ facts }: { readonly facts: ItemFacts }): React.JSX.Element => {
  const { t, locale } = useI18n();
  return (
    <>
      <h3 className="m-0 mt-5 mb-2 text-control font-medium text-ink">
        {t('projects.itemTemplates.keeps')}
      </h3>
      <ul role="list" className="m-0 flex list-none flex-col gap-2 p-0">
        {heldWords(t, locale, facts).map((words) => (
          <li key={words} className="flex items-start gap-2 text-control text-ink-secondary">
            <WorkGlyph name="check" size="sm" className="mt-0-5 shrink-0 text-accent-text" />
            <span className="min-w-0 wrap-anywhere">{words}</span>
          </li>
        ))}
      </ul>
      <h3 className="m-0 mt-5 mb-2 text-control font-medium text-ink">
        {t('projects.itemTemplates.leaves')}
      </h3>
      <p className="m-0 text-control text-ink-secondary">
        {t('projects.itemTemplates.leavesList')}
        {facts.finishedUnder === 0 ? null : (
          <span className="block">{t('projects.itemTemplates.leavesDone')}</span>
        )}
      </p>
    </>
  );
};

const SaveTemplateDialog = ({
  projectId,
  item,
  has,
  onClose,
  onOpenTemplates,
}: {
  readonly projectId: string;
  readonly item: SnapshotItem;
  readonly has: ProjectItems;
  readonly onClose: () => void;
  readonly onOpenTemplates: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const list = useItemTemplateList(projectId);
  const read = useItemTemplates(projectId, true);
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const formId = useId();
  const nameId = useId();
  const reasonId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(() => nameFromTitle(item.title));
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // Refused for the item's own text, which the name field is not at fault for.
  const [tooLong, setTooLong] = useState(false);
  // One id for as long as the window is open: Save again after a lost answer finds the one it made.
  const [id] = useState(() => messageId(systemClock.now()));
  const cycle = useActionCycle();
  // The item as its panel reads it: its row does not say whether it has a description, named here once that is known.
  const whole = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', item.id],
    queryFn: ({ signal }) => api.workItem(workspace.id, item.id, signal),
  });
  const facts = factsOf(item, has, (whole.data?.body.trim() ?? '') !== '');
  const tooMany = facts.under > ITEM_TEMPLATE_ITEMS_UNDER_MAX;
  const others = (read.data?.templates ?? []).filter((template) => template.id !== id);
  const reason = refusal ?? (tried ? nameReason(t, name, others) : null);

  const save = async (): Promise<void> => {
    try {
      await api.createItemTemplate(workspace.id, projectId, {
        id,
        name: savedViewName(name),
        fromItemId: item.id,
      });
    } catch (failure) {
      if (tooLongToKeep(failure)) setTooLong(true);
      else {
        setRefusal(
          codeOf(failure) === 'ITEM_TEMPLATE_NAME_TAKEN'
            ? t('projects.itemTemplates.nameTaken')
            : `${t('projects.itemTemplates.notSaved')} ${describe(failure)}`,
        );
        field.current?.focus();
      }
      throw failure;
    }
    await list.readAgain();
    show({
      glyph: 'check',
      message: t('projects.itemTemplates.saved', { name: savedViewName(name) }),
      actionLabel: t('projects.itemTemplates.savedOpen'),
      onAction: onOpenTemplates,
    });
  };
  const submit = (): void => {
    if (tooMany) return;
    setRefusal(null);
    setTooLong(false);
    if (nameReason(t, name, others) !== null) {
      setTried(true);
      field.current?.focus();
      return;
    }
    cycle.press(save, onClose);
  };

  return (
    <WorkDialog
      narrow
      pinnedFooter
      onClose={onClose}
      title={t('projects.itemTemplates.saveTitle')}
      description={t('projects.itemTemplates.saveAbout')}
      closeLabel={t('common.close')}
      footer={
        <>
          <WorkButton height="primary" phone="touch" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <ActionButton
            height="primary"
            phone="touch"
            cycle={cycle}
            labels={saveLabels(t)}
            disabled={tooMany}
            toastSaysDone
            type="submit"
            form={formId}
          >
            {t('projects.itemTemplates.save')}
          </ActionButton>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={nameId} className={fieldLabelClasses}>
          {t('projects.itemTemplates.name')}
        </label>
        <WorkInput
          id={nameId}
          className="max-phone:h-touch"
          ref={field}
          value={name}
          autoComplete="off"
          invalid={reason !== null}
          {...(reason === null ? {} : { 'aria-describedby': reasonId })}
          onChange={(event) => {
            setName(event.target.value);
            setRefusal(null);
          }}
        />
        {reason === null ? null : <FieldError id={reasonId}>{reason}</FieldError>}
      </form>
      {tooMany ? (
        <FieldError>
          {t('projects.itemTemplates.tooManyUnder', {
            max: ITEM_TEMPLATE_ITEMS_UNDER_MAX,
            count: facts.under,
          })}
        </FieldError>
      ) : null}
      {tooLong ? <FieldError>{t('projects.itemTemplates.tooLong')}</FieldError> : null}
      <KeptAndNot facts={facts} />
    </WorkDialog>
  );
};

export default SaveTemplateDialog;
