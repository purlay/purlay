/**
 * The menus a project's fields are reached through (D-457): the List's "+" (the hidden columns, then a new field, D-545; its
 * kind menu at the limit says why there is no kind to choose, and leads to the Fields window), and the Edit and Delete a field's
 * menu offers, which the Fields window's rows and a field column's menu (`column-menu.tsx`) share.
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
  WorkMenuSub,
} from '../parts/work-menu';
import type { WorkGlyphName } from '../parts/work-glyph';
import { KIND, KIND_GROUPS } from './field-kinds';
import { useFieldManagement } from './field-management';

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

/** A column the view hides, as the "+" offers it back. */
export interface HiddenColumn {
  readonly key: string;
  readonly label: string;
  readonly glyph: WorkGlyphName;
}

/** Puts the focus on a column's head, whole in sight, as the grid's walk along the heads does; false where none is drawn. */
const focusHead = (key: string): boolean => {
  const head = document.querySelector<HTMLElement>(`[data-head-col="${key}"]`);
  head?.focus({ preventScroll: true });
  head?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return head !== null;
};

/**
 * The "+" at the end of the List's head row, for who may add a field: where columns are hidden, those first, then a new field;
 * where none is, the kind menu straight away (D-545).
 */
export const AddFieldHead = ({
  cell,
  colIndex,
  hidden,
  onShow,
}: {
  readonly cell: HeadCellAttributes;
  readonly colIndex: number;
  /** The columns the view hides and can show again here, in its order. */
  readonly hidden: readonly HiddenColumn[];
  readonly onShow: (key: string) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const management = useFieldManagement();
  const manage = useRef(false);
  const shownNow = useRef<string | null>(null);
  if (management?.canManage !== true) return null;
  const count = management.fields.length;
  const offers = hidden.length > 0;
  const label = t(offers ? 'projects.list.addColumn' : 'projects.fields.add');
  const kinds = (
    <KindChoices
      count={count}
      onPick={management.addField}
      onManage={() => {
        manage.current = true;
      }}
    />
  );
  return (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      className="flex h-full items-center justify-center bg-table-head"
    >
      <WorkMenu
        align="end"
        label={offers ? label : t('projects.fields.kindMenu')}
        // "Manage fields…" opens the Fields popover once the menu has gone: opened while the menu hands the focus back to its
        // button, the popover would take that for a press outside and close. A column shown takes the focus on its head.
        onCloseAutoFocus={(event) => {
          const key = shownNow.current;
          shownNow.current = null;
          if (key !== null && !event.defaultPrevented && focusHead(key)) event.preventDefault();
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
            label={label}
            press="centred"
            onPointerEnter={management.preload}
            onFocus={() => {
              cell.onFocus();
              management.preload();
            }}
          />
        }
      >
        {offers ? (
          <>
            <WorkMenuGroup label={t('projects.list.hiddenColumns')}>
              {hidden.map((column) => (
                <WorkMenuItem
                  key={column.key}
                  glyph={column.glyph}
                  onSelect={() => {
                    shownNow.current = column.key;
                    onShow(column.key);
                  }}
                >
                  {column.label}
                </WorkMenuItem>
              ))}
            </WorkMenuGroup>
            <WorkMenuSeparator />
            <WorkMenuSub
              glyph="plus"
              label={t('projects.list.newField')}
              trail={`${String(count)}/${String(FIELDS_PER_PROJECT_MAX)}`}
            >
              {kinds}
            </WorkMenuSub>
          </>
        ) : (
          kinds
        )}
      </WorkMenu>
    </div>
  );
};
