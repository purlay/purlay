/**
 * The rows of the filter card's lists (D-542), in the menu's look: a check for a list that takes several values, and a choice for
 * one that takes one.
 */
import { WorkGlyph } from '../parts/work-glyph';
import { CheckMark } from '../parts/work-menu';

/** A row of a list: the menu's item (32px, 44 for a finger), its focus drawn inside it. */
const rowClasses =
  'flex h-control w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-surface-well focus-visible:-outline-offset-focus max-narrow:h-touch coarse:h-touch';

/** The list with the value taken off where it is held, put on at its end where it is not. */
export const toggled = <Value,>(values: readonly Value[], value: Value): Value[] =>
  values.includes(value) ? values.filter((each) => each !== value) : [...values, value];

interface RowProps {
  readonly checked: boolean;
  /**
   * A mark's slot (a status's glyph, an option's dot, a face), kept even where the mark draws nothing, so the names line up
   * whether a row has a mark or none.
   */
  readonly mark?: React.ReactNode;
  /** What it means today, at the row's end: a range's days. */
  readonly hint?: string | undefined;
  readonly children: React.ReactNode;
}

const Slot = ({ mark }: Pick<RowProps, 'mark'>): React.JSX.Element | null =>
  mark === undefined ? null : (
    <span aria-hidden="true" className="inline-flex min-w-5 shrink-0 items-center justify-center">
      {mark}
    </span>
  );

const Hint = ({ hint }: Pick<RowProps, 'hint'>): React.JSX.Element | null =>
  hint === undefined ? null : (
    <span className="shrink-0 text-meta-loose text-ink-tertiary tabular-nums">{hint}</span>
  );

export const Check = ({
  checked,
  onToggle,
  mark,
  hint,
  children,
}: RowProps & { readonly onToggle: () => void }): React.JSX.Element => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    data-filter-choice=""
    onClick={onToggle}
    className={rowClasses}
  >
    <CheckMark checked={checked} />
    <Slot mark={mark} />
    {children}
    <Hint hint={hint} />
  </button>
);

/** One of several. */
export const Choice = ({
  checked,
  onChoose,
  mark,
  hint,
  children,
}: RowProps & { readonly onChoose: () => void }): React.JSX.Element => (
  <button
    type="button"
    role="radio"
    aria-checked={checked}
    data-filter-choice=""
    onClick={onChoose}
    className={rowClasses}
  >
    <Slot mark={mark} />
    {children}
    <Hint hint={hint} />
    {checked ? <WorkGlyph name="check" className="text-accent-text" /> : null}
  </button>
);
