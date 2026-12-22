/**
 * The menus a project's fields are reached through (D-457): the kind menu of the List's "+" (at the limit it says why there is no
 * kind to choose, and leads to the Fields popover), and the Edit and Delete a field's menu offers, which the Fields popover's
 * rows and a field column's head share.
 */
import { useRef } from 'react';
import { FIELDS_PER_PROJECT_MAX, type FieldKind, type ProjectField } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { HeadCellAttributes } from '../../../ui/windowed-rows';
import { WorkIconButton } from '../parts/work-button';
import {
  WorkMenu,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuNote,
  WorkMenuSeparator,
} from '../parts/work-menu';
import { KIND, KIND_GROUPS } from './field-kinds';
import { useFieldManagement } from './field-management';

/** The head cell of the "+" that adds a field, as the keys that walk the heads name it. */
export const ADD_FIELD = 'add-field';

/** The kind menu's items: one a kind, its glyph and what it holds; at the limit, why none is offered. */
export const KindChoices = ({
  count,
  onPick,
  onManage,
}: {
  readonly count: number;
  readonly onPick: (kind: FieldKind) => void;
  /** Where the fields can be managed from here: given to a menu outside the Fields popover, which leads to it at the limit. */
  readonly onManage?: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (count >= FIELDS_PER_PROJECT_MAX)
    return (
      <>
        <WorkMenuNote glyph="info">
          {t('projects.fields.limit', { max: FIELDS_PER_PROJECT_MAX })}
        </WorkMenuNote>
        {onManage === undefined ? null : (
          <>
            <WorkMenuSeparator />
            <WorkMenuItem glyph="columns" onSelect={onManage}>
              {t('projects.fields.manage')}
            </WorkMenuItem>
          </>
        )}
      </>
    );
  return (
    <>
      {KIND_GROUPS.map((group) => (
        <WorkMenuGroup key={group.label} label={t(group.label)}>
          {group.kinds.map((kind) => (
            <WorkMenuItem
              key={kind}
              glyph={KIND[kind].glyph}
              description={t(KIND[kind].about)}
              onSelect={() => {
                onPick(kind);
              }}
            >
              {t(KIND[kind].name)}
            </WorkMenuItem>
          ))}
        </WorkMenuGroup>
      ))}
      <WorkMenuSeparator />
      <WorkMenuNote>
        {t('projects.fields.used', { used: count, max: FIELDS_PER_PROJECT_MAX })}
      </WorkMenuNote>
    </>
  );
};

/** A field's Edit… and Delete…, for the one who may: the choices of its row's menu and of its column's head. */
export const FieldManageChoices = ({
  field,
  onEdit,
  onDelete,
}: {
  readonly field: ProjectField;
  readonly onEdit: (field: ProjectField) => void;
  readonly onDelete: (field: ProjectField) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <WorkMenuItem
        glyph="edit"
        onSelect={() => {
          onEdit(field);
        }}
      >
        {t('projects.fields.edit')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="trash"
        danger
        onSelect={() => {
          onDelete(field);
        }}
      >
        {t('projects.fields.delete')}
      </WorkMenuItem>
    </>
  );
};

/** The "+" at the end of the List's head row: the kind menu, for who may add a field. */
export const AddFieldHead = ({
  cell,
  colIndex,
}: {
  readonly cell: HeadCellAttributes;
  readonly colIndex: number;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const management = useFieldManagement();
  const manage = useRef(false);
  if (management?.canManage !== true) return null;
  return (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      // Over the head row's end, as the approved screen has it, not a track of its own: no column loses room to it, and the rows have no cell under it.
      className="absolute inset-y-0 right-1 flex items-center"
    >
      <WorkMenu
        align="end"
        label={t('projects.fields.kindMenu')}
        // "Manage fields…" opens the Fields popover once the menu has gone: opened while the menu hands the focus back to its
        // button, the popover would take that for a press outside and close.
        onCloseAutoFocus={(event) => {
          if (!manage.current) return;
          manage.current = false;
          event.preventDefault();
          management.setPopoverOpen(true);
        }}
        trigger={
          <WorkIconButton
            {...cell}
            data-add-field=""
            glyph="plus"
            size="sm"
            label={t('projects.fields.add')}
            press="centred"
            onPointerEnter={management.preload}
            onFocus={() => {
              cell.onFocus();
              management.preload();
            }}
          />
        }
      >
        <KindChoices
          count={management.fields.length}
          onPick={management.addField}
          onManage={() => {
            manage.current = true;
          }}
        />
      </WorkMenu>
    </div>
  );
};
