/**
 * The List's own controls in the toolbar: what Group says and offers (its stages, the product's groupings, the project's fields;
 * every group folded or opened; `group-menu.tsx` holds the button), Sort, Fields and the density. A phone's options
 * (`phone-options.tsx`) hold the same choices of grouping.
 */
import {
  fieldOfRef,
  groupsByKind,
  isFieldRef,
  type ItemGrouping,
  type SavedViewDensity,
  type TreeGrouping,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../../i18n/types';
import { glyphOf } from '../fields/field-kinds';
import { fieldColumnOf } from '../fields/field-text';
import { ListDensitySwitch } from '../parts/density-switch';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import {
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuNote,
  WorkMenuSeparator,
} from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import { FieldsPopover } from './fields-popover';
import { GROUPINGS } from './project-views';
import { SortMenu } from './sort-menu';

/** The product's groupings across levels; the stages' tree is no grouping. */
type AcrossLevels = Exclude<ItemGrouping, 'stage'>;

/** Each grouping's mark in the group menu. */
const GROUP_GLYPH: Readonly<Record<AcrossLevels, WorkGlyphName>> = {
  status: 'task',
  assignee: 'user',
  priority: 'signal',
  due: 'calendar',
  label: 'tag',
};

/** The group menu's choices after the stages' tree. */
const GROUP_CHOICES: readonly {
  readonly value: AcrossLevels;
  readonly glyph: WorkGlyphName;
  readonly label: PlainKey;
}[] = GROUPINGS.filter((grouping) => grouping !== 'stage').map((grouping) => ({
  value: grouping,
  glyph: GROUP_GLYPH[grouping],
  label: `projects.work.group.${grouping}` as const,
}));

/** What the List ungrouped is called: the project's container, whose tree it draws, or no grouping. */
const ungroupedWord = (t: Translate, container: string | null): string =>
  container ?? t('projects.work.group.none');

/** The grouping's name, a field's own (D-457, F6), or the stages'. */
export const groupWord = (t: Translate, { shown, container, fields }: Arrangement): string => {
  const { grouping } = shown;
  if (grouping === null || grouping === 'stage') return ungroupedWord(t, container);
  return isFieldRef(grouping)
    ? (fieldOfRef(fields, grouping)?.name ?? t('projects.work.group.none'))
    : t(`projects.work.group.${grouping}`);
};

/** What the Group button says after its label on the List. */
export const ListGroupWord = ({
  arrangement,
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  return <span className="font-normal text-ink-tertiary">{groupWord(t, arrangement)}</span>;
};

/**
 * The project's own fields a List groups by, after its own groupings (D-457, F6): a select, a person, a checkbox, one value an
 * item, so every item stands in one group; why the others are not here is said under them.
 */
const FieldGroupItems = ({
  shown,
  fields,
  onChoose,
}: Pick<Arrangement, 'shown' | 'fields'> & {
  readonly onChoose: (grouping: TreeGrouping) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const grouped = fields.filter((field) => groupsByKind(field.kind));
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuGroup label={t('projects.fieldViews.heading')}>
        {grouped.map((field) => {
          const ref = fieldColumnOf(field);
          return (
            <WorkMenuChoice
              key={field.id}
              checked={shown.grouping === ref}
              mark={<WorkGlyph name={glyphOf(field)} className="text-ink-tertiary" />}
              onSelect={() => {
                onChoose(ref);
              }}
            >
              {field.name}
            </WorkMenuChoice>
          );
        })}
        {grouped.length === fields.length ? null : (
          <WorkMenuNote>{t('projects.fieldViews.groupNote')}</WorkMenuNote>
        )}
      </WorkMenuGroup>
    </>
  );
};

/** What a List may be grouped by, in the Group menu and in a phone's options. */
export const ListGroupItems = ({
  arrangement: { shown, fields, container, actions },
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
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
        {GROUP_CHOICES.map(({ value, glyph, label }) => (
          <WorkMenuChoice
            key={value}
            checked={shown.grouping === value}
            mark={<WorkGlyph name={glyph} className="text-ink-tertiary" />}
            // Grouped by label, an item stands once, under its first (spec §4.4): said where the choice is made.
            {...(value === 'label' ? { description: t('projects.toolbar.groupLabelFirst') } : {})}
            onSelect={() => {
              choose(value);
            }}
          >
            {t(label)}
          </WorkMenuChoice>
        ))}
      </WorkMenuGroup>
      {fields.length === 0 ? null : (
        <FieldGroupItems shown={shown} fields={fields} onChoose={choose} />
      )}
    </>
  );
};

/**
 * Every group folded or opened at once (spec §4.4, D-445), on this device as each fold is; the chevrons point as a heading's do.
 * A plan without stages has no heading to fold.
 */
export const FoldItems = ({
  arrangement: { shown, container, actions },
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (shown.grouping === null && container === null) return null;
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
