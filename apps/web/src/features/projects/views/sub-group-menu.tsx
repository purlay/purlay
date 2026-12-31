/**
 * The second grouping (D-542) of a List, and of a Board, whose columns it cuts across, in the Group menu and in a phone's
 * options: an item that says what each group is cut by, and a menu of its own with None and every grouping but those left out.
 */
import type { TreeGrouping } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenuChoice, WorkMenuSeparator, WorkMenuSub } from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import { FieldChoices, ProductChoices, groupingWords } from './grouping-choices';

export const SubGroupMenu = ({
  arrangement,
  without,
}: {
  readonly arrangement: Arrangement;
  /** What the first level is made of, and what this view is not cut by. */
  readonly without: readonly TreeGrouping[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown, fields, container, change } = arrangement;
  const { subgrouping = null } = shown;
  const choose = (next: TreeGrouping | null): void => {
    change({ subgrouping: next ?? undefined });
  };
  const choices = { chosen: subgrouping, without, onChoose: choose };
  return (
    <>
      <WorkMenuSeparator />
      <WorkMenuSub
        glyph="layers"
        label={t('projects.toolbar.subgroup')}
        trail={groupingWords(t, arrangement).subgroup ?? t('projects.work.group.none')}
        trailGives
      >
        <WorkMenuChoice
          checked={subgrouping === null}
          onSelect={() => {
            choose(null);
          }}
        >
          {t('projects.work.group.none')}
        </WorkMenuChoice>
        {container === null || without.includes('stage') ? null : (
          <WorkMenuChoice
            checked={subgrouping === 'stage'}
            mark={<WorkGlyph name="flag" className="text-ink-tertiary" />}
            onSelect={() => {
              choose('stage');
            }}
          >
            {container}
          </WorkMenuChoice>
        )}
        <ProductChoices {...choices} />
        <FieldChoices {...choices} fields={fields} />
      </WorkMenuSub>
    </>
  );
};
