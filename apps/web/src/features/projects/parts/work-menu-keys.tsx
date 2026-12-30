/**
 * The keys a Projects menu draws (`work-menu.tsx`): at the end of an item, and beside a List cell's choice. Out of the item's
 * name, so an item is named by its words and not its key too.
 */
import { cn } from '../../../ui/cn';
import { isTouchOnly } from '../../../ui/touch-only';

/**
 * The cap of both kinds of key a menu draws, and the one place they are left out: a device that is only touch has no keyboard
 * to press one on. The key itself still works, and what is said of it (`aria-keyshortcuts`) stays.
 */
const KeyCap = ({
  id,
  className,
  children,
}: {
  readonly id?: string | undefined;
  readonly className: string;
  readonly children: React.ReactNode;
}): React.JSX.Element | null =>
  isTouchOnly() ? null : (
    <span
      id={id}
      aria-hidden="true"
      className={cn(
        'inline-grid h-kbd min-w-kbd place-items-center rounded-check px-1 text-door text-ink-tertiary',
        className,
      )}
    >
      {children}
    </span>
  );

/**
 * A key at the end of an item, as the design draws its kbd, on the kbd's 20px (`size-kbd`, D-387 step 5): a well, 11px words.
 * A choice's count is drawn the same, with an `id` for the item to be described by.
 */
export const MenuKey = ({
  id,
  children,
}: {
  readonly id?: string | undefined;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <KeyCap id={id} className="ml-auto bg-surface-well">
    {children}
  </KeyCap>
);

/** A List cell's key: a keycap, its hairline edge on the card and no fill, the edge forced colours keep (D-458). */
export const CellKey = ({ children }: { readonly children: string }): React.JSX.Element => (
  <KeyCap className="border-hairline border-table-divider">{children}</KeyCap>
);
