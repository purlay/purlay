/**
 * The approved design's form fields (spec §1.2, §3, 2026-11-30; polish v5.2): a field 40px high, on a phone a finger's 44, with a
 * fill tone and an edge that firms under the pointer (`field-edge`, chat's fields' too, D-400), white with its own edge turned the
 * accent and a pixel thicker when focused, a red edge when invalid; its label 13/500 in the main ink above it; what is wrong said
 * under it in red with an alert glyph.
 */
import { forwardRef } from 'react';
import { cn } from '../../../ui/cn';
import { WorkGlyph } from './work-glyph';

export const fieldLabelClasses = 'mt-5 mb-2 block text-control font-medium text-ink';

/** How a field looks at any size: its fill, its edge and how they answer the pointer, the focus and a wrong value. */
const FIELD_LOOK =
  'w-full border-hairline border-field-edge border-b-field-edge-bottom bg-field text-row text-ink transition duration-hover ease-standard placeholder:text-ink-tertiary hover:border-field-edge-hover hover:border-b-field-edge-bottom focus:border-accent focus:bg-table-surface focus:shadow-input-focus focus:outline-none focus-within:bg-table-surface aria-[invalid=true]:border-pill-red-dot';

/** A dialog's field of one line, and what is drawn as one (a day, a person): a finger's 44 on a phone. */
export const fieldClasses = cn('h-input rounded-row px-3 max-phone:h-touch', FIELD_LOOK);

/** A dialog's field of several lines, which grows with its text; its padding is the caller's. */
export const areaClasses = cn(
  'field-sizing-content h-auto min-h-20 resize-none rounded-row px-3',
  FIELD_LOOK,
);

/** A small dialog's field (addendum Q6): as tall as the dialog's primary, 36, its corners a control's. */
export const compactFieldClasses = cn('h-primary rounded-md px-3', FIELD_LOOK);

/** A popover's field (a List cell's estimate, D-448): a control's height in a 200px card, its padding a control's too. */
export const popoverFieldClasses = cn('h-control rounded-md px-2', FIELD_LOOK);

/**
 * A toolbar's search: a field like every other in Projects (D-400), its fill and its soft edge at a toolbar's height, white
 * with the accent edge when focused; the fill keeps it a field beside the white buttons. A search glyph sits in its left padding.
 */
export const toolbarSearchClasses =
  'h-control w-search rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-field pr-3 pl-8 text-control font-normal text-ink transition duration-hover ease-standard placeholder:text-ink-tertiary hover:border-field-edge-hover hover:border-b-field-edge-bottom focus:border-accent focus:bg-table-surface focus:shadow-field-focus focus:outline-none max-phone:h-touch max-phone:w-full';

/** What is wrong with a field, under it: an alert glyph and the words, in red. */
export const FieldError = ({
  id,
  children,
}: {
  readonly id?: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div
    {...(id === undefined ? {} : { id })}
    role="alert"
    className="mt-2 flex items-center gap-1 text-meta text-pill-red-ink"
  >
    <WorkGlyph name="alert" size="sm" />
    {children}
  </div>
);

/** The `ref` of what says why a long form was not saved: it comes into sight, and is not pressed past. */
export const intoSight = (reason: HTMLElement | null): void => {
  reason?.scrollIntoView({ block: 'center' });
};

export const WorkInput = forwardRef<
  HTMLInputElement,
  React.ComponentPropsWithoutRef<'input'> & { readonly invalid?: boolean }
>(({ className, invalid = false, ...rest }, ref) => (
  <input
    {...rest}
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(fieldClasses, className)}
  />
));
WorkInput.displayName = 'WorkInput';
