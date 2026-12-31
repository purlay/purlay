/**
 * A column's menu (D-440, spec §4.1), one for the List's own columns and a project's fields (#2273): its sorts, filter and grouping; where
 * it stands and its width; and, for who may manage the project's fields, a field's Edit and Delete at the foot. Item offers its
 * sorts and its width alone: it is never moved or hidden.
 */
import { useEffect } from 'react';
import type { ProjectField, TreeGrouping, TreeSort } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useFieldManagement } from '../fields/field-management';
import { FieldManageChoices } from '../fields/field-menus';
import { ManageLabelsItem } from '../labels/manage-labels-item';
import { contextTrigger } from '../parts/item-context-menu';
import { WorkMenu, WorkMenuItem, WorkMenuSeparator, WorkMenuSub } from '../parts/work-menu';
import { ColumnSortItems } from './column-sort-items';
import type { ClauseKey } from './filter-draft';
import type { ColumnGrouping, HeadColumn } from './head-column';
import { ITEM_COLUMN, LABELS_COLUMN, WIDTH_STEP_LARGE } from './list-columns';

/** How the view is grouped, and what a column's menu may ask of it beside its sorts. */
export interface ColumnAsks {
  readonly grouping: TreeGrouping | null;
  readonly groupBy: ((grouping: ColumnGrouping) => void) | undefined;
  /** Opens the filter card on a condition (D-542), the focus coming back to `from`, the head. */
  readonly filterBy: ((on: ClauseKey, from: HTMLElement) => void) | undefined;
  /** Whether the project has labels: with none, a condition on them keeps nothing out, and the card does not offer it either. */
  readonly labelled: boolean;
}

export interface ColumnMenuProps extends ColumnAsks {
  readonly column: string;
  readonly head: HeadColumn;
  readonly open: boolean;
  readonly chain: TreeSort;
  /** The shown columns past Item, in order. */
  readonly shown: readonly string[];
  /** How wide the column is, and how wide it stands by itself. */
  readonly width: number;
  readonly standard: number;
  readonly sortBy: ((chain: TreeSort) => void) | undefined;
  /** Whether the view's columns can change here: the moves, hiding and the width. */
  readonly shapes: boolean;
  /** The List's frame, whose sides the menu keeps inside. */
  readonly within: () => Element | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCloseAutoFocus: (event: Event) => void;
  readonly onMove: (step: -1 | 1) => void;
  readonly onHide: () => void;
  readonly onResetWidth: () => void;
  /** Narrower or Wider: the width changed by `by`, on the step, within the column's bounds. */
  readonly onStep: (by: number) => void;
  /** The width set from the keyboard, on the head itself. */
  readonly onWidth: () => void;
  /** What opens once the menu has gone and the head has the focus back: a field's dialogs, the project's labels (D-528). */
  readonly onThen: (opens: (head: HTMLElement) => void) => void;
}

/** Off with its reason where the column stands at that end. */
const offWith = (
  off: boolean,
  description: string,
): { readonly disabled: boolean; readonly description?: string } =>
  off ? { disabled: true, description } : { disabled: false };

/**
 * The column's width, on one line with what it is now: a width a single press changes, the menu staying open, so no drag and no
 * key is needed (WCAG 2.5.7), the way back to the standard one, and the arrows on the head.
 */
const WidthItems = ({
  head: { min, max },
  width,
  standard,
  onStep,
  onResetWidth,
  onWidth,
}: Pick<
  ColumnMenuProps,
  'head' | 'width' | 'standard' | 'onStep' | 'onResetWidth' | 'onWidth'
>): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuSub
      glyph="columns"
      label={t('projects.list.headMenuWidth')}
      trail={t('projects.list.headWidthStep', { width })}
    >
      <WorkMenuItem
        glyph="minus"
        keepsOpen
        {...offWith(width <= min, t('projects.list.headMenuNarrowest', { width }))}
        onSelect={() => {
          onStep(-WIDTH_STEP_LARGE);
        }}
      >
        {t('projects.list.headMenuNarrower')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="plus"
        keepsOpen
        {...offWith(width >= max, t('projects.list.headMenuWidest', { width }))}
        onSelect={() => {
          onStep(WIDTH_STEP_LARGE);
        }}
      >
        {t('projects.list.headMenuWider')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="reset"
        {...offWith(width === standard, t('projects.list.headMenuWidthStandard'))}
        onSelect={onResetWidth}
      >
        {t('projects.list.headMenuWidthReset')}
      </WorkMenuItem>
      <WorkMenuSeparator />
      <WorkMenuItem glyph="move" onSelect={onWidth}>
        {t('projects.list.headMenuWidthKeys')}
      </WorkMenuItem>
    </WorkMenuSub>
  );
};

/** A field's Edit… and Delete…, for the one who may, at the menu's foot; the dialog's code is fetched as the menu opens. */
const FieldItems = ({
  field,
  onThen,
}: {
  readonly field: ProjectField;
  readonly onThen: ColumnMenuProps['onThen'];
}): React.JSX.Element | null => {
  const management = useFieldManagement();
  const may = management?.canManage === true;
  const preload = management?.preload;
  useEffect(() => {
    if (may) preload?.();
  }, [may, preload]);
  if (management === null || !may) return null;
  return (
    <>
      <WorkMenuSeparator />
      <FieldManageChoices
        field={field}
        onEdit={(asked) => {
          onThen((opener) => {
            management.editField(asked, opener);
          });
        }}
        onDelete={(asked) => {
          onThen((opener) => {
            management.deleteField(asked, opener);
          });
        }}
      />
    </>
  );
};

export const ColumnMenu = (props: ColumnMenuProps): React.JSX.Element => {
  const { column, head, open, chain, shown, sortBy, grouping, groupBy, filterBy, shapes } = props;
  const { t } = useI18n();
  const name = t('projects.list.headMenu', { name: head.label });
  const at = shown.indexOf(column);
  const { group, sortKey, condition } = head;
  const sorts =
    sortBy === undefined || sortKey === undefined ? null : (
      <ColumnSortItems chain={chain} sortKey={sortKey} onSort={sortBy} />
    );
  const filters =
    filterBy === undefined ||
    condition === undefined ||
    (condition === 'labels' && !props.labelled) ? null : (
      <WorkMenuItem
        glyph="filter"
        onSelect={() => {
          props.onThen((from) => {
            filterBy(condition, from);
          });
        }}
      >
        {t('projects.list.headMenuFilter')}
      </WorkMenuItem>
    );
  // Group by this column (D-445): off with its reason where the List is grouped by it already.
  const groups =
    groupBy === undefined || group === undefined ? null : (
      <WorkMenuItem
        glyph="group"
        {...offWith(grouping === group.by, t('projects.list.headMenuGrouped'))}
        onSelect={() => {
          groupBy(group.by);
        }}
      >
        {t(group.words)}
      </WorkMenuItem>
    );
  return (
    <WorkMenu
      trigger={contextTrigger(name)}
      label={name}
      open={open}
      within={props.within}
      onOpenChange={props.onOpenChange}
      onCloseAutoFocus={props.onCloseAutoFocus}
    >
      {sorts}
      {filters}
      {groups}
      <ManageLabelsItem offered={column === LABELS_COLUMN} onSelect={props.onThen} />
      {shapes ? (
        <>
          {sorts === null && filters === null && groups === null ? null : <WorkMenuSeparator />}
          {column === ITEM_COLUMN ? null : (
            <>
              <WorkMenuItem
                glyph="arrow-left"
                {...offWith(at <= 0, t('projects.list.headMenuMoveFirst'))}
                onSelect={() => {
                  props.onMove(-1);
                }}
              >
                {t('projects.list.headMenuMoveLeft')}
              </WorkMenuItem>
              <WorkMenuItem
                glyph="arrow-right"
                {...offWith(at === shown.length - 1, t('projects.list.headMenuMoveLast'))}
                onSelect={() => {
                  props.onMove(1);
                }}
              >
                {t('projects.list.headMenuMoveRight')}
              </WorkMenuItem>
              <WorkMenuItem glyph="eye-off" onSelect={props.onHide}>
                {t('projects.list.headMenuHide')}
              </WorkMenuItem>
            </>
          )}
          <WidthItems {...props} />
        </>
      ) : null}
      {head.field === undefined ? null : <FieldItems field={head.field} onThen={props.onThen} />}
    </WorkMenu>
  );
};
