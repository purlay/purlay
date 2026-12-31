/**
 * What a List may be grouped by, as its menus offer it and its button names it: the product's groupings and the project's
 * fields. The Group menu chooses the first level (`list-tools.tsx`), its Sub-group the second (`sub-group-menu.tsx`).
 */
import {
  fieldOfRef,
  groupsByKind,
  isFieldRef,
  type ItemGrouping,
  type ProjectField,
  type TreeGrouping,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../../i18n/types';
import { glyphOf } from '../fields/field-kinds';
import { fieldColumnOf } from '../fields/field-text';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { WorkMenuChoice } from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import { GROUPINGS } from './project-views';

/** The product's groupings across levels; the stages' tree is no grouping. */
type AcrossLevels = Exclude<ItemGrouping, 'stage'>;

/** Each grouping's mark in a menu. */
const GROUP_GLYPH: Readonly<Record<AcrossLevels, WorkGlyphName>> = {
  status: 'task',
  assignee: 'user',
  priority: 'signal',
  due: 'calendar',
  label: 'tag',
};

/** A menu's choices after the stages. */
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
export const ungroupedWord = (t: Translate, container: string | null): string =>
  container ?? t('projects.work.group.none');

type Named = Pick<Arrangement, 'container' | 'fields'>;

/** A grouping's name, a field's own (D-457, F6), or the stages'. */
const groupingWord = (
  t: Translate,
  grouping: TreeGrouping | null,
  { container, fields }: Named,
): string => {
  if (grouping === null || grouping === 'stage') return ungroupedWord(t, container);
  return isFieldRef(grouping)
    ? (fieldOfRef(fields, grouping)?.name ?? t('projects.work.group.none'))
    : t(`projects.work.group.${grouping}`);
};

/** The names of a List's groupings, the second only where it has one (D-542). */
export const groupingWords = (
  t: Translate,
  {
    shown,
    ...named
  }: Named & { readonly shown: Pick<Arrangement['shown'], 'grouping' | 'subgrouping'> },
): { readonly group: string; readonly subgroup: string | null } => ({
  group: groupingWord(t, shown.grouping, named),
  subgroup: shown.subgrouping ? groupingWord(t, shown.subgrouping, named) : null,
});

/** The same as one phrase: what a List says it is grouped by where nothing draws it (a phone's options, a line said politely). */
export const groupingPhrase = (
  t: Translate,
  asked: Parameters<typeof groupingWords>[1],
): string => {
  const { group, subgroup } = groupingWords(t, asked);
  return subgroup === null ? group : t('projects.toolbar.groupThen', { group, subgroup });
};

/** The project's own fields a List groups by: a select, a person, a checkbox, one value an item (D-457, F6). */
export const groupingFields = (fields: readonly ProjectField[]): readonly ProjectField[] =>
  fields.filter((field) => groupsByKind(field.kind));

interface ChoicesProps {
  readonly chosen: TreeGrouping | null;
  /** The groupings not to offer: the first level's, to the second. */
  readonly without?: readonly TreeGrouping[];
  readonly onChoose: (grouping: TreeGrouping) => void;
}

/** The product's groupings after the stages. */
export const ProductChoices = ({
  chosen,
  without = [],
  onChoose,
}: ChoicesProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {GROUP_CHOICES.filter(({ value }) => !without.includes(value)).map(
        ({ value, glyph, label }) => (
          <WorkMenuChoice
            key={value}
            checked={chosen === value}
            mark={<WorkGlyph name={glyph} className="text-ink-tertiary" />}
            // Grouped by label, an item stands once, under its first (spec §4.4): said where the choice is made.
            {...(value === 'label' ? { description: t('projects.toolbar.groupLabelFirst') } : {})}
            onSelect={() => {
              onChoose(value);
            }}
          >
            {t(label)}
          </WorkMenuChoice>
        ),
      )}
    </>
  );
};

/** The project's fields among the choices (`groupingFields`). */
export const FieldChoices = ({
  fields,
  chosen,
  without = [],
  onChoose,
}: ChoicesProps & { readonly fields: readonly ProjectField[] }): React.JSX.Element => (
  <>
    {groupingFields(fields).map((field) => {
      const ref = fieldColumnOf(field);
      return without.includes(ref) ? null : (
        <WorkMenuChoice
          key={field.id}
          checked={chosen === ref}
          mark={<WorkGlyph name={glyphOf(field)} className="text-ink-tertiary" />}
          onSelect={() => {
            onChoose(ref);
          }}
        >
          {field.name}
        </WorkMenuChoice>
      );
    })}
  </>
);
