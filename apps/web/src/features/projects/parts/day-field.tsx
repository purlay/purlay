/**
 * A form's day field (F9, UX §13): the product's day picker (`day-picker.tsx`) opened from a button drawn as the form's other
 * fields are, the day with its year and a calendar glyph at its end, where a browser's date field stood. New project and Edit
 * hold the start and the due date in two of them; the More filters panel its Before… and Between… days.
 *
 * The day is the workspace's (`useToday`): Today and the grid's mark are its day, not the browser's.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { dayWithYear } from '../health-words';
import { useToday } from '../today';
import { DayPicker } from './day-picker';
import { fieldClasses } from './work-field';
import { WorkGlyph } from './work-glyph';

/** A dialog's 40px field, or the More filters panel's small one, each as the field it replaced was drawn. */
const SIZE = {
  dialog: fieldClasses,
  small:
    'h-small max-narrow:h-touch w-full min-w-0 rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-field px-2 text-control font-normal text-ink outline-none hover:border-field-edge-hover hover:border-b-field-edge-bottom focus:border-accent focus:bg-table-surface focus:shadow-input-focus',
} as const;

export const DayField = ({
  id,
  label,
  value,
  onChange,
  min,
  max,
  range,
  refusal,
  invalid = false,
  describedBy,
  empty,
  size = 'dialog',
  none,
}: {
  /** For the visible label's `htmlFor`: a press on the label opens the picker, as it focused the browser's field. */
  readonly id?: string;
  /** The field's name: its button's (with the day) and the picker's. */
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (day: string | null) => void;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly range?: { readonly from: string | null; readonly to: string | null };
  /** Why a day past `min` or `max` is refused, said in the picker. */
  readonly refusal?: string;
  readonly invalid?: boolean;
  readonly describedBy?: string | undefined;
  /** What the field says with no day; No date when left out. */
  readonly empty?: string;
  readonly size?: keyof typeof SIZE;
  /** The picker's No date where it means something else (`DayPicker`'s `noneWords`). */
  readonly none?: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const words = value === null ? (empty ?? t('projects.day.none')) : dayWithYear(locale, value);
  return (
    <DayPicker
      label={label}
      value={value}
      today={today}
      {...(min === undefined ? {} : { min })}
      {...(max === undefined ? {} : { max })}
      {...(range === undefined ? {} : { range })}
      {...(refusal === undefined ? {} : { refusal })}
      {...(none === undefined ? {} : { noneWords: none })}
      onChange={onChange}
      withinWindow
      trigger={
        <button
          type="button"
          data-day-field=""
          {...(id === undefined ? {} : { id })}
          aria-label={`${label}: ${words}`}
          aria-invalid={invalid || undefined}
          {...(describedBy === undefined ? {} : { 'aria-describedby': describedBy })}
          className={cn(
            SIZE[size],
            // Open, it stays drawn as the field being changed while the focus is in the month: its edge and inset are the
            // focus colour (`[data-day-field]` in index.css, as a focused text field's), its fill the focused field's.
            'flex items-center gap-2 text-left data-[state=open]:bg-table-surface',
          )}
        >
          <span
            className={cn(
              'min-w-0 flex-1 truncate tabular-nums',
              value === null && 'text-ink-tertiary',
            )}
          >
            {words}
          </span>
          <WorkGlyph name="calendar" size="sm" className="shrink-0 text-ink-tertiary" />
        </button>
      }
    />
  );
};
