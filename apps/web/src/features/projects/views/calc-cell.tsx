/**
 * A column's cell of the List's bottom row (D-457 F8, D-542), a built-in column's and a project's field's alike: the
 * calculation's name in the tertiary ink and its number in the cells' voice, as the owner's screens draw "Toplam ₺412.500", or
 * the column's own words where the view keeps nothing for it. Where the view can be changed the cell is the button of its
 * menu, each choice with its number at its end. A cell that says nothing shows "Calculate" under the pointer or the keys'
 * focus only, as an empty cell's hint.
 */
import type { SavedCalcs, SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import type { FootCellAttributes } from '../../../ui/windowed-rows';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel } from '../parts/work-menu';
import { calcsWith, isOwnWordsColumn, type CalcChoice, type CalcColumnModel } from './calc-columns';
import { everyCalcOf, type CalcSummaries } from './calc-tally';
import { amountWords, calcColumnName } from './calc-words';

const BOX = 'flex h-full w-full min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap';
const placeOf = (column: CalcColumnModel): string =>
  cn(BOX, column.end ? 'justify-end pr-4 pl-2' : 'px-2');

/** What the bottom row's calculations are drawn from. */
export interface FootCalcs {
  /** The drawn columns a calculation stands under, by key. */
  readonly columns: ReadonlyMap<string, CalcColumnModel>;
  readonly summaries: CalcSummaries;
  readonly calcs: SavedCalcs | undefined;
  /** Changes the view's calculations; absent where the view cannot be changed from inside it. */
  readonly calcsBy: ((calcs: SavedCalcs | undefined, words: string) => void) | undefined;
  /** The work the view shows, read when a menu opens to say each choice's number. */
  readonly shownWork: () => readonly SnapshotItem[];
}

/** A column's own words of the foot: said always, drawn only where there is something to draw. */
export interface OwnWords {
  readonly text: string | null;
  readonly drawn: boolean;
  /** Drawn as the late ones are. */
  readonly late?: boolean;
}

interface Said {
  /** The calculation's name; none for the column's own words. */
  readonly name: string | null;
  readonly value: string | null;
  readonly late: boolean;
}

const useSaid = (
  column: CalcColumnModel,
  summaries: CalcSummaries,
  own: OwnWords | undefined,
): { readonly drawn: Said | null; readonly heard: string } => {
  const i18n = useI18n();
  const { t } = i18n;
  const noValue = t('projects.fields.calc.noValue');
  const summary = summaries.get(column.key);
  if (summary !== undefined) {
    const name = t(`projects.fields.calc.${summary.calc}`);
    const value =
      summary.value === null ? null : amountWords(column, summary.calc, summary.value, i18n);
    return { drawn: { name, value, late: false }, heard: `${name} ${value ?? noValue}` };
  }
  if (column.chosen === column.fallback && own !== undefined) {
    const drawn = own.drawn ? { name: null, value: own.text, late: own.late === true } : null;
    // The estimate's own words are its sum's: with nothing estimated, it is the sum that has no value.
    const heard = own.text ?? `${t('projects.fields.calc.sum')} ${noValue}`;
    return { drawn, heard };
  }
  return { drawn: null, heard: t('projects.fields.calc.none') };
};

/**
 * Words drawn whole or as "…", never cut to read as others. The ellipsis takes a whole inline box out of its line only where
 * something stands before it, so an empty box is drawn there, by the style alone: no text of the page holds it.
 */
const Whole = ({
  className,
  children,
}: {
  readonly className?: string | undefined;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span className={cn("min-w-0 truncate before:inline-block before:content-['']", className)}>
    <span className="inline-block">{children}</span>
  </span>
);

/**
 * What the cell shows: the calculation's name, then its number, or a dash for a calculation of nothing (heard as no value).
 * Where the column is too narrow for both, the name gives way whole rather than cut to a letter ("T."), and the number is
 * never cut: the line is one line high and wraps, the number laid first from the line's end, so a name that does not fit
 * falls to the hidden second line. A number wider than the column itself is drawn as "…"; the cell's name and its menu still
 * say it. The words stay in reading order for a screen reader; only the drawing is reversed.
 */
const Shown = ({
  said,
  end,
}: {
  readonly said: Said;
  readonly end: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (said.name === null)
    return (
      <Whole className={said.late ? 'font-medium text-pill-red-ink' : undefined}>
        {said.value}
      </Whole>
    );
  return (
    <span
      className={cn(
        'flex h-lh w-full min-w-0 flex-row-reverse flex-wrap gap-x-1 overflow-hidden',
        !end && 'justify-end',
      )}
    >
      <span className="text-ink-tertiary">{said.name}</span>
      <Whole className="order-first max-w-full">
        {said.value ?? (
          <>
            <span aria-hidden="true">–</span>
            <VisuallyHidden>{t('projects.fields.calc.noValue')}</VisuallyHidden>
          </>
        )}
      </Whole>
    </span>
  );
};

/** The menu's choices with their numbers: drawn only while the menu is open, so counted only then. */
const Choices = ({
  column,
  own,
  shownWork,
  choose,
}: {
  readonly column: CalcColumnModel;
  readonly own: OwnWords | undefined;
  readonly shownWork: FootCalcs['shownWork'];
  readonly choose: (choice: CalcChoice, label: string) => void;
}): React.JSX.Element => {
  const i18n = useI18n();
  const { t } = i18n;
  const every = everyCalcOf(column.read, shownWork());
  const labelOf = (choice: CalcChoice): string =>
    choice === 'own'
      ? t(`projects.fields.calc.own.${isOwnWordsColumn(column.key) ? column.key : 'status'}`)
      : t(`projects.fields.calc.${choice}`);
  const numberOf = (choice: CalcChoice): string | undefined => {
    if (choice === 'none') return undefined;
    if (choice === 'own') return own?.text ?? undefined;
    const value = every.get(choice);
    return value === undefined || value === null
      ? t('projects.fields.calc.noValue')
      : amountWords(column, choice, value, i18n);
  };
  return (
    <>
      <WorkMenuLabel>{calcColumnName(column, i18n)}</WorkMenuLabel>
      {column.offered.map((choice) => (
        <WorkMenuChoice
          key={choice}
          checked={column.chosen === choice}
          trail={numberOf(choice)}
          onSelect={() => {
            choose(choice, labelOf(choice));
          }}
        >
          {labelOf(choice)}
        </WorkMenuChoice>
      ))}
    </>
  );
};

/** A column's calculation as the button of its menu. */
const CalcButton = ({
  column,
  foot,
  own,
  calcsBy,
  cell,
}: {
  readonly column: CalcColumnModel;
  readonly foot: FootCalcs;
  readonly own: OwnWords | undefined;
  readonly calcsBy: NonNullable<FootCalcs['calcsBy']>;
  readonly cell: FootCellAttributes;
}): React.JSX.Element => {
  const i18n = useI18n();
  const { t } = i18n;
  const { drawn, heard } = useSaid(column, foot.summaries, own);
  const name = calcColumnName(column, i18n);
  return (
    <WorkMenu
      side="top"
      align={column.end ? 'end' : 'start'}
      // A cell's menu: named by its own words, not the button's, and opened on the calculation chosen.
      inCell
      label={t('projects.fields.calc.menu', { name })}
      trigger={
        <button
          type="button"
          {...cell}
          // Its name says the column and what the cell says, as the hint is not heard: "Bütçe: Toplam ₺500.000".
          aria-label={t('projects.fields.calc.cell', { name, words: heard })}
          data-field-total={column.field?.id}
          // ↓ on the foot goes nowhere, as the grid's keys say (D-446): a menu button would open on it. Enter and Space open it.
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') event.preventDefault();
          }}
          className={cn(
            placeOf(column),
            'group/total cursor-pointer text-left hover:bg-table-hover focus-visible:-outline-offset-focus data-[state=open]:bg-table-hover',
          )}
        >
          {drawn === null ? (
            // Nothing to say: the cell is empty at rest (D-458), its hint shown to the pointer and the keys alone.
            <span
              aria-hidden="true"
              className="truncate text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover/total:opacity-100 group-focus-visible/total:opacity-100 group-data-[state=open]/total:opacity-100"
            >
              {t('projects.fields.calc.choose')}
            </span>
          ) : (
            <Shown said={drawn} end={column.end} />
          )}
        </button>
      }
    >
      <Choices
        column={column}
        own={own}
        shownWork={foot.shownWork}
        choose={(choice, label) => {
          calcsBy(
            calcsWith(foot.calcs, column, choice),
            t('projects.fields.calc.said', { name, calc: label }),
          );
        }}
      />
    </WorkMenu>
  );
};

/** A column's summary as words alone, for a view that cannot be changed from inside it: nothing where it says nothing. */
const CalcWords = ({
  column,
  summaries,
  own,
}: {
  readonly column: CalcColumnModel;
  readonly summaries: CalcSummaries;
  readonly own: OwnWords | undefined;
}): React.ReactNode => {
  const { drawn } = useSaid(column, summaries, own);
  return drawn === null ? null : <Shown said={drawn} end={column.end} />;
};

/** A column's cell of the bottom row: its words, or the button of its menu where the view can be changed. */
export const CalcCell = ({
  column,
  colIndex,
  foot,
  own,
  cell,
}: {
  readonly column: CalcColumnModel;
  readonly colIndex: number;
  readonly foot: FootCalcs;
  readonly own: OwnWords | undefined;
  readonly cell: FootCellAttributes;
}): React.JSX.Element =>
  foot.calcsBy === undefined ? (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      data-total={column.key}
      {...cell}
      className={placeOf(column)}
    >
      <CalcWords column={column} summaries={foot.summaries} own={own} />
    </div>
  ) : (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      data-total={column.key}
      className="flex h-full min-w-0"
    >
      <CalcButton column={column} foot={foot} own={own} calcsBy={foot.calcsBy} cell={cell} />
    </div>
  );
