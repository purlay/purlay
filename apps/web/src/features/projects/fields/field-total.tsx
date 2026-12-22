/**
 * A project's field in the List's bottom row (D-457, F8): its calculation's name in the tertiary ink and its number in the
 * cells' voice, as the owner's screens draw "Toplam ₺412.500"; a number at the end edge, over its values. Where the view can be
 * changed the cell is the button of its menu: a number's sum, average, least and greatest, every other kind's filled and empty
 * counts, and none. A cell that says nothing shows "Calculate" under the pointer or the keys' focus only, as an empty cell's hint.
 */
import {
  COUNT_FIELD_CALCS,
  NUMBER_FIELD_CALCS,
  type FieldCalc,
  type ProjectField,
  type SavedCalcs,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import type { FootCellAttributes } from '../../../ui/windowed-rows';
import { WorkMenu, WorkMenuChoice, WorkMenuSeparator } from '../parts/work-menu';
import type { FieldColumns } from './field-cell';
import { calcOf, calcsWith, type FieldSummaries, type FieldSummary } from './field-calcs';
import { atEnd, numberShown } from './field-text';

const BOX = 'flex h-full w-full min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap';
const AT_START = 'px-2';
const AT_END = 'justify-end pr-4 pl-2';

/** A summary's number in words: a number as its field shows it, a count in the screen's language. */
const useSummaryWords = (
  field: ProjectField,
  summary: FieldSummary | undefined,
): { readonly name: string; readonly value: string | null } | null => {
  const { t, locale, format } = useI18n();
  if (summary === undefined) return null;
  const name = t(`projects.fields.calc.${summary.calc}`);
  if (summary.value === null) return { name, value: null };
  // Every other kind counts (Filled, Empty); a number field only sums, averages and bounds (`calcOf`), in its own format.
  if (field.kind !== 'number') return { name, value: format.number(summary.value) };
  return { name, value: numberShown(summary.value, field.number, locale) };
};

/**
 * What the cell shows: the calculation's name, then its number, or a dash for an average of nothing (heard as no value).
 * Where the column is too narrow for both, the name gives way whole rather than cut to a letter ("T."), and the number is
 * never cut: the line is one line high and wraps, the number laid first from the line's end, so a name that does not fit
 * falls to the hidden second line. The words stay in reading order for a screen reader; only the drawing is reversed.
 */
const Shown = ({
  words,
  end,
}: {
  readonly words: { readonly name: string; readonly value: string | null };
  readonly end: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        'flex h-lh w-full min-w-0 flex-row-reverse flex-wrap gap-x-1 overflow-hidden',
        !end && 'justify-end',
      )}
    >
      <span className="text-ink-tertiary">{words.name}</span>
      <span className="order-first">
        {words.value ?? (
          <>
            <span aria-hidden="true">–</span>
            <VisuallyHidden>{t('projects.fields.calc.noValue')}</VisuallyHidden>
          </>
        )}
      </span>
    </span>
  );
};

/** Where a field's words stand in its cell: a number's at the end edge, over its values. */
const fieldTotalPlace = (field: ProjectField): string => cn(BOX, atEnd(field) ? AT_END : AT_START);

/** What the bottom row draws under the project's fields: their columns, their summaries, and the view's choice of them. */
export interface FieldTotals {
  readonly columns: FieldColumns;
  readonly summaries: FieldSummaries;
  readonly calcs: SavedCalcs | undefined;
  /** Changes the view's calculations; absent where the view cannot be changed from inside it. */
  readonly calcsBy: ((calcs: SavedCalcs | undefined, words: string) => void) | undefined;
}

/** A field's cell of the bottom row: its summary's words, or the button of its menu where the view can be changed. */
export const FieldTotalCell = ({
  column,
  colIndex,
  field,
  fields,
  cell,
}: {
  readonly column: string;
  readonly colIndex: number;
  readonly field: ProjectField;
  readonly fields: FieldTotals;
  readonly cell: FootCellAttributes;
}): React.JSX.Element => {
  const summary = fields.summaries.get(column);
  return fields.calcsBy === undefined ? (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      data-total={column}
      {...cell}
      className={fieldTotalPlace(field)}
    >
      <FieldTotalWords field={field} summary={summary} />
    </div>
  ) : (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      data-total={column}
      className="flex h-full min-w-0"
    >
      <FieldTotal
        field={field}
        summary={summary}
        calcs={fields.calcs}
        calcsBy={fields.calcsBy}
        cell={cell}
      />
    </div>
  );
};

/** A field's summary as words alone, for a view that cannot be changed from inside it: nothing where it says nothing. */
const FieldTotalWords = ({
  field,
  summary,
}: {
  readonly field: ProjectField;
  readonly summary: FieldSummary | undefined;
}): React.ReactNode => {
  const words = useSummaryWords(field, summary);
  return words === null ? null : <Shown words={words} end={atEnd(field)} />;
};

/** A field's summary as the button of its menu. */
const FieldTotal = ({
  field,
  summary,
  calcs,
  calcsBy,
  cell,
}: {
  readonly field: ProjectField;
  /** The column's summary; none where its calculation is none. */
  readonly summary: FieldSummary | undefined;
  readonly calcs: SavedCalcs | undefined;
  /** Changes the view's calculations, said politely in `words`. */
  readonly calcsBy: (calcs: SavedCalcs | undefined, words: string) => void;
  readonly cell: FootCellAttributes;
}): React.JSX.Element => {
  const { t } = useI18n();
  const words = useSummaryWords(field, summary);
  const end = atEnd(field);
  // Its name says the field and what the cell says, as the hint is not heard: "Bütçe: Toplam ₺500.000", "Bütçe: Yok".
  const heard = t('projects.fields.calc.cell', {
    name: field.name,
    words:
      words === null
        ? t('projects.fields.calc.none')
        : `${words.name} ${words.value ?? t('projects.fields.calc.noValue')}`,
  });
  const chosen = calcOf(field, calcs);
  const offered: readonly FieldCalc[] =
    field.kind === 'number' ? NUMBER_FIELD_CALCS : COUNT_FIELD_CALCS;
  const choose = (calc: FieldCalc): void => {
    calcsBy(
      calcsWith(calcs, field, calc),
      t('projects.fields.calc.said', {
        name: field.name,
        calc: t(`projects.fields.calc.${calc}`),
      }),
    );
  };
  return (
    <WorkMenu
      side="top"
      align={end ? 'end' : 'start'}
      // A cell's menu: named by its own words, not the button's, and opened on the calculation chosen.
      inCell
      label={t('projects.fields.calc.menu', { name: field.name })}
      trigger={
        <button
          type="button"
          {...cell}
          aria-label={heard}
          data-field-total={field.id}
          className={cn(
            fieldTotalPlace(field),
            'group/total cursor-pointer text-left hover:bg-table-hover focus-visible:-outline-offset-focus data-[state=open]:bg-table-hover',
          )}
        >
          {words === null ? (
            // Nothing chosen: the cell is empty at rest (D-458), its hint shown to the pointer and the keys alone.
            <span
              aria-hidden="true"
              className="truncate text-ink-tertiary opacity-0 transition-opacity duration-hover ease-standard group-hover/total:opacity-100 group-focus-visible/total:opacity-100 group-data-[state=open]/total:opacity-100"
            >
              {t('projects.fields.calc.choose')}
            </span>
          ) : (
            <Shown words={words} end={end} />
          )}
        </button>
      }
    >
      <WorkMenuChoice
        checked={chosen === 'none'}
        onSelect={() => {
          choose('none');
        }}
      >
        {t('projects.fields.calc.none')}
      </WorkMenuChoice>
      <WorkMenuSeparator />
      {offered.map((calc) => (
        <WorkMenuChoice
          key={calc}
          checked={chosen === calc}
          onSelect={() => {
            choose(calc);
          }}
        >
          {t(`projects.fields.calc.${calc}`)}
        </WorkMenuChoice>
      ))}
    </WorkMenu>
  );
};
