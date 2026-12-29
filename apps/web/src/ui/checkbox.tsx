/**
 * The check box and the radio button, drawn in the product's tokens (D-182).
 *
 * Each is the browser's own `<input>` — so the keyboard, the wrapping label, the form and the screen
 * reader are the platform's — made `appearance-none` and drawn by hand: a native one is a light box
 * whatever the theme, a different size in each browser, and sits off the baseline of the words beside it.
 * The tick and the dot are drawn after the input and shown by `peer-checked`, so what is on the screen
 * is the input's own state and cannot disagree with it.
 *
 * The edge is `check-edge`, Projects' own for a tick's box, which the contrast gate holds to 3:1; the
 * keyboard ring is the global one, on the box with no gap (`index.css`). Checked, the box is
 * filled with the accent, so its ring takes the ink that shows on a fill (`work-on-fill`): blue on blue was not seen.
 *
 * A choice drawn as a whole card (a tile) is the one radio that draws nothing of its own: `TileRadio` is the input
 * alone, unseen, and the label around it is its drawing, chosen and focused by `:has(input:checked)` and
 * `:has(input:focus-visible)`. It is still the browser's radio, so the group's arrow keys and its name are the platform's.
 */
import { Icon } from '../components/icon';
import { cn } from './cn';

type InputProps = Omit<React.ComponentPropsWithRef<'input'>, 'type' | 'children'>;

const boxClasses =
  'peer absolute inset-0 m-0 size-full cursor-pointer appearance-none border-hairline border-check-edge bg-surface-100 transition-colors duration-hover ease-standard checked:work-on-fill checked:border-accent checked:bg-accent not-checked:not-disabled:hover:bg-surface-200 disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-200';

export const Checkbox = ({ className, ...rest }: InputProps): React.JSX.Element => (
  <span className="relative mt-1 inline-flex size-icon-md shrink-0">
    <input {...rest} type="checkbox" className={cn(boxClasses, 'rounded-sm', className)} />
    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-on-accent opacity-0 peer-checked:opacity-100">
      <Icon name="confirm" size="sm" />
    </span>
  </span>
);

/**
 * The check box's drawing alone, on a row that is itself the button and says with `aria-pressed` that it is chosen (a list
 * people are picked from): the eye reads a choice of many, the keyboard and a screen reader have the one control.
 */
export const CheckMark = ({
  checked,
  disabled = false,
}: {
  readonly checked: boolean;
  readonly disabled?: boolean;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(
      'inline-flex size-icon-md shrink-0 items-center justify-center rounded-sm border-hairline',
      checked
        ? 'border-accent bg-accent text-on-accent'
        : disabled
          ? 'border-border-subtle bg-surface-200'
          : 'border-check-edge bg-surface-100',
    )}
  >
    {checked && <Icon name="confirm" size="sm" />}
  </span>
);

export const Radio = ({ className, ...rest }: InputProps): React.JSX.Element => (
  <span className="relative mt-1 inline-flex size-icon-md shrink-0">
    <input {...rest} type="radio" className={cn(boxClasses, 'rounded-pill', className)} />
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 m-auto size-icon-sm scale-0 rounded-pill bg-on-accent mark-forced transition-transform duration-hover ease-standard peer-checked:scale-50"
    />
  </span>
);

/** A radio whose label is drawn as a card (a tile): the input alone, unseen and out of the pointer's way (D-182). */
export const TileRadio = ({ className, ...rest }: InputProps): React.JSX.Element => (
  <input
    {...rest}
    type="radio"
    className={cn('pointer-events-none absolute m-0 opacity-0', className)}
  />
);
