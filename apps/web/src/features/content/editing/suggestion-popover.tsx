/**
 * The popover a text field's suggestions open in: who an `@` would reach, what a `/` would run, an emoji by its name (chat's
 * composer) and which item a `#` or a key would refer to (D-393, chat's composer and an item's description). A listbox with the
 * keys that drive it printed below; the field keeps focus and owns the keys, so the list draws the choices and reports a click
 * or a hover, and names its options so the field can point at the active one (`aria-controls`, `aria-activedescendant`).
 */
import { cn } from '../../../ui/cn';
import { keyHintsClasses } from '../../../ui/kbd';

export interface SuggestionPopoverProps {
  readonly id: string;
  readonly label: string;
  /** The keys that drive the list, as `Kbd`s in spans; none where nothing is said under it. */
  readonly hints?: React.ReactNode;
  readonly hintsClassName?: string;
  /** What the list is, above it: what was searched, or the sheet's Done on a phone. */
  readonly head?: React.ReactNode;
  /** Where and how wide it is drawn, when not above the field as wide as a dialog. */
  readonly className?: string;
  /** While its first answer is on its way. */
  readonly busy?: boolean;
  readonly children: React.ReactNode;
}

const PLACED = 'absolute bottom-full left-0 z-popover mb-2 w-full max-w-dialog';

export const SuggestionPopover = ({
  id,
  label,
  hints,
  hintsClassName,
  head,
  className,
  busy,
  children,
}: SuggestionPopoverProps): React.JSX.Element => (
  <div
    className={cn(
      'overflow-hidden rounded-popover border-hairline border-border-subtle bg-surface-100 shadow-float',
      className ?? PLACED,
    )}
    // Choosing with the mouse must not take focus from the field: typing goes on there.
    onMouseDown={(event) => {
      event.preventDefault();
    }}
  >
    {head}
    <div
      id={id}
      role="listbox"
      aria-label={label}
      aria-busy={busy === true ? true : undefined}
      className="max-h-palette-list overflow-y-auto p-1"
    >
      {children}
    </div>
    {hints !== undefined && <div className={cn(keyHintsClasses, hintsClassName)}>{hints}</div>}
  </div>
);
