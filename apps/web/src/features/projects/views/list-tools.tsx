/**
 * The List's own controls in the toolbar: what Group says and offers (its stages, the product's groupings, the project's fields;
 * every group folded or opened; `group-menu.tsx` holds the button), Sort, Fields and the density. A phone's options
 * (`phone-options.tsx`) hold the same choices of grouping.
 */
import type { SavedViewDensity, TreeGrouping } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { ListDensitySwitch } from '../parts/density-switch';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuNote,
  WorkMenuSeparator,
} from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import { FieldsPopover } from './fields-popover';
import {
  FieldChoices,
  ProductChoices,
  groupingFields,
  groupingWords,
  ungroupedWord,
} from './grouping-choices';
import { SortMenu } from './sort-menu';
import { SubGroupMenu } from './sub-group-menu';

/**
 * What the Group button says after its label on the List: its grouping, and that a second follows it (D-542). As Sort's does, its
 * tip names both, and a name too long for a view's label is cut.
 */
export const ListGroupWord = ({
  arrangement,
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { group, subgroup } = groupingWords(t, arrangement);
  return (
    <>
      <span className="max-w-view-label min-w-0 truncate font-normal text-ink-tertiary">
        {group}
      </span>
      {subgroup === null ? null : (
        <span className="font-normal text-ink-tertiary tabular-nums">+1</span>
      )}
    </>
  );
};

/** What a List may be grouped by, in the Group menu and in a phone's options, and what cuts its groups (`sub-group-menu.tsx`). */
export const ListGroupItems = ({
  arrangement,
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown, fields, container, actions } = arrangement;
  const choose = (grouping: TreeGrouping | null): void => {
    actions.groupBy?.(grouping);
  };
  return (
    <>
      <WorkMenuGroup label={t('projects.toolbar.groupLabel')}>
        <WorkMenuChoice
          checked={shown.grouping === null}
          mark={<WorkGlyph name="flag" className="text-ink-tertiary" />}
          onSelect={() => {
            choose(null);
          }}
        >
          {ungroupedWord(t, container)}
        </WorkMenuChoice>
        <ProductChoices chosen={shown.grouping} onChoose={choose} />
      </WorkMenuGroup>
      {fields.length === 0 ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuGroup label={t('projects.fieldViews.heading')}>
            <FieldChoices fields={fields} chosen={shown.grouping} onChoose={choose} />
            {groupingFields(fields).length === fields.length ? null : (
              <WorkMenuNote>{t('projects.fieldViews.groupNote')}</WorkMenuNote>
            )}
          </WorkMenuGroup>
        </>
      )}
      {/* Only while something groups the List: the plan's tree is cut by nothing. */}
      {shown.grouping === null ? null : (
        <SubGroupMenu arrangement={arrangement} without={[shown.grouping]} />
      )}
    </>
  );
};

/**
 * Every group folded or opened at once (spec §4.4, D-445), on this device as each fold is; the chevrons point as a heading's do.
 * There only where the view has headings to fold.
 */
export const FoldItems = ({
  arrangement: { actions },
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuItem
        glyph="chevron-right"
        onSelect={() => {
          actions.view.current?.foldGroups?.(true);
        }}
      >
        {t('projects.toolbar.foldAll')}
      </WorkMenuItem>
      <WorkMenuItem
        glyph="chevron"
        onSelect={() => {
          actions.view.current?.foldGroups?.(false);
        }}
      >
        {t('projects.toolbar.openAll')}
      </WorkMenuItem>
    </>
  );
};

/** The List's buttons on a desk, after Group. */
export const ListTools = ({
  arrangement: { shown, fields, drag, change, actions },
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const setDensity = (density: SavedViewDensity): void => {
    change({ density });
  };
  return (
    <>
      <SortMenu
        chain={shown.sort}
        onSort={(sort) => {
          actions.sortBy?.(sort);
        }}
        drag={drag}
        fields={fields}
        className="max-phone:hidden"
      />
      <FieldsPopover
        hidden={[...shown.hidden]}
        order={shown.order}
        widths={shown.widths}
        onColumns={change}
        density={shown.density}
        onDensity={setDensity}
        className="max-phone:hidden"
      />
      {/* Below a desk's width the density is in Fields, so New item keeps the toolbar's line (review visual S10). */}
      <ListDensitySwitch
        density={shown.density}
        onChoose={setDensity}
        className="max-desk:hidden"
      />
    </>
  );
};
