/**
 * A tooltip — the name of an icon, or a timestamp's full form.
 *
 * Radix does the part hand-written code gets wrong silently: it opens on focus as
 * well as hover, closes on Escape, stays open while the pointer is over it (so
 * the content can be read and selected), and wires `aria-describedby`. What this
 * adds is the look, and one provider's worth of timing for the whole app.
 *
 * **A tooltip is never the only place something is said.** An icon button carries
 * its name in `aria-label` too; the tooltip is for sighted people, who cannot
 * read a label that is not drawn.
 */
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from './cn';
import { Kbd } from './kbd';

/** Long enough that moving across a toolbar does not light every tip; short enough to feel answered. */
export const OPEN_DELAY_MS = 400;
/** Once one tip is open, the next one right beside it opens at once. */
const SKIP_DELAY_MS = 300;

// A tip's states are delayed-open and instant-open, then closed: it pops in whichever way it opened (D-211).
const contentClasses =
  'z-popover flex items-center gap-2 rounded-row border-hairline border-border-subtle bg-surface-100 px-2 py-1 text-label text-ink shadow-float animate-pop-in data-[state=closed]:animate-pop-out';

export const TooltipProvider = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixTooltip.Provider delayDuration={OPEN_DELAY_MS} skipDelayDuration={SKIP_DELAY_MS}>
    {children}
  </RadixTooltip.Provider>
);

/** A trigger whose menu is open: a tip over it would cover the menu's first items, and say what is already open. */
const opensAMenu = (trigger: HTMLElement): boolean =>
  trigger.getAttribute('aria-expanded') === 'true' || trigger.dataset['state'] === 'open';

/**
 * A trigger behind an open dialog: focus comes back to it for a moment as the menu that opened the dialog
 * closes, and a tip opened then is the newest layer, so it took the dialog's Escape.
 */
const behindADialog = (trigger: HTMLElement): boolean =>
  Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some(
    (dialog) => !dialog.contains(trigger),
  );

/**
 * Focus the keyboard did not bring — a screen placing it (a drawer opened by a tap focuses its first control), or a touch — is
 * not asking what the control is: a tip opened then stayed over the content beside it, and named a key on a phone. The
 * browser's own `:focus-visible` tells the two apart; the pointer resting on the trigger still opens the tip.
 */
const quietFocus = (trigger: HTMLElement): boolean =>
  document.activeElement === trigger &&
  !trigger.matches(':focus-visible') &&
  !trigger.matches(':hover');

const mayOpen = (trigger: HTMLElement | null): boolean =>
  trigger !== null && !opensAMenu(trigger) && !behindADialog(trigger) && !quietFocus(trigger);

/**
 * A tip the keyboard opened, over a control in a popover or menu, is not asked to close by itself: the Escape meant for that layer is
 * meant for the tip too (#1874). One the pointer is holding open, one on the page and one in a window keep their own.
 */
const passesEscapeOn = (trigger: HTMLElement): boolean =>
  document.activeElement === trigger &&
  !trigger.matches(':hover') &&
  trigger.closest('[data-radix-popper-content-wrapper]') !== null;

interface TooltipProps {
  readonly content: string;
  /** The key that does the same thing, if there is one. */
  readonly shortcut?: string;
  /** The one element the tip describes; it must be focusable. */
  readonly children: React.ReactElement;
  /** Where the tip opens; beside a control on the window's edge, it opens inward. */
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  /**
   * The Projects product's tip (approved design, 2026-11-30): a dark slip, 12px words, below its trigger. Chat keeps its
   * raised card.
   */
  readonly look?: 'card' | 'slip';
  /**
   * The layer it opens in: over the page, or over a Projects dialog, whose scrim sits above the page's popovers; a tip of a
   * control inside such a dialog would otherwise open under it, unseen.
   */
  readonly layer?: 'page' | 'dialog';
  /** How far in from the edge of a surface as dark as the slip (a toast) the control stands, in px: the tip opens clear of it. */
  readonly within?: number;
  /** No tip opens: where it could only lie over a neighbouring control (#2772). The trigger keeps its own name. */
  readonly muted?: boolean;
}

export const slipClasses =
  'work-type z-popover flex max-w-tip items-center gap-1 rounded-chip card-edge-forced bg-toast-bg px-2 py-1 text-fine text-toast-ink animate-pop-in data-[state=closed]:animate-pop-out';

export const Tooltip = ({
  content,
  shortcut,
  children,
  side = 'top',
  look = 'card',
  layer = 'page',
  within = 0,
  muted = false,
}: TooltipProps): React.JSX.Element => {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Taken off the page at once, leaving nothing to fade: while it fades it is still the newest layer, and takes the key.
  const [gone, setGone] = useState(false);
  const passEscapeOn = (): void => {
    const at = trigger.current;
    if (at === null || !passesEscapeOn(at)) return;
    flushSync(() => {
      setGone(true);
      setOpen(false);
    });
    // Said again once the layer under has become the newest, which it learns in an effect of the tip's leaving.
    setTimeout(() => {
      at.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
  };
  return (
    <RadixTooltip.Root
      open={open && !muted}
      onOpenChange={(next) => {
        if (next) setGone(false);
        setOpen(next && !muted && mayOpen(trigger.current));
      }}
    >
      <RadixTooltip.Trigger
        ref={trigger}
        asChild
        // A press closes the tip, as Radix's own close would, but whatever the trigger did with it: a menu's
        // trigger cancels the press it opens on, Radix then skips its close, and the tip stayed over the menu.
        onPointerDown={() => {
          setOpen(false);
        }}
      >
        {children}
      </RadixTooltip.Trigger>
      {gone ? null : (
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            className={cn(
              look === 'slip' ? slipClasses : contentClasses,
              layer === 'dialog' && 'z-toast',
            )}
            side={side}
            sideOffset={within + (look === 'slip' ? (side === 'right' ? 8 : 6) : 4)}
            collisionPadding={8}
            onEscapeKeyDown={passEscapeOn}
          >
            {content}
            {shortcut === undefined ? null : look === 'slip' ? (
              <span className="text-toast-ink-muted">{shortcut}</span>
            ) : (
              <Kbd>{shortcut}</Kbd>
            )}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      )}
    </RadixTooltip.Root>
  );
};
