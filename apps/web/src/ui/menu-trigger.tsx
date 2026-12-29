/**
 * **The button every menu opens from** (#2747). Radix opens a menu at the press; under a finger the click of the same tap
 * then falls on whatever the menu draws beneath it, and chooses it unasked. So for a finger or a pen the menu opens on the
 * click instead, where a scroll (no click) and a held finger open nothing. The mouse and the keyboard are Radix's own.
 *
 * A button declines a tap by preventing its click's default: a status pill while a phone's rows are being chosen (D-415).
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useRef } from 'react';
import { LONG_PRESS_MS } from './long-press';
import { Tooltip } from './tooltip';

type MenuTriggerProps = Omit<React.ComponentProps<typeof RadixMenu.Trigger>, 'asChild'> & {
  /** Whether its menu is open, and what opens and closes it: the same as its `Root` is given. */
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Its tip, said under it; none without one. */
  readonly tip?: string | undefined;
};

/** `children` is the button itself, which Radix gives the menu's ARIA to. */
export const MenuTrigger = ({
  open,
  onOpenChange,
  tip,
  onPointerDown,
  onPointerCancel,
  onClick,
  ...props
}: MenuTriggerProps): React.JSX.Element => {
  // When a finger or a pen went down on it, until its click or the browser taking the press for a scroll.
  const tapStarted = useRef<number | null>(null);
  const trigger = (
    <RadixMenu.Trigger
      {...props}
      asChild
      onPointerDown={(event) => {
        onPointerDown?.(event);
        const tap = event.pointerType === 'touch' || event.pointerType === 'pen';
        tapStarted.current = tap && !event.defaultPrevented ? event.timeStamp : null;
        // Radix opens at the press unless its default is prevented. The click still comes.
        if (tap) event.preventDefault();
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        tapStarted.current = null;
      }}
      onClick={(event) => {
        onClick?.(event);
        const started = tapStarted.current;
        tapStarted.current = null;
        if (started === null || event.defaultPrevented) return;
        if (event.timeStamp - started >= LONG_PRESS_MS) return;
        onOpenChange(!open);
      }}
    />
  );
  return tip === undefined ? (
    trigger
  ) : (
    <Tooltip look="slip" side="bottom" content={tip}>
      {trigger}
    </Tooltip>
  );
};
