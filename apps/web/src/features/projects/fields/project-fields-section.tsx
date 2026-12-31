/**
 * What the Fields window holds of the project's fields besides their rows (D-457, D-545): a field's own menu (Edit…, Delete…)
 * and, under the columns, the way to add one with the count of the eight. Both are for who may manage the fields alone; another
 * is told who may.
 */
import { FIELDS_PER_PROJECT_MAX, type ProjectField } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkMenu } from '../parts/work-menu';
import { useFieldManagement } from './field-management';
import { FieldManageChoices, KindChoices } from './field-menus';

export const FieldRowMenu = ({
  field,
}: {
  readonly field: ProjectField;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const management = useFieldManagement();
  if (management?.canManage !== true) return null;
  const label = t('projects.fields.rowMenu', { name: field.name });
  return (
    <WorkMenu
      align="end"
      label={label}
      trigger={<WorkIconButton glyph="more" size="sm" press="centred" label={label} />}
    >
      <FieldManageChoices
        field={field}
        onEdit={management.editField}
        onDelete={management.deleteField}
      />
    </WorkMenu>
  );
};

export const AddFieldLine = (): React.JSX.Element | null => {
  const { t } = useI18n();
  const management = useFieldManagement();
  if (management === null) return null;
  const { fields, canManage, full } = management;
  // Nothing to list and nothing the person may do: there is no line to draw.
  if (fields.length === 0 && !canManage) return null;
  return (
    <div className="mt-1 flex items-center gap-2 px-2 py-1">
      {canManage ? (
        <>
          <WorkMenu
            label={t('projects.fields.kindMenu')}
            trigger={
              <WorkButton
                tier="ghost"
                height="small"
                press="grown"
                glyph="plus"
                disabled={full}
                onPointerEnter={management.preload}
              >
                {t('projects.fields.add')}
              </WorkButton>
            }
          >
            <KindChoices count={fields.length} onPick={management.addField} />
          </WorkMenu>
          {full ? (
            <span className="text-fine text-ink-tertiary">{t('projects.fields.popover.full')}</span>
          ) : null}
        </>
      ) : (
        <span className="min-w-0 px-1 text-fine text-ink-tertiary">
          {t('projects.fields.popover.readOnly')}
        </span>
      )}
      <span className="ml-auto shrink-0 pr-1 text-fine-loose text-ink-tertiary tabular-nums">
        {t('projects.fields.popover.count', {
          used: fields.length,
          max: FIELDS_PER_PROJECT_MAX,
        })}
      </span>
    </div>
  );
};
