/**
 * The Board's own controls in the toolbar (UI-C, views gap V2): what Group says and offers, which makes its columns and leaves
 * out the empty ones (`group-menu.tsx` holds the button), Sort, and Card options, whose foot says how to move a card to who may
 * move one. A phone's options (`phone-options.tsx`) hold the same choices of columns.
 */
import type { ProjectField, TreeGrouping } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { fieldColumnOf } from '../fields/field-text';
import { CardOptionsMenu } from '../parts/card-options-menu';
import { BOARD_FIELDS } from '../parts/view-fields';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuSeparator,
} from '../parts/work-menu';
import type { Arrangement } from './arrangement';
import {
  BoardFieldGroupChoices,
  boardColumnsSay,
  boardLaneField,
  boardOwnGrouping,
} from './board-field-group';
import { cardPart } from './card-fields';
import { boardGroupingWords } from './board-grouping-words';
import { SortGroup } from './sort-menu';
import { sortValue } from './sort-words';
import { SubGroupMenu } from './sub-group-menu';
import { lanesOf } from './view-state';

/** Its columns by status (its own), by person (views gap V2), by priority (#2209), or by label (D-528). */
const BOARD_GROUP_CHOICES: readonly {
  readonly value: TreeGrouping | null;
  readonly glyph: WorkGlyphName;
  readonly label: PlainKey;
}[] = [
  { value: null, glyph: 'task', label: 'projects.work.group.status' },
  { value: 'assignee', glyph: 'user', label: 'projects.work.group.assignee' },
  { value: 'priority', glyph: 'signal', label: 'projects.work.group.priority' },
  { value: 'label', glyph: 'tag', label: 'projects.work.group.label' },
];

/** The Board's sorts, which are the List's own keys alone. */
export const NO_FIELDS: readonly ProjectField[] = [];
const NO_CARD: ReadonlySet<string> = new Set();

/**
 * The Board's columns: its grouping, then the check that leaves out the ones with no card (D-464). The menu stays open on it,
 * so the columns are seen to go at once. The ones hidden by key all come back from here, where no scroll of the row hides them
 * (#2210).
 */
export const BoardColumnItems = ({
  arrangement,
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown, fields, hiddenLanes, change, actions } = arrangement;
  // The single-select field the columns are made of, while the view is grouped by one (F7).
  const laneField = boardLaneField(shown.grouping, fields);
  const grouping = boardOwnGrouping(shown.grouping, fields);
  const emptyHidden = shown.lanes?.empty === 'hidden';
  const choose = (next: TreeGrouping | null): void => {
    actions.groupBy?.(next);
  };
  return (
    <>
      <WorkMenuGroup label={t('projects.toolbar.groupLabel')}>
        {BOARD_GROUP_CHOICES.map((choice) => (
          <WorkMenuChoice
            key={choice.value ?? 'status'}
            checked={laneField === null && grouping === choice.value}
            mark={<WorkGlyph name={choice.glyph} className="text-ink-tertiary" />}
            // As the List says it where the choice is made: a card stands once, under its first label.
            {...(choice.value === 'label'
              ? { description: t('projects.toolbar.groupLabelFirst') }
              : {})}
            onSelect={() => {
              choose(choice.value);
            }}
          >
            {t(choice.label)}
          </WorkMenuChoice>
        ))}
        <BoardFieldGroupChoices fields={fields} chosen={laneField} onChoose={choose} />
      </WorkMenuGroup>
      {/* Across by anything but a day, which a card let go in another band could not take (`boardSubgrouping`). */}
      <SubGroupMenu
        arrangement={arrangement}
        without={['due', laneField === null ? (grouping ?? 'status') : fieldColumnOf(laneField)]}
      />
      <WorkMenuSeparator />
      <WorkMenuChoice
        toggle
        keepOpen
        checked={emptyHidden}
        mark={<WorkGlyph name="eye-off" className="text-ink-tertiary" />}
        onSelect={() => {
          change({ lanes: lanesOf(shown.lanes?.hidden ?? [], !emptyHidden).lanes });
        }}
      >
        {t('projects.board.hideEmpty')}
      </WorkMenuChoice>
      {hiddenLanes > 0 ? (
        <WorkMenuItem
          glyph="eye"
          onSelect={() => {
            // Said as the row's end says it, the empty ones staying as the view says.
            actions.lanesBy?.(lanesOf([], emptyHidden).lanes, t('projects.board.allShownSaid'));
          }}
        >
          {t('projects.board.showHidden', { count: hiddenLanes })}
        </WorkMenuItem>
      ) : null}
    </>
  );
};

/** What the Group button says after its label on the Board: what its columns are, that something cuts them across, how many are hidden. */
export const BoardGroupWord = ({
  arrangement,
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { hiddenLanes } = arrangement;
  const { group, subgroup } = boardGroupingWords(t, arrangement);
  return (
    <>
      <span className="font-normal text-ink-tertiary">{group}</span>
      {subgroup === null ? null : (
        <span className="font-normal text-ink-tertiary tabular-nums">+1</span>
      )}
      {hiddenLanes > 0 ? (
        <span className="font-normal text-ink-tertiary tabular-nums">
          {t('projects.board.hiddenCount', { count: hiddenLanes })}
        </span>
      ) : null}
    </>
  );
};

/** The Board's buttons on a desk, after Group. */
export const BoardTools = ({
  arrangement: { shown, fields, drag, editable, change, actions },
}: {
  readonly arrangement: Arrangement;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { grouping, sort } = shown;
  return (
    <>
      <WorkMenu
        align="end"
        label={t('projects.toolbar.sortLabel')}
        trigger={
          <WorkButton glyph="sort" className="max-phone:hidden">
            {t('projects.toolbar.sort')}
            <span className="font-normal text-ink-tertiary">
              {sortValue(t, sort.slice(0, 1), fields)}
            </span>
          </WorkButton>
        }
      >
        <SortGroup
          chain={sort}
          onSort={(next) => {
            actions.sortBy?.(next);
          }}
          fields={NO_FIELDS}
          drag={drag}
        />
      </WorkMenu>
      {/* The card's fields and density, the view's, are in Card options with its colour, the person's (Board design v1). */}
      <CardOptionsMenu
        fields={BOARD_FIELDS}
        hidden={shown.hidden}
        onHidden={(hidden) => {
          change({ hidden });
        }}
        card={shown.card ?? NO_CARD}
        onCard={(card) => {
          change({ card: cardPart(card).card });
        }}
        density={shown.density}
        onDensity={(density) => {
          change({ density });
        }}
        columnsSay={boardColumnsSay(grouping, fields)}
        {...(editable ? { moveHint: t('projects.toolbar.dragHint') } : {})}
      />
    </>
  );
};
