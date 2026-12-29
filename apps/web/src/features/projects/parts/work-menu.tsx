/**
 * The approved design's menu (spec §5, 2026-11-30) for the Projects screens, and the one source every Projects dropdown is
 * drawn from: a raised card at least 200px wide, radius 12, 4px inside, a floating shadow with a hairline; 32px items (44 on a
 * phone) with a 16px glyph in the tertiary ink, the words, then a key, a check or a submenu's chevron at the end; an optional
 * second line under the words (a disabled item's reason); a small label over a group; a note under one; a danger item in red,
 * tinted red when reached. It grows from its trigger in 150ms and leaves in 100ms (the shared pop motion, none under reduced
 * motion). A long menu scrolls inside the room the window leaves it.
 *
 * The keyboard is Radix's (arrows, Home and End, typing a letter, Enter and Space, Escape back to the button), with two more of
 * the WAI-ARIA menu button's: the arrows wrap round the ends, and Tab leaves — the menu closes and the focus is back on its
 * button, never kept inside (D-388). Chat keeps `ui/menu`.
 */
import { lengthPx } from '@purlay/tokens';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { createContext, use, useContext, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../../ui/cn';
import { useSubMenu } from '../../../ui/menu';
import { MenuTrigger } from '../../../ui/menu-trigger';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import { OVER_TOASTS } from '../../../ui/over-toasts';
import { InWorkDialog } from './work-button';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

/** How far a menu opens from its button, and how far it stays from the window's edge. */
export const MENU_GAP_PX = lengthPx['space-1'];
export const MENU_EDGE_PX = lengthPx['space-2'];

// Forced colours drop the shadow that sets it apart: its edge is drawn there instead, and nowhere else (#1981).
const MENU_CARD =
  'work-type work-surface min-w-menu rounded-popover card-edge-forced bg-table-surface p-1 text-ink shadow-float-edge data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';

/**
 * The page's layer for a menu or a picker, which the toasts go under while it is open: they stand where a row's menu opens
 * (#2749), and their clocks, unlike under `OVER_TOASTS`, run on.
 */
const PAGE_LAYER = 'z-popover covers-toasts';

/** The menu's card, for a picker drawn as the menu is (`person-picker.tsx`), over the page. */
export const workMenuContentClasses = cn(PAGE_LAYER, MENU_CARD);

/** Whether what is opened here opens where the toasts stand: from the bar for chosen rows, just under them (D-502). */
export const WhereToastsStand = createContext(false);

/**
 * The layer a popover opens in: over the page, or inside a Projects dialog over its scrim (`z-palette`), as the dialog's tips
 * do; a popover under the scrim is drawn but cannot be pressed (the New item dialog's pickers were). Where the toasts stand
 * (`WhereToastsStand`) it stays in the page's layer, under every dialog and the palette, and the toasts go under it.
 */
export const useWorkPopoverLayer = (): string => {
  const whereToastsStand = useContext(WhereToastsStand);
  if (useContext(InWorkDialog)) return 'z-toast';
  return whereToastsStand ? OVER_TOASTS : PAGE_LAYER;
};

/** The menu's card in the layer it opens in: the menu's own and every picker drawn as it is. */
export const useWorkMenuContentClasses = (): string => cn(useWorkPopoverLayer(), MENU_CARD);

/**
 * What a dropdown's card adds: it scrolls inside the room the window leaves it, never past the window's edge, and is never
 * wider than a tip, so a long name (a project's) ends in an ellipsis rather than drawing the menu across the screen.
 */
const ROOM = 'max-h-menu-room max-w-tip overflow-y-auto overscroll-contain';

/** An item's box, its words and its states, without its height or its tint when reached (each has two kinds). */
const ITEM =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-control font-normal data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-faint';
/** One line: 32 tall, 44 in a narrow window and wherever the pointer is a finger (#2535). */
const ONE_LINE = 'h-control max-narrow:h-touch coarse:h-touch';
/** Two lines, the words and a second line under them: as tall as they are, 44 with their 4 above and below. */
const TWO_LINES = 'py-1';
// The well's grey, not the table's hover: on dark the table's hover is a step below the card and drew no change at all
// (#1a1a1e on #1b1b1e); the well is a step above it, and in light it is the same #f4f4f5.
const REACHED = 'data-[highlighted]:bg-surface-well';
const REACHED_DANGER = 'data-[highlighted]:bg-pill-red-bg';

/**
 * A 32px row of the menu, for a picker's options. No outline of its own: an item reached by the keyboard takes the shared one,
 * 2px inside it (`index.css`, focus v5.1), since the hover tint alone barely shows on the card; after a pointer it draws none.
 */
export const workMenuItemClasses = cn(ITEM, ONE_LINE, REACHED);

/** The field that searches at the top of a picker: as high as a row, a finger's where the pointer is one. */
export const workMenuSearchClasses =
  'mb-1 h-control w-full rounded-md bg-transparent px-3 text-control text-ink outline-none placeholder:text-ink-tertiary coarse:h-touch';

/** A key at the end of an item, as the design draws its kbd, on the kbd's 20px (`size-kbd`, D-387 step 5): a well, 11px words. */
// Out of the item's name: an item named by its content (one with a second line) is its words, not its key too.
const MenuKey = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <span
    aria-hidden="true"
    className="ml-auto inline-grid h-kbd min-w-kbd place-items-center rounded-check bg-surface-well px-1 text-door text-ink-tertiary"
  >
    {children}
  </span>
);

/**
 * A List cell's menu (D-458, #2025): named by its column, opened on the choice the item has, and each choice's key kept beside
 * its check as a keycap, said to a screen reader as the item's `aria-keyshortcuts`. Every other menu draws its keys as it did.
 */
const InCell = createContext(false);

/** A List cell's key: a keycap, its hairline edge on the card and no fill, the edge forced colours keep (D-458). */
const CellKey = ({ children }: { readonly children: string }): React.JSX.Element => (
  <span
    aria-hidden="true"
    className="inline-grid h-kbd min-w-kbd place-items-center rounded-check border-hairline border-table-divider px-1 text-door text-ink-tertiary"
  >
    {children}
  </span>
);

/**
 * An item's words and, under them, its second line. The words alone are its name (its content, the line hidden): the line is said
 * after it as its description, never run into it.
 */
const useWords = (
  children: React.ReactNode,
  description: React.ReactNode,
): {
  readonly aria: { readonly 'aria-labelledby': string } | { readonly 'aria-describedby': string };
  readonly height: string;
  readonly words: React.JSX.Element;
} => {
  const id = useId();
  const nameId = `${id}-name`;
  const lineId = `${id}-line`;
  return {
    // With a second line the item is named by its content, which the hidden line leaves out (a name pointed at by
    // `aria-labelledby` failed axe's visible-words rule), and described by that line.
    aria:
      description === undefined ? { 'aria-labelledby': nameId } : { 'aria-describedby': lineId },
    height: description === undefined ? ONE_LINE : TWO_LINES,
    words: (
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={nameId} className="truncate">
          {children}
        </span>
        {description === undefined ? null : (
          // Out of the item's name (axe: its visible words must be in its name, which is its first line) and read as its
          // description through `aria-describedby`, which reads a hidden element: said once, after the name.
          <span
            id={lineId}
            aria-hidden="true"
            className="text-pill-small font-normal text-ink-tertiary"
          >
            {description}
          </span>
        )}
      </span>
    ),
  };
};

interface WorkMenuContentProps {
  readonly label?: string;
  readonly align?: 'start' | 'center' | 'end';
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  /** Where it opens from, when that is not its button's edge: a view's menu opens under its tab (`view-bar.tsx`). */
  readonly alignOffset?: number;
  readonly sideOffset?: number;
  readonly className?: string;
  /** Closes the menu: Tab leaves it. */
  readonly onClose: () => void;
  readonly onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  readonly onCloseAutoFocus?: (event: Event) => void;
  /** Escape, heard before the menu closes on it. */
  readonly onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Opened as a List cell's editor (D-448): marked so, a key or a press in it is the editor's alone. */
  readonly cellEditor?: boolean;
  /** A List cell's menu, however it opened (D-458): see `InCell`. */
  readonly inCell?: boolean;
  /**
   * Where it opens from, measured once as the card is first drawn, over `sideOffset` and `alignOffset`: the status pill's
   * menu hangs under its List cell (D-458). The card is drawn only while open, so a closed menu (a row's) measures nothing.
   */
  readonly placeOnOpen?: () => MenuOffsets | null;
  readonly children: React.ReactNode;
}

/** How far a menu opens from its button's edges. */
export interface MenuOffsets {
  readonly side: number;
  readonly align: number;
}

/**
 * A List cell's menu opens on the choice the item has, so ↓ and ↑ step from it (#2025): Radix would put the focus on the card,
 * or on its first item when a key opened it. A menu with nothing chosen keeps Radix's.
 */
const focusChosen = (card: HTMLElement | null, event: Event): void => {
  const chosen = card?.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"]');
  if (chosen === null || chosen === undefined) return;
  event.preventDefault();
  chosen.focus({ preventScroll: true });
};

/** What closes the whole menu, for a submenu inside it: Tab there leaves the menu as it does from the menu itself. */
const CloseMenu = createContext<() => void>(() => undefined);

/** The menu's card with its keys and its room, for a menu whose root is its own (a view's tab, the Move to menu). */
export const WorkMenuContent = ({
  label,
  align = 'start',
  side = 'bottom',
  alignOffset = 0,
  sideOffset = MENU_GAP_PX,
  className,
  onClose,
  onKeyDown,
  onCloseAutoFocus,
  onEscapeKeyDown,
  cellEditor = false,
  inCell = false,
  placeOnOpen,
  children,
}: WorkMenuContentProps): React.JSX.Element => {
  const card = useRef<HTMLDivElement>(null);
  // Read before the card is first placed, as the page stands then: no second draw to move it (D-369's budget).
  const [placed] = useState(() => placeOnOpen?.() ?? null);
  return (
    <RadixMenu.Content
      ref={card}
      {...(cellEditor ? { [CELL_EDITOR]: '' } : {})}
      className={cn(useWorkMenuContentClasses(), ROOM, className)}
      align={align}
      side={side}
      alignOffset={placed?.align ?? alignOffset}
      sideOffset={placed?.side ?? sideOffset}
      collisionPadding={MENU_EDGE_PX}
      loop
      {...(label === undefined ? {} : { 'aria-label': label })}
      // Radix names a menu by its button, over its own label: a List cell's menu is named by its column alone, not by the
      // pill's "Status of {title}: {status}" (#2025).
      {...(inCell ? { 'aria-labelledby': undefined } : {})}
      {...(inCell
        ? {
            onOpenAutoFocus: (event: Event): void => {
              focusChosen(card.current, event);
            },
          }
        : {})}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // Radix keeps Tab inside; a menu button's menu closes on it, and the focus goes back to the button (or where the
        // menu's `onCloseAutoFocus` puts it).
        if (event.key !== 'Tab' || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
      // The command palette or the shortcuts opened by their keys: the menu goes, or it would be there under them, and still be
      // what Escape and a press are for once they close.
      onFocusOutside={(event) => {
        if (event.target instanceof Element && event.target.closest('[role="dialog"]') !== null)
          onClose();
      }}
      {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
      {...(onEscapeKeyDown === undefined ? {} : { onEscapeKeyDown })}
    >
      <InCell value={inCell}>
        <CloseMenu value={onClose}>{children}</CloseMenu>
      </InCell>
    </RadixMenu.Content>
  );
};

interface WorkMenuProps {
  readonly trigger: React.ReactElement;
  readonly align?: 'start' | 'center' | 'end';
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly children: React.ReactNode;
  readonly label?: string;
  /** What its button's tip says, as the view bar's other buttons do: a button whose words are cut short. */
  readonly tip?: string;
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
  /** Escape, heard before the menu closes on it: how a List cell's menu ended. */
  readonly onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Opened as a List cell's editor (D-448): its card is marked so. */
  readonly cellEditor?: boolean;
  /** A List cell's menu, however it opened (D-458): see `InCell`. */
  readonly inCell?: boolean;
  /** Where it opens from, measured as it opens, when that is not its button's edge: see `WorkMenuContent`'s. */
  readonly placeOnOpen?: () => MenuOffsets | null;
  readonly className?: string | undefined;
}

export const WorkMenu = ({
  trigger,
  align = 'start',
  side = 'bottom',
  children,
  label,
  tip,
  onOpenChange,
  open,
  modal,
  onKeyDown,
  onCloseAutoFocus,
  onEscapeKeyDown,
  cellEditor = false,
  inCell = false,
  placeOnOpen,
  className,
}: WorkMenuProps): React.JSX.Element => {
  // Its own state unless its owner keeps it, so that Tab can close it either way.
  const [openHere, setOpenHere] = useState(false);
  const change = (next: boolean): void => {
    if (open === undefined) setOpenHere(next);
    onOpenChange?.(next);
  };
  return (
    <RadixMenu.Root
      open={open ?? openHere}
      onOpenChange={change}
      {...(modal === undefined ? {} : { modal })}
    >
      <MenuTrigger open={open ?? openHere} onOpenChange={change} tip={tip}>
        {trigger}
      </MenuTrigger>
      <RadixMenu.Portal>
        <WorkMenuContent
          align={align}
          side={side}
          {...(label === undefined ? {} : { label })}
          onClose={() => {
            change(false);
          }}
          {...(onKeyDown === undefined ? {} : { onKeyDown })}
          {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
          {...(onEscapeKeyDown === undefined ? {} : { onEscapeKeyDown })}
          {...(placeOnOpen === undefined ? {} : { placeOnOpen })}
          {...(className === undefined ? {} : { className })}
          cellEditor={cellEditor}
          inCell={inCell}
        >
          {children}
        </WorkMenuContent>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
};

interface WorkMenuItemProps {
  /** What choosing it does; none for an item that is only ever off (a view type not built yet). */
  readonly onSelect?: () => void;
  readonly glyph?: WorkGlyphName;
  /** A drawn mark in place of a glyph: a status's shape. */
  readonly mark?: React.ReactNode;
  readonly shortcut?: string;
  /** A second line under the words: what the item does, how it stands (a sort's direction), or, on a disabled one, why it is off. */
  readonly description?: React.ReactNode;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  /** Chosen, the menu stays open: a step that may be taken again, as a column's Narrower and Wider (D-440). */
  readonly keepsOpen?: boolean;
  readonly children: React.ReactNode;
}

export const WorkMenuItem = ({
  onSelect,
  glyph,
  mark,
  shortcut,
  description,
  danger = false,
  disabled = false,
  keepsOpen = false,
  children,
}: WorkMenuItemProps): React.JSX.Element => {
  const { aria, height, words } = useWords(children, description);
  // An item off with a reason stays reachable, as WAI-ARIA asks of a disabled menu item, so the arrows reach it and its reason
  // is said; it does nothing when chosen and the menu stays. One off with no reason is passed by, as Radix passes it.
  const offWithReason = disabled && description !== undefined;
  return (
    <RadixMenu.Item
      {...aria}
      {...(typeof children === 'string' ? { textValue: children } : {})}
      className={cn(
        ITEM,
        height,
        danger ? cn(REACHED_DANGER, 'text-pill-red-ink') : cn(REACHED, 'text-ink'),
      )}
      {...(offWithReason
        ? {
            'aria-disabled': true,
            'data-disabled': '',
            onSelect: (event: Event): void => {
              event.preventDefault();
            },
          }
        : {
            ...(onSelect === undefined
              ? {}
              : {
                  onSelect: (event: Event): void => {
                    if (keepsOpen) event.preventDefault();
                    onSelect();
                  },
                }),
            disabled,
          })}
    >
      {mark ??
        (glyph === undefined ? null : (
          <WorkGlyph name={glyph} className={danger ? 'text-pill-red-ink' : 'text-ink-tertiary'} />
        ))}
      {words}
      {shortcut === undefined ? null : <MenuKey>{shortcut}</MenuKey>}
    </RadixMenu.Item>
  );
};

/**
 * One choice of several (a status): the chosen one checked, the others their number key; in a List cell's menu every one keeps
 * its key, the chosen one its check beside it (D-458). `toggle` is a thing on or off by itself
 * (Hide finished), said as a check box of the menu rather than one of a set.
 */
export const WorkMenuChoice = ({
  checked,
  onSelect,
  mark,
  shortcut,
  description,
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
  /** A second line under the words: what the choice does, or how it stands (a sort's direction, drawn with its arrow). */
  readonly description?: React.ReactNode;
  readonly disabled?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { aria, height, words } = useWords(children, description);
  const inCell = use(InCell);
  return (
    <RadixMenu.CheckboxItem
      {...aria}
      {...(typeof children === 'string' ? { textValue: children } : {})}
      {...(inCell && shortcut !== undefined ? { 'aria-keyshortcuts': shortcut } : {})}
      checked={checked}
      onSelect={(event) => {
        if (keepOpen) event.preventDefault();
        onSelect();
      }}
      disabled={disabled}
      role={toggle ? 'menuitemcheckbox' : 'menuitemradio'}
      className={cn(ITEM, height, REACHED, 'text-ink')}
    >
      {mark}
      {words}
      {inCell ? (
        // The check's room is kept on every choice, so the checks and keys stand in one column (D-458); a status past the
        // ninth has no key.
        <>
          <WorkGlyph
            name="check"
            className={cn('ml-auto text-accent-text', checked ? null : 'invisible')}
          />
          {shortcut === undefined ? null : <CellKey>{shortcut}</CellKey>}
        </>
      ) : checked ? (
        <WorkGlyph name="check" className="ml-auto text-accent-text" />
      ) : shortcut === undefined ? null : (
        <MenuKey>{shortcut}</MenuKey>
      )}
    </RadixMenu.CheckboxItem>
  );
};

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
      checked
        ? 'border-check-fill bg-check-fill text-on-accent'
        : 'border-check-edge bg-table-surface',
    )}
  >
    {checked ? <WorkGlyph name="check" size="xs" /> : null}
  </span>
);

/**
 * A menu inside the menu (Move to project): its item ends in a chevron that steps toward it when reached, → or Enter opens it
 * and ← closes it back onto that item, which stays tinted while it is open. It opens beside the menu where there is room and
 * over it where there is none (a phone), as Chat's does (`useSubMenu`), and scrolls inside the window like the menu.
 */
export const WorkMenuSub = ({
  glyph,
  label,
  className,
  onKeyDown,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly className?: string;
  /** A key inside the open submenu: a priority menu's number keys. */
  readonly onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { item, open, onOpenChange, placement } = useSubMenu();
  const closeMenu = use(CloseMenu);
  const card = useWorkMenuContentClasses();
  return (
    <RadixMenu.Sub open={open} onOpenChange={onOpenChange}>
      <RadixMenu.SubTrigger
        ref={item}
        className={cn(workMenuItemClasses, 'group text-ink data-[state=open]:bg-surface-well')}
      >
        <WorkGlyph name={glyph} className="text-ink-tertiary" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <WorkGlyph
          name="chevron-right"
          size="sm"
          className="text-ink-tertiary transition-transform duration-hover ease-standard group-data-[highlighted]:translate-x-1 group-data-[state=open]:translate-x-1 motion-reduce:transform-none"
        />
      </RadixMenu.SubTrigger>
      <RadixMenu.Portal>
        <RadixMenu.SubContent
          className={cn(card, ROOM, className)}
          sideOffset={placement.sideOffset}
          alignOffset={placement.alignOffset}
          collisionPadding={MENU_EDGE_PX}
          sticky="always"
          loop
          onKeyDown={(event) => {
            onKeyDown?.(event);
            // Radix keeps Tab inside a submenu too: it leaves the whole menu, as from the menu itself.
            if (event.key !== 'Tab') return;
            event.preventDefault();
            closeMenu();
          }}
        >
          {children}
        </RadixMenu.SubContent>
      </RadixMenu.Portal>
    </RadixMenu.Sub>
  );
};

/**
 * A part of the menu folded under an item (the List's Sort chain, D-432): the item says whether it is open (`aria-expanded`) and,
 * open, which part it opens; its chevron points down while open, and choosing it keeps the menu open. The part is a group named
 * by the item, its items reached by the arrows after it.
 */
export const WorkMenuFold = ({
  label,
  open,
  onOpenChange,
  children,
}: {
  readonly label: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const id = useId();
  const itemId = `${id}-item`;
  const partId = `${id}-part`;
  const part = useRef<HTMLDivElement>(null);
  // Opened from its item, the part is brought into the menu's room: the fold is often a long menu's last item, and its part
  // would otherwise open below the edge with only the chevron turned. Drawn open with the menu, it leaves the menu where it is.
  const reveal = useRef(false);
  useEffect(() => {
    if (!open || !reveal.current) return;
    reveal.current = false;
    part.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <>
      <RadixMenu.Item
        id={itemId}
        data-menu-fold=""
        aria-expanded={open}
        {...(open ? { 'aria-controls': partId } : {})}
        textValue={label}
        onSelect={(event) => {
          event.preventDefault();
          reveal.current = !open;
          onOpenChange(!open);
        }}
        className={cn(workMenuItemClasses, 'text-ink')}
      >
        <WorkGlyph
          name="chevron"
          turned={!open}
          className="text-ink-tertiary transition-transform duration-opening ease-standard"
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </RadixMenu.Item>
      {open ? (
        <RadixMenu.Group ref={part} id={partId} aria-labelledby={itemId}>
          {children}
        </RadixMenu.Group>
      ) : null}
    </>
  );
};

/**
 * An item that is its glyph alone, at the end of a line of the menu beside the item it acts on (a sort's Remove): a square of the
 * item's height, named by its label. The arrows reach it after the item before it; choosing it keeps the menu open.
 */
export const WorkMenuIconItem = ({
  glyph,
  label,
  onSelect,
  ...data
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly onSelect: () => void;
} & Record<`data-${string}`, string>): React.JSX.Element => (
  <RadixMenu.Item
    {...data}
    aria-label={label}
    onSelect={(event) => {
      event.preventDefault();
      onSelect();
    }}
    className={cn(
      'inline-grid size-control shrink-0 cursor-pointer place-items-center rounded-md text-ink-tertiary transition-colors duration-hover ease-standard hover:text-ink data-[highlighted]:text-ink max-narrow:size-touch coarse:size-touch',
      REACHED,
    )}
  >
    <WorkGlyph name={glyph} />
  </RadixMenu.Item>
);

/** A menu's small label over a group, for a popover drawn as the menu is (More filters). */
export const workMenuLabelClasses = 'px-3 pt-2 pb-1 text-pill-small text-ink-tertiary';
/** A menu's line between groups, likewise. */
export const workMenuSeparatorClasses = 'mx-2 my-1 h-hair bg-table-divider';

/** A group's label; with a glyph, in the items' glyph column (a view's menu: whose view it is). */
export const WorkMenuLabel = ({
  glyph,
  children,
}: {
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.Label
    className={cn(workMenuLabelClasses, glyph === undefined ? null : 'flex items-center gap-2')}
  >
    {glyph === undefined ? null : <WorkGlyph name={glyph} className="shrink-0" />}
    {children}
  </RadixMenu.Label>
);

/**
 * A labelled set of the menu's items (Group by, Sort): each item is said inside its group, so a word two groups share (Status, a
 * grouping and a sort) is never two same-named choices side by side.
 */
export const WorkMenuGroup = ({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const labelId = useId();
  return (
    <RadixMenu.Group aria-labelledby={labelId}>
      <RadixMenu.Label id={labelId} className={workMenuLabelClasses}>
        {label}
      </RadixMenu.Label>
      {children}
    </RadixMenu.Group>
  );
};

/**
 * A note under the items it is about, closer to them than to what follows: why they are off, or what is not there. Not an item:
 * the arrows pass it by.
 */
export const WorkMenuNote = ({
  glyph,
  children,
}: {
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <p className="m-0 flex items-center gap-2 px-3 pt-1 pb-2 text-pill-small text-ink-tertiary">
    {glyph === undefined ? null : <WorkGlyph name={glyph} size="sm" className="shrink-0" />}
    {children}
  </p>
);

export const WorkMenuSeparator = (): React.JSX.Element => (
  <RadixMenu.Separator className={workMenuSeparatorClasses} />
);
