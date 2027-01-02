/**
 * The button — one height, five meanings.
 *
 * A control is `h-control` tall (`UX.md` §1: density), a `radius-md` corner with a
 * hairline edge, and says what it does in the `label` text style. The variant is
 * the *meaning*, not a colour:
 *
 * - `primary` — the one thing the screen is for. Accent is spent here and on
 *   links and the active row, nowhere else, so it still means "this".
 * - `secondary` — the default: an action that is not the point.
 * - `ghost` — in a toolbar or a row, where an edge on every control would be noise.
 * - `danger` — destructive and not undoable, filled so it cannot be mistaken.
 * - `dangerQuiet` — a destructive action *offered*, not yet taken (Leave, Archive): the danger ink
 *   on a pale danger wash, filling solid on hover, so it reads as a warning and answers the pointer; the step that takes it asks first and is `danger`.
 *
 * `disabled` looks the same for all five on purpose: the variant says what a
 * control would do, and a control that cannot do it says nothing. The edge stays
 * (`border-border-subtle`), so a disabled control is still a control and still
 * readable (`ink-muted` on `surface-200` is in the contrast table). It does not answer the pointer: `not-focus-visible:hover:`
 * outranks `disabled:`, so a filled variant's hover and press say `not-disabled:not-data-waiting:` themselves (it holds on a
 * link, `enabled:` does not).
 *
 * Pressed (`active:`) is one step firmer than hover, inside the palette: a neutral fill goes from
 * `surface-200` to `border-subtle` (darker in the light theme, lighter in the dark ones), and a coloured
 * fill darkens a step more. A press that looked like a hover gave no answer under a finger.
 *
 * `waiting` is unavailable while a read or a request is out: it looks as disabled does, but is `aria-disabled` and refuses
 * the press, never `disabled`, which would drop the keyboard's focus (D-380, D-434). It outranks `disabled`. `busy` is the
 * wait for this button's own work: the same, and says so to assistive technology. The label does not change — a button that
 * rewrites itself to "Sending…" moves everything beside it.
 */
import { Icon, type GlyphName } from '../components/icon';
import { cn } from './cn';

/** A control's height (D-151); on a narrow window, the touch height. */
const heightClasses = 'h-control max-narrow:h-touch';

const baseClasses =
  'inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border-hairline px-4 text-label transition-colors duration-hover ease-standard disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-200 disabled:text-ink-muted data-waiting:cursor-not-allowed data-waiting:border-border-subtle data-waiting:bg-surface-200 data-waiting:text-ink-muted';

const variantClasses = {
  // The product's one primary fill, as Projects draws it. A filled button's ring sits on it in the ink that shows on a fill
  // (`work-on-fill`): the blue ring beside the blue fill was not told from it. While it shows, the fill stays at rest, where it is 3:1.
  // Its shadow is the fill's own inner edge, so a disabled one, which has no fill, takes a secondary's.
  primary:
    'work-on-fill border-transparent bg-primary text-on-accent shadow-primary disabled:shadow-card data-waiting:shadow-card not-disabled:not-data-waiting:not-focus-visible:hover:bg-primary-hover not-disabled:not-data-waiting:not-focus-visible:active:bg-primary-press',
  secondary:
    'border-border-default bg-surface-100 text-ink shadow-card hover:bg-surface-200 active:bg-border-subtle not-disabled:not-data-waiting:active:shadow-none',
  ghost:
    'border-transparent text-ink-muted hover:bg-surface-200 hover:text-ink active:bg-border-subtle active:text-ink',
  danger:
    'work-on-fill border-transparent bg-danger-fill text-on-accent not-disabled:not-data-waiting:not-focus-visible:hover:bg-danger-fill-hover not-disabled:not-data-waiting:not-focus-visible:active:brightness-90',
  dangerQuiet:
    'border-transparent bg-danger-subtle text-danger-text hover:bg-danger hover:text-on-status active:bg-danger active:text-on-status not-disabled:not-data-waiting:active:brightness-90',
} as const;

export type ButtonVariant = keyof typeof variantClasses;

/** The look of a button on something that is not a `<button>` — a link that is the page's next step. */
export const buttonStyle = (variant: ButtonVariant): string =>
  cn(baseClasses, heightClasses, variantClasses[variant]);

/**
 * The block a button will take while what holds it is loading: the button's own box around its own label, unseen, so
 * it is as wide and as tall as the button will be. Nothing to press, and nothing read.
 */
export const ButtonStandIn = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(baseClasses, heightClasses, 'border-transparent bg-surface-200')}
  >
    <span className="invisible">{children}</span>
  </span>
);

export interface ButtonProps extends Omit<React.ComponentPropsWithRef<'button'>, 'children'> {
  readonly variant?: ButtonVariant;
  /** A glyph before the label. Decorative: the label says what the button does. */
  readonly glyph?: GlyphName;
  readonly busy?: boolean;
  readonly waiting?: boolean;
  readonly children: React.ReactNode;
}

export const Button = ({
  variant = 'secondary',
  glyph,
  busy = false,
  waiting = false,
  type = 'button',
  disabled,
  className,
  onClick,
  children,
  ...rest
}: ButtonProps): React.JSX.Element => {
  const refuses = busy || waiting;
  return (
    <button
      {...rest}
      type={type}
      disabled={!refuses && disabled}
      aria-disabled={refuses || rest['aria-disabled']}
      aria-busy={busy || undefined}
      data-waiting={refuses ? '' : undefined}
      onClick={(event) => {
        // Refused as a disabled button would: no handler, and no form sent by it or by Enter in a field.
        if (refuses) event.preventDefault();
        else onClick?.(event);
      }}
      className={cn(baseClasses, heightClasses, variantClasses[variant], className)}
    >
      {glyph === undefined ? null : <Icon name={glyph} size="sm" />}
      {children}
    </button>
  );
};
