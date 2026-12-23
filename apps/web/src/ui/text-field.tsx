/**
 * A labelled text input, with its hint and its error wired to it.
 *
 * What goes wrong in a hand-built form field is silent: the label is not
 * associated (`htmlFor` points nowhere), the error is shown but not announced, or
 * the hint is read before the label. Here the label is a real `<label>`, the hint
 * and the error are both in `aria-describedby`, an error sets `aria-invalid`, and
 * the error is `role="alert"` so it is spoken when it appears — and it is text
 * with an icon, never only a red border (`UX.md` §9: never colour alone).
 *
 * The id is `useId`, so two fields on one page never share one.
 */
import { useId } from 'react';
import { Icon } from '../components/icon';
import { cn } from './cn';

/** A list longer than this gets a field to find in it; a shorter one is read at a glance. */
export const FINDABLE_FROM = 8;

// Disabled as a disabled button is: the quiet edge and the sunk ground, so it still reads as a field.
const inputClasses =
  'h-control max-narrow:h-touch w-full rounded-md border-hairline bg-surface-100 px-3 text-body text-ink placeholder:text-ink-placeholder disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-200 disabled:text-ink-muted max-narrow:text-title max-narrow:font-normal';

export interface TextFieldProps extends Omit<
  React.ComponentPropsWithRef<'input'>,
  'id' | 'aria-invalid' | 'aria-describedby'
> {
  readonly label: string;
  readonly hint?: string;
  /** Present only when the value is wrong; its presence is what marks the field invalid. */
  readonly error?: string;
  /**
   * Marked wrong with no message of its own: a sentence elsewhere says what is wrong with it (a failed
   * try names the field it concerns), so the field is outlined, announced as invalid, and says no more.
   */
  readonly invalid?: boolean;
  /** The id of a sentence elsewhere that is read with the field, beside its own hint and error. */
  readonly describedBy?: string;
  /** A link drawn at the end of the label's row. It follows the field in the document, so Tab reaches the field first. */
  readonly labelEnd?: React.ReactNode;
  /** A control inside the field's own edge, at its end (Show password). */
  readonly trailing?: React.ReactNode;
}

export const TextField = ({
  label,
  hint,
  error,
  invalid = false,
  describedBy: elsewhere,
  labelEnd,
  trailing,
  className,
  ...rest
}: TextFieldProps): React.JSX.Element => {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const wrong = error !== undefined || invalid;
  const describedBy = [
    elsewhere ?? null,
    hint === undefined ? null : hintId,
    error === undefined ? null : errorId,
  ]
    .filter((value) => value !== null)
    .join(' ');
  const input = (
    <input
      {...rest}
      id={id}
      aria-invalid={wrong ? true : undefined}
      aria-describedby={describedBy === '' ? undefined : describedBy}
      className={cn(
        inputClasses,
        wrong ? 'border-danger' : 'border-field-edge border-b-field-edge-bottom',
        trailing !== undefined && 'pr-11',
        className,
      )}
    />
  );
  return (
    <div className={labelEnd === undefined ? 'flex flex-col gap-1' : 'label-end gap-1'}>
      <label htmlFor={id} className="text-label text-ink">
        {label}
      </label>
      {trailing === undefined ? (
        input
      ) : (
        <div className="relative">
          {input}
          <div className="absolute inset-y-0 right-1 flex items-center max-phone:right-0">
            {trailing}
          </div>
        </div>
      )}
      {labelEnd}
      {hint === undefined ? null : (
        <p id={hintId} className="text-caption text-ink-muted">
          {hint}
        </p>
      )}
      {error === undefined ? null : (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1 text-caption text-danger-text"
        >
          <Icon name="failed" size="sm" />
          {error}
        </p>
      )}
    </div>
  );
};
