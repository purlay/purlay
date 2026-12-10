/**
 * The approved design's menu (spec §5, 2026-11-30) for the Projects screens: a raised card at least 200px wide, radius 12,
 * 4px inside, a floating shadow with a hairline; 32px items with a 16px glyph in the tertiary ink, a key at the end or a
 * check on the chosen one; a small label over a group; a danger item in red. It grows from its trigger in 150ms and leaves
 * in 100ms (the shared pop motion, none under reduced motion). Chat keeps `ui/menu`.
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useContext } from 'react';
import { cn } from '../../../ui/cn';
import { InWorkDialog } from './work-button';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

const MENU_CARD =
  'work-type work-surface min-w-menu rounded-xl bg-table-surface p-1 text-ink shadow-float-edge data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';

/** The menu's card, for a picker drawn as the menu is (`person-picker.tsx`), over the page. */
export const workMenuContentClasses = cn('z-popover', MENU_CARD);

/**
 * The layer a popover opens in: over the page, or inside a Projects dialog over its scrim (`z-palette`), as the dialog's tips
 * do; a popover under the scrim is drawn but cannot be pressed (the New item dialog's pickers were).
 */
export const useWorkPopoverLayer = (): 'z-popover' | 'z-toast' =>
  useContext(InWorkDialog) ? 'z-toast' : 'z-popover';

/** The menu's card in the layer it opens in: the menu's own and every picker drawn as it is. */
export const useWorkMenuContentClasses = (): string => cn(useWorkPopoverLayer(), MENU_CARD);

/**
 * A 32px row of the menu, for a picker's options. No outline of its own: an item reached by the keyboard takes the shared one,
 * 2px inside it (`index.css`, focus v5.1), since the hover tint alone barely shows on the card; after a pointer it draws none.
 */
export const workMenuItemClasses =
  'flex h-control w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-control font-normal data-[highlighted]:bg-table-hover data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-faint max-narrow:h-touch';

/** A key at the end of an item, as the design draws its kbd, on the kbd's 20px (`size-kbd`, D-387 step 5): a well, 11px words. */
const MenuKey = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <span className="ml-auto inline-grid h-kbd min-w-kbd place-items-center rounded-check bg-surface-well px-1 text-door text-ink-tertiary">
    {children}
  </span>
);

interface WorkMenuProps {
  readonly trigger: React.ReactElement;
  readonly align?: 'start' | 'center' | 'end';
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly children: React.ReactNode;
  readonly label?: string;
  readonly onOpenChange?: (open: boolean) => void;
  readonly open?: boolean;
  readonly modal?: boolean;
  /** A key inside the open menu: a status menu's number keys. */
  readonly onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  /**
   * Once the menu has gone, its exit motion ended, before it gives the focus back to its button: what an entry that opens
   * something else (a picker) needs, to open it then and keep the focus there (`event.preventDefault()`).
   */
  readonly onCloseAutoFocus?: (event: Event) => void;
}

export const WorkMenu = ({
  trigger,
  align = 'start',
  side = 'bottom',
  children,
  label,
  onOpenChange,
  open,
  modal,
  onKeyDown,
  onCloseAutoFocus,
}: WorkMenuProps): React.JSX.Element => {
  const contentClasses = useWorkMenuContentClasses();
  return (
    <RadixMenu.Root
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
      {...(open === undefined ? {} : { open })}
      {...(modal === undefined ? {} : { modal })}
    >
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          className={contentClasses}
          align={align}
          side={side}
          sideOffset={4}
          collisionPadding={8}
          {...(label === undefined ? {} : { 'aria-label': label })}
          {...(onKeyDown === undefined ? {} : { onKeyDown })}
          {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
        >
          {children}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
};

interface WorkMenuItemProps {
  readonly onSelect: () => void;
  readonly glyph?: WorkGlyphName;
  /** A drawn mark in place of a glyph: a status's shape. */
  readonly mark?: React.ReactNode;
  readonly shortcut?: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly children: React.ReactNode;
}

export const WorkMenuItem = ({
  onSelect,
  glyph,
  mark,
  shortcut,
  danger = false,
  disabled = false,
  children,
}: WorkMenuItemProps): React.JSX.Element => (
  <RadixMenu.Item
    className={cn(workMenuItemClasses, danger ? 'text-pill-red-ink' : 'text-ink')}
    onSelect={onSelect}
    disabled={disabled}
  >
    {mark ??
      (glyph === undefined ? null : (
        <WorkGlyph name={glyph} className={danger ? 'text-pill-red-ink' : 'text-ink-tertiary'} />
      ))}
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {shortcut === undefined ? null : <MenuKey>{shortcut}</MenuKey>}
  </RadixMenu.Item>
);

/**
 * One choice of several (a status): the chosen one checked, the others their number key. `toggle` is a thing on or off by itself
 * (Hide finished), said as a check box of the menu rather than one of a set.
 */
export const WorkMenuChoice = ({
  checked,
  onSelect,
  mark,
  shortcut,
  disabled = false,
  toggle = false,
  keepOpen = false,
  children,
}: {
  readonly checked: boolean;
  readonly toggle?: boolean;
  /** The menu stays open on the choice, so its effect is seen at once and the next one tried (a view's display options). */
  readonly keepOpen?: boolean;
  readonly onSelect: () => void;
  readonly mark?: React.ReactNode;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.CheckboxItem
    checked={checked}
    onSelect={(event) => {
      if (keepOpen) event.preventDefault();
      onSelect();
    }}
    disabled={disabled}
    role={toggle ? 'menuitemcheckbox' : 'menuitemradio'}
    className={cn(workMenuItemClasses, 'text-ink')}
  >
    {mark}
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {checked ? (
      <WorkGlyph name="check" className="ml-auto text-accent-text" />
    ) : shortcut === undefined ? null : (
      <MenuKey>{shortcut}</MenuKey>
    )}
  </RadixMenu.CheckboxItem>
);

/**
 * One of several things that are on or off (a table's columns): a box checked or not, and the menu stays open so several can
 * be set in one visit.
 */
export const WorkMenuCheck = ({
  checked,
  onCheckedChange,
  disabled = false,
  children,
}: {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly disabled?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.CheckboxItem
    checked={checked}
    onCheckedChange={onCheckedChange}
    onSelect={(event) => {
      event.preventDefault();
    }}
    disabled={disabled}
    className={cn(workMenuItemClasses, 'text-ink')}
  >
    <CheckMark checked={checked} />
    <span className="min-w-0 flex-1 truncate">{children}</span>
  </RadixMenu.CheckboxItem>
);

/** A check box as the design draws it in a menu and on a List row: 16, its edge the box's own grey, filled accent when on. */
export const CheckMark = ({ checked }: { readonly checked: boolean }): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(
      'inline-grid size-check shrink-0 place-items-center rounded-check border-check',
      checked ? 'border-accent bg-accent text-on-accent' : 'border-check-edge bg-table-surface',
    )}
  >
    {checked ? <WorkGlyph name="check" size="xs" /> : null}
  </span>
);

/** A menu's small label over a group, for a popover drawn as the menu is (More filters). */
export const workMenuLabelClasses = 'px-3 pt-2 pb-1 text-pill-small text-ink-tertiary';
/** A menu's line between groups, likewise. */
export const workMenuSeparatorClasses = 'mx-2 my-1 h-hair bg-table-divider';

export const WorkMenuLabel = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.Label className={workMenuLabelClasses}>{children}</RadixMenu.Label>
);

export const WorkMenuSeparator = (): React.JSX.Element => (
  <RadixMenu.Separator className={workMenuSeparatorClasses} />
);
