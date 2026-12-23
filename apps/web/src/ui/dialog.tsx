/**
 * A dialog: the one place the product asks for a person's whole attention.
 *
 * `UX.md` §1 forbids a modal that hides the conversation — and that is about
 * *reading*; a form that has to be filled in (a new channel's name) or a list that
 * has to be read (the shortcuts) is the one thing on screen while it is open, and
 * Radix gives what that needs and what hand-written code forgets: focus moves in,
 * Tab stays in, Escape and a click outside close it, focus returns to whatever
 * opened it, and the rest of the page is hidden from a screen reader.
 *
 * **Title and description are required by the type.** A dialog with no accessible
 * name is announced as nothing; one with no description leaves a screen-reader
 * user to find out what it is for by exploring it. The scrim is `bg-scrim`, which
 * is translucent, so the conversation behind it is dimmed and still there.
 *
 * **Focus goes back to whatever opened it.** Radix returns focus to its own
 * `Dialog.Trigger`, and this dialog is controlled — the opener is somebody else's
 * button — so with no trigger Radix cancels the default return and has nowhere to
 * send focus: it lands on `<body>` and a keyboard user starts again from the top
 * of the page. (Found by the test below, not by reading.) The element that had
 * focus when the dialog opened is remembered and given focus again on close.
 *
 * Controlled (`open`/`onOpenChange`): who opens a dialog is the caller's business,
 * and a caller that owns the open state can also close it when a request succeeds.
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import { cn } from './cn';
import { IconButton } from './icon-button';
import { coversFoot } from './window-foot';

/** The scrim. The dialog sits inside it, a margin from the top and the bottom; a click beside the dialog closes it. */
// The backdrop fades; the dialog opens as the palette does, and both leave faster than they came (D-211).
const overlayClasses =
  'fixed inset-0 z-palette bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out';

/**
 * A dialog taller than the window scrolls within itself, under its own title: scrolled as a page, it lost the name of what
 * the person was in and the button that closes it (D-501). The dialog is its own scroller, so the keys that scroll work from its
 * first focus, which may be the dialog itself. What is in it keeps its height: a list in it is not squeezed to make room. The
 * scroll padding is the room a title of three lines takes, so what a key focuses is never brought to rest under it.
 */
const contentClasses =
  'relative mx-auto flex max-h-full flex-col gap-4 overflow-y-auto scroll-pt-30 bg-surface-100 text-ink scrollbar-thin *:shrink-0 outline-none data-[state=open]:animate-overlay-in data-[state=closed]:animate-pop-out';

/**
 * The title stays as the rest scrolls under it; the description goes with the rest, since a phone has no room for both. Once
 * something is under it (`data-scrolled`, on the dialog) a strip with a line closes it off: drawn over what scrolls, it takes no
 * room, so the title and the description stand as close as they did.
 */
const titleClasses =
  'sticky top-0 z-sticky -mb-4 min-w-0 bg-surface-100 pb-1 text-dialog-title text-ink wrap-anywhere after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-2 after:border-b-hairline after:border-border-subtle after:bg-surface-100 after:opacity-0 after:transition-opacity after:duration-hover after:ease-standard in-data-scrolled:after:opacity-100';

/**
 * The two widths (D-154). A dialog is 520px, a margin inside the window on a phone. A **wide** one —
 * a surface with tabs, such as a channel's details — is 760px, and below the narrow width it is a
 * sheet that fills the screen: a phone has no room for a card's margins around a whole surface.
 * Each size's classes are whole, never one overriding the other (`cn` does not merge them).
 *
 * The close button sits on the title's line, centred on it, its glyph's edge on the content's edge: the
 * title's 24px line starts at the padding, so a 32px button starts 4px above it and 8px out to the side.
 * On a narrow window the button is a finger tall (44px), and moves up and out by the difference.
 */
const sizeClasses = {
  default: {
    overlay: 'px-4 py-8',
    content:
      'max-w-dialog rounded-overlay border-hairline border-border-subtle px-6 pb-6 shadow-float',
    title: '-mx-6 pt-6 pr-14 pl-6',
    close: '-right-2 top-5 max-narrow:-right-3 max-narrow:top-3',
  },
  wide: {
    overlay: 'narrow:px-4 narrow:py-8',
    content:
      'max-w-dialog-lg px-6 pb-6 max-narrow:h-full max-narrow:px-4 max-narrow:pb-4 narrow:rounded-overlay narrow:border-hairline narrow:border-border-subtle narrow:shadow-float',
    title:
      '-mx-6 pt-6 pr-14 pl-6 max-narrow:-mx-4 max-narrow:pt-4 max-narrow:pr-12 max-narrow:pl-4',
    close: '-right-2 top-5 max-narrow:-right-3 max-narrow:top-1',
  },
} as const;

interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description: string;
  /** The close button's name, in the interface's language. */
  readonly closeLabel: string;
  readonly children: React.ReactNode;
  /** Buttons, right-aligned: the primary action last. */
  readonly footer?: React.ReactNode;
  /**
   * What takes the first focus: the first control (a form to fill in), or the dialog itself — one
   * to read before anything in it is changed, whose first field holds something already there (a
   * channel's name, D-123). Either way no text is ever selected on opening.
   */
  readonly focusFirst?: 'control' | 'dialog';
  /** `wide` for a surface with tabs (D-154); a dialog is the default width. */
  readonly size?: keyof typeof sizeClasses;
  /** Explicit return target when a menu opener moves, disappears or was never focused by the browser. */
  readonly returnFocus?: () => HTMLElement | null;
  /**
   * Once it is gone and the focus is back at its opener: when to open what this dialog hands on to. Opened any sooner, the
   * other dialog has its focus taken by this one's return, and what is typed there first is lost.
   */
  readonly onClosed?: () => void;
}

/**
 * Where focus goes back to when a dialog closes: what opened it — or, for an item of a menu, the
 * menu's own button. A menu item is gone by the time the dialog closes (the menu closed as it
 * opened the dialog), and focus sent to a node that is gone falls to the page (`expectFocusOn`
 * caught it, #506). Radix labels a menu by its trigger, so the button is found from the menu.
 */
export const openerOf = (active: Element | null): HTMLElement | null => {
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const trigger = active.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const button = trigger == null ? null : document.getElementById(trigger);
  // A submenu's button is an item of the menu over it, and goes with it: the button of that one, then.
  if (button !== null) return openerOf(button);
  return active.isConnected ? active : null;
};

/**
 * Gives the focus back once what opened over `active` closes; made as it opens, called as it closes. To `active` itself if it
 * still takes it (an item of a menu that stayed open, where the arrow keys go on), else to its opener. Says whether either did.
 */
export const focusHome = (active: Element | null): (() => boolean) => {
  const opener = openerOf(active);
  if (opener === null || !(active instanceof HTMLElement)) return () => false;
  return () =>
    [active, opener].some((home) => {
      // A menu on its way out is still drawn while it fades.
      if (home.closest('[role="menu"][data-state="closed"]') !== null) return false;
      // One that has gone, is hidden or inert ignores the call.
      home.focus();
      return home.contains(document.activeElement);
    });
};

/**
 * What Radix would focus first: the first control a Tab would reach, in the tree's order — never a
 * link, which Radix's first focus skips (`removeLinks` in its focus scope).
 */
export const firstControl = (root: HTMLElement): Element | null =>
  [...root.querySelectorAll(CONTROLS)].find(
    (element) => element instanceof HTMLElement && element.tabIndex >= 0 && !element.hidden,
  ) ?? null;

const CONTROLS =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not(a)';

/**
 * Brings what a Tab focuses out from above, below or under the title. The browser does it for a Tab of its own, but from the
 * last control round to the first the focus is Radix's, given with `preventScroll`: it would land out of sight, since Close,
 * the last, is in view wherever the dialog is scrolled. Asked for after a Tab alone: a press of the pointer must not move what
 * is under it, and a focus the window gives back must not undo a scroll. `:focus-visible` tells neither apart: a text field
 * has it for the pointer too.
 */
const keepFocusInSight = (dialog: HTMLElement, title: HTMLElement, focused: Element): void => {
  const { top, bottom } = focused.getBoundingClientRect();
  const inSight =
    top >= title.getBoundingClientRect().bottom && bottom <= dialog.getBoundingClientRect().bottom;
  if (!inSight) focused.scrollIntoView({ block: 'nearest' });
};

export const Dialog = ({
  open,
  onOpenChange,
  title,
  description,
  closeLabel,
  children,
  footer,
  focusFirst = 'control',
  size = 'default',
  returnFocus,
  onClosed,
}: DialogProps): React.JSX.Element => {
  const goHome = useRef<(() => boolean) | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** A Tab is down and the focus it moves has not come yet. */
  const tabbing = useRef(false);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={cn(overlayClasses, sizeClasses[size].overlay)}>
          <RadixDialog.Content
            ref={coversFoot}
            className={cn(contentClasses, sizeClasses[size].content)}
            onScroll={({ currentTarget }) => {
              currentTarget.toggleAttribute('data-scrolled', currentTarget.scrollTop > 0);
            }}
            // On the way down, before Radix's own handler moves the focus round.
            onKeyDownCapture={({ key }) => {
              tabbing.current = key === 'Tab';
            }}
            onKeyUpCapture={() => {
              tabbing.current = false;
            }}
            onPointerDownCapture={() => {
              tabbing.current = false;
            }}
            onFocus={({ currentTarget, target }) => {
              const byTab = tabbing.current;
              tabbing.current = false;
              if (!byTab) return;
              // A dialog opened from this one is its child to React, though not to the page; and Close is always in sight.
              if (target === currentTarget || !currentTarget.contains(target)) return;
              if (heading.current === null || close.current?.contains(target) === true) return;
              keepFocusInSight(currentTarget, heading.current, target);
            }}
            onOpenAutoFocus={(event) => {
              // Fired before Radix moves focus in, so the active element is still the opener.
              goHome.current = focusHome(document.activeElement);
              // A dialog with nothing to fill in (a list to read) would give its first focus to
              // the close button, whose tooltip then takes the first Escape (#623): the dialog
              // itself takes it instead, and Tab still reaches Close.
              const content = event.currentTarget;
              if (!(content instanceof HTMLElement)) return;
              const first = firstControl(content);
              if (focusFirst === 'dialog' || first === close.current) {
                event.preventDefault();
                content.focus();
              } else if (
                (first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) &&
                first.value !== '' &&
                // An email or a number field has no selection to set (it would throw).
                first.selectionStart !== null
              ) {
                // Radix selects the text of the field it focuses, so the first key typed would
                // replace what is there: the caret goes to its end instead.
                event.preventDefault();
                first.focus();
                first.setSelectionRange(first.value.length, first.value.length);
              }
            }}
            onCloseAutoFocus={(event) => {
              // Ours when we know where; Radix's own return otherwise, rather than nowhere.
              const asked = returnFocus?.();
              if (asked?.isConnected === true) {
                event.preventDefault();
                asked.focus();
              } else if (goHome.current?.() === true) event.preventDefault();
              onClosed?.();
            }}
          >
            {/* A word longer than the line (a title of emoji, a pasted address) breaks rather than widening the dialog. */}
            <RadixDialog.Title ref={heading} className={cn(titleClasses, sizeClasses[size].title)}>
              {title}
            </RadixDialog.Title>
            <RadixDialog.Description className="min-w-0 pr-8 text-body text-ink-muted wrap-anywhere">
              {description}
            </RadixDialog.Description>
            {children}
            {footer === undefined ? null : <div className="flex justify-end gap-2">{footer}</div>}
            {/* Last in the tree, first in the corner: Radix focuses the first focusable
            thing, and that should be the form, not a close button whose tooltip then
            takes the first Escape. Its place is a line of no height that stays at the top, over the title's. */}
            <div className="sticky top-0 z-overlay order-first -mb-4 h-0">
              <RadixDialog.Close asChild>
                <IconButton
                  ref={close}
                  label={closeLabel}
                  glyph="close"
                  className={cn('absolute', sizeClasses[size].close)}
                />
              </RadixDialog.Close>
            </div>
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
