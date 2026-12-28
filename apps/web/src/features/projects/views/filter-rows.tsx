/**
 * More filters' rows and sections (addendum A2), shared by the List's own facts (`more-filters-panel.tsx`) and the project's
 * fields (`field-filter-sections.tsx`): a check row in the menu's look, and a section with its label and the line above it.
 */
import { cn } from '../../../ui/cn';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { CheckMark, workMenuLabelClasses, workMenuSeparatorClasses } from '../parts/work-menu';

/** A row of the popover: the menu's item (32px, 44 for a finger), its focus drawn inside it. */
export const rowClasses =
  'flex h-control w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus max-narrow:h-touch coarse:h-touch';

/** The list with the value taken off where it is held, put on at its end where it is not. */
export const toggled = <Value,>(values: readonly Value[] | undefined, value: Value): Value[] => {
  const was = values ?? [];
  return was.includes(value) ? was.filter((each) => each !== value) : [...was, value];
};

/**
 * A choice: its box, then, where given, a mark's slot (a status's glyph, an option's dot, a face), kept even where the mark is
 * `null` so the names of a section line up whether a row has a mark or none (the approved prototype).
 */
export const Check = ({
  checked,
  onToggle,
  mark,
  children,
}: {
  readonly checked: boolean;
  readonly onToggle: () => void;
  readonly mark?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    data-filter-choice=""
    onClick={onToggle}
    className={rowClasses}
  >
    <CheckMark checked={checked} />
    {mark === undefined ? null : (
      <span aria-hidden="true" className="inline-flex min-w-4 shrink-0 items-center justify-center">
        {mark}
      </span>
    )}
    {children}
  </button>
);

export const Section = ({
  label,
  first,
  glyph,
  children,
}: {
  readonly label: string;
  readonly first: boolean;
  /** A field's kind, before its name: the mark its column head wears (D-457). */
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div role="group" aria-label={label} data-filter-section="">
    {first ? null : <div aria-hidden="true" className={workMenuSeparatorClasses} />}
    <div
      aria-hidden="true"
      className={cn(workMenuLabelClasses, glyph === undefined ? '' : 'flex items-center gap-1-5')}
    >
      {glyph === undefined ? null : <WorkGlyph name={glyph} size="xs" />}
      {label}
    </div>
    {children}
  </div>
);
