/**
 * How a toast looks and where it stands, for both stacks, the shell's (`toast.tsx`) and Projects' (`parts/work-toast`): the dark
 * strip in the page's middle, its lead, and its two kinds of button (D-541, which left the corner of D-322). What each stack says, and for how long, is its own.
 */
import { cn } from './cn';

/**
 * The page's middle, filled upwards from `--toasts-foot` (`--toasts-foot-narrow` on a narrow window), which each stack sets to
 * the height of what stands at the window's foot (D-490).
 */
export const TOAST_STACK_CLASSES =
  'pointer-events-none fixed toasts-over-page top-2 bottom-(--toasts-foot) toasts-layer mx-auto flex max-w-toast-wide flex-col items-center justify-end-safe gap-2 max-narrow:bottom-(--toasts-foot-narrow)';

/** Its stack lets every press through: a toast that takes them says so itself (`pointer-events-auto`). */
export const TOAST_CLASSES =
  'work-type work-inverse work-surface flex w-full items-start gap-2 rounded-popover card-edge-forced bg-toast-bg py-3 pr-3 pl-3-5 text-note text-toast-ink shadow-float';

/** The glyph or face a toast starts with; an error's is red. */
export const ToastLead = ({
  error,
  children,
}: {
  readonly error: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(
      'mt-hair inline-flex shrink-0',
      error ? 'text-toast-danger' : 'text-toast-ink-muted',
    )}
  >
    {children}
  </span>
);

/** 20 tall as words; the press it takes is 32 (polish v5.2: no target under 24), and on a narrow window 44 by 44 at least. */
export const ToastAction = ({
  className,
  ...button
}: React.ComponentProps<'button'>): React.JSX.Element => (
  <button
    type="button"
    className={cn(
      'relative h-5 shrink-0 rounded-check px-1 text-control font-semibold text-toast-action after:absolute after:-inset-x-1 after:top-1/2 after:h-control after:-translate-y-1/2 hover:underline max-narrow:after:inset-x-auto max-narrow:after:left-1/2 max-narrow:after:h-touch max-narrow:after:w-full max-narrow:after:min-w-touch max-narrow:after:-translate-x-1/2',
      className,
    )}
    {...button}
  />
);

/**
 * The way to put a toast away. 20 square as the action's words are tall; the press it takes is 32, a finger's 44 on a narrow window, and
 * stands clear of the action's, or a tap at the action's edge would close what it offers.
 */
export const ToastClose = ({
  label,
  describedBy,
  onClose,
  children,
}: {
  readonly label: string;
  readonly describedBy?: string | undefined;
  readonly onClose: () => void;
  /** Its glyph. */
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <button
    type="button"
    aria-label={label}
    aria-describedby={describedBy}
    className="relative ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded-check text-toast-ink-muted after:absolute after:top-1/2 after:left-1/2 after:size-control after:-translate-1/2 hover:text-toast-ink max-narrow:ml-2 max-narrow:after:size-touch"
    onClick={onClose}
  >
    {children}
  </button>
);
