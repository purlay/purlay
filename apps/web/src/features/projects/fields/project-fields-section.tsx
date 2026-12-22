/**
 * The project's own fields in the List's Fields popover (D-457): their names with their count of the eight, each with the box
 * that shows or hides its column in the view (F6), and, for the one who may, each field's menu (Edit…, Delete…) and the way to
 * add one. Beneath the List's own columns, which it leaves as they are.
 */
import { FIELDS_PER_PROJECT_MAX, type ProjectField } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenu, workMenuLabelClasses, workMenuSeparatorClasses } from '../parts/work-menu';
import { glyphOf } from './field-kinds';
import { useFieldManagement } from './field-management';
import { FieldManageChoices, KindChoices } from './field-menus';

export const ProjectFieldsSection = ({
  boxOf,
}: {
  /**
   * The box that shows or hides a field's column in the view (D-457, F6), drawn by the popover that owns the view's columns:
   * everyone's, a guest's too, as a view's state is; the field's menu beside it is the manager's alone.
   */
  readonly boxOf: (field: ProjectField) => React.ReactNode;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const management = useFieldManagement();
  if (management === null) return null;
  const { fields, canManage, full } = management;
  // Nothing to list and nothing the person may do: the section would only be a heading.
  if (fields.length === 0 && !canManage) return null;
  return (
    <>
      <div aria-hidden="true" className={workMenuSeparatorClasses} />
      <p className={cn(workMenuLabelClasses, 'm-0 flex items-center justify-between')}>
        {t('projects.fields.popover.title')}
        <span className="tabular-nums">
          {`${String(fields.length)}/${String(FIELDS_PER_PROJECT_MAX)}`}
        </span>
      </p>
      {fields.length === 0 ? (
        <p className="m-0 px-3 pb-2 text-control text-ink-tertiary">
          {t('projects.fields.popover.none')}
        </p>
      ) : (
        <ul role="list" className="m-0 flex list-none flex-col p-0">
          {fields.map((field) => (
            <li
              key={field.id}
              className="flex h-9 items-center gap-2 rounded-md pr-1 pl-2 text-control text-ink"
            >
              {boxOf(field)}
              <WorkGlyph name={glyphOf(field)} size="sm" className="shrink-0 text-ink-tertiary" />
              <span className="min-w-0 flex-1 truncate">{field.name}</span>
              {canManage ? (
                <WorkMenu
                  align="end"
                  label={t('projects.fields.rowMenu', { name: field.name })}
                  trigger={
                    <WorkIconButton
                      glyph="more"
                      size="sm"
                      press="centred"
                      label={t('projects.fields.rowMenu', { name: field.name })}
                    />
                  }
                >
                  <FieldManageChoices
                    field={field}
                    onEdit={management.editField}
                    onDelete={management.deleteField}
                  />
                </WorkMenu>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1 flex items-center gap-2 px-2 pt-1 pb-1">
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
              <span className="text-fine text-ink-tertiary">
                {t('projects.fields.popover.full')}
              </span>
            ) : null}
          </>
        ) : (
          <span className="px-1 text-fine text-ink-tertiary">
            {t('projects.fields.popover.readOnly')}
          </span>
        )}
      </div>
    </>
  );
};
