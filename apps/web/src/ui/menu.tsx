/**
 * A menu — the workspace switcher, the account menu, the theme and language
 * pickers, and a sidebar row's context menu.
 *
 * Radix's dropdown does the keyboard model a menu has to have and a hand-written
 * one never quite does: Enter, Space or ArrowDown opens it; arrows move; typing a
 * letter jumps to the item that starts with it; Home and End; Escape closes and
 * returns focus to the trigger. Items are `role="menuitem"` and radio items are
 * `role="menuitemradio"` with `aria-checked`, which is how a screen reader says
 * "Light, selected".
 *
 * A highlighted item is `bg-surface-200`; the global focus ring still shows on
 * keyboard focus, because a menu is exactly where somebody needs to see where
 * they are.
 */
import { lengthPx } from '@purlay/tokens';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { cloneElement, useContext, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type GlyphName } from '../components/icon';
import { cn } from './cn';
import { Kbd } from './kbd';
import { ariaKeyShortcuts } from './keys';
import { MenuSurface } from './menu-surface';
import { MenuTrigger } from './menu-trigger';
import { ScrollCues } from './scroll-cues';
import { useOpenUntilGone } from './use-open-until-gone';
import { VisuallyHidden } from './visually-hidden';

export { MenuLabel, MenuRadioGroup } from './menu-label';

export const MenuSeparator = (): React.JSX.Element => {
  const surface = useContext(MenuSurface);
  if (surface !== null) return <surface.Separator />;
  return <RadixMenu.Separator className="my-1 border-t-hairline border-border-subtle" />;
};

// Grows out of the control it opened from, and leaves a little faster (D-211). A long one scrolls inside the room the window
// leaves it (`max-h-menu-room`) rather than running past its edge, and says so (`ScrollCues`); an item the keyboard reaches
// is scrolled clear of the cue (`scroll-py-9`, the cue's height: its fade and its strip).
const contentClasses =
  'z-popover min-w-sidebar max-h-menu-room overflow-y-auto overscroll-contain scroll-py-9 rounded-popover border-hairline border-border-subtle bg-surface-100 p-1 shadow-float data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';

// `rounded-row` inside the menu's `rounded-popover` and its 4px of padding: the item's corner follows the menu's.
// Its height is its words' one line, or theirs and a reason's under them.
const ONE_LINE = 'h-control max-narrow:h-touch';
const WITH_REASON = 'min-h-control max-narrow:min-h-touch py-1';

const itemClasses =
  'flex cursor-pointer items-center gap-2 rounded-row px-2 text-body data-[highlighted]:bg-surface-200 data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-muted';

// Whole, never one over the other: `cn` does not merge, and in the stylesheet `text-ink` came after.
const toneClasses = {
  default: 'text-ink',
  danger: 'text-danger-text',
} as const;

interface MenuProps {
  /** The element that opens it: a button, which Radix gives the menu's ARIA to. */
  readonly trigger: React.ReactElement;
  readonly align?: 'start' | 'center' | 'end';
  /** Where it opens; from the rail, to the right. */
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly children: React.ReactNode;
  /**
   * Whether focus returns to the trigger on close: not when the item chosen put it elsewhere, nor when the menu closed
   * because its button left (`gone`).
   */
  readonly returnFocus?: (gone: boolean) => boolean;
  /** Told when it opens and closes: a message's bar stays drawn while its menu is open. */
  readonly onOpenChange?: (open: boolean) => void;
  /** What it must stay inside besides the window: a feed, so it never covers the composer below. */
  readonly boundary?: Element | null;
  /**
   * Out of reach for now (a message's bar that is not the shown one, which is inert): only its trigger is drawn,
   * as a closed one looks, and no menu is mounted until it is reachable again. Every mounted Radix menu listens
   * to every key pressed on the page, and re-adds two pointer listeners on each, so two menus on each of 2000
   * rows made a key in the composer take a quarter of a second (#1978). One that is open, or still closing,
   * stays mounted until it has closed, and one whose button holds focus keeps it: an inert button keeps focus,
   * and a button drawn anew would have dropped it.
   */
  readonly dormant?: boolean;
  /** Its button has left the page: an open menu closes, having nothing to stand by. `onOpenChange` is not told of it. */
  readonly gone?: boolean;
}

/** What Radix's trigger says of a closed menu, so a dormant trigger is the same button. */
const closedTrigger = {
  'aria-haspopup': 'menu',
  'aria-expanded': false,
  'data-state': 'closed',
} as const;

export const Menu = ({
  trigger,
  align = 'start',
  side = 'bottom',
  children,
  returnFocus,
  onOpenChange,
  boundary,
  dormant = false,
  gone = false,
}: MenuProps): React.JSX.Element => {
  const { open, setOpen, closedAsGone } = useOpenUntilGone(gone);
  // From opening until it has closed, closing motion and all: Radix gives focus back after the content is gone.
  const [live, setLive] = useState(false);
  const [focused, setFocused] = useState(false);
  if (dormant && !live && !focused) return cloneElement(trigger, closedTrigger);
  const change = (next: boolean): void => {
    setOpen(next);
    if (next) setLive(true);
    onOpenChange?.(next);
  };
  return (
    <RadixMenu.Root open={open} onOpenChange={change}>
      <MenuTrigger
        open={open}
        onOpenChange={change}
        onFocus={() => {
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
        }}
      >
        {trigger}
      </MenuTrigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          className={contentClasses}
          align={align}
          side={side}
          sideOffset={4}
          collisionPadding={8}
          {...(boundary == null ? {} : { collisionBoundary: boundary })}
          onKeyDown={chooseByKey}
          onCloseAutoFocus={(event) => {
            setLive(false);
            if (returnFocus?.(closedAsGone) === false) event.preventDefault();
          }}
        >
          <ScrollCues>{children}</ScrollCues>
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
};

/** The box an anchored menu opens from, in the window's coordinates: a point has no size. */
/** Shift+F10 and the ContextMenu key: what a keyboard says for "the menu of what I am on". */
export const isMenuKey = (event: Pick<KeyboardEvent, 'key' | 'shiftKey'>): boolean =>
  event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');

export interface MenuAnchor {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const boxOf = (element: Element): MenuAnchor => {
  const box = element.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
};

/**
 * The box of the element the keys are on, for a menu they open under it: it is brought into view first, or a menu under one
 * scrolled out of sight opens out of sight with it. A pointer's menu takes `boxOf`: what is under the pointer stays there. One
 * wider than what it scrolls in (a Timeline's row) counts from its edge in sight, or its menu opened over the navigation beside.
 */
export const boxInView = (element: Element): MenuAnchor => {
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const box = boxOf(element);
  let left = box.x;
  let right = box.x + box.width;
  for (let holder = element.parentElement; holder !== null; holder = holder.parentElement) {
    if (holder.scrollWidth <= holder.clientWidth) continue;
    if (getComputedStyle(holder).overflowX === 'visible') continue;
    const sight = holder.getBoundingClientRect();
    left = Math.max(left, sight.left);
    right = Math.min(right, sight.right);
  }
  return right > left ? { ...box, x: left, width: right - left } : box;
};

interface AnchoredMenuProps {
  /** Where it opens, while it is open; null is closed. */
  readonly anchor: MenuAnchor | null;
  /** What it is for, said as its name: a menu with no button has nothing else to be named by. */
  readonly label: string;
  readonly onClose: () => void;
  /** Where focus goes once it has closed: there is no button for Radix to give it back to. */
  readonly onClosed: () => void;
  readonly children: React.ReactNode;
}

/**
 * A menu with no button: a context menu, opened at the pointer, at a finger's long press, or under a
 * row the keyboard is on (D-165). The same Radix menu as the rest, so its items, its keys and its look
 * are theirs; what it opens from is a box of no appearance at `anchor`, drawn on the page's body so a
 * transformed ancestor (the narrow sidebar's overlay) cannot move it.
 */
export const AnchoredMenu = ({
  anchor,
  label,
  onClose,
  onClosed,
  children,
}: AnchoredMenuProps): React.JSX.Element => (
  <RadixMenu.Root
    open={anchor !== null}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    {createPortal(
      <RadixMenu.Trigger asChild>
        <span
          aria-hidden="true"
          className="pointer-events-none fixed"
          style={
            anchor === null
              ? {}
              : { left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height }
          }
        >
          {/* The menu is labelled by its trigger (Radix): this is the name a screen reader says. */}
          <VisuallyHidden>{label}</VisuallyHidden>
        </span>
      </RadixMenu.Trigger>,
      document.body,
    )}
    <RadixMenu.Portal>
      <RadixMenu.Content
        className={contentClasses}
        align="start"
        side="bottom"
        sideOffset={4}
        collisionPadding={8}
        onKeyDown={chooseByKey}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <ScrollCues>{children}</ScrollCues>
      </RadixMenu.Content>
    </RadixMenu.Portal>
  </RadixMenu.Root>
);

export interface MenuItemProps {
  readonly onSelect: () => void;
  readonly glyph?: GlyphName;
  /** The key that does the same thing, as a cap; none where it is a single key that is off (D-453). */
  readonly shortcut?: string | undefined;
  /**
   * Its one-letter shortcut, pressed while the menu is open, chooses it (a chat message's F, D-450): elsewhere a letter only
   * moves to the item it starts, and the shortcut drawn is the key of the place the menu came from. With no shortcut (a single
   * key that is off, D-453) no letter chooses it.
   */
  readonly chosenByKey?: true;
  /**
   * It has to be done inside the press itself, not once its surface has closed: a phone's browser writes to the clipboard, and
   * raises the keyboard for a field, only within the person's own tap. A menu does every act so; a sheet waits with the others.
   */
  readonly withinPress?: true;
  readonly tone?: keyof typeof toneClasses;
  readonly disabled?: boolean;
  /**
   * Why it cannot be chosen now, said under its words and as its description. Such an item is off but stays reachable, as
   * WAI-ARIA asks of a disabled menu item, so the arrows reach it and the reason is heard; one off with no reason is passed by.
   */
  readonly reason?: string | undefined;
  /** What it opens is open now. */
  readonly current?: boolean;
  readonly children: React.ReactNode;
}

/**
 * A letter typed in an open menu chooses the item whose shortcut it is (`chosenByKey`), before Radix's typeahead would only
 * move to it. Only a plain letter, not one being composed, and only in this menu: a submenu's keys reach its parent's content
 * through the portal, and are its own.
 */
const chooseByKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
  if (event.key.length !== 1 || !(event.target instanceof Node)) return;
  if (!event.currentTarget.contains(event.target)) return;
  const key = event.key.toLocaleLowerCase('en');
  const item = Array.from(event.currentTarget.querySelectorAll('[data-menu-key]')).find(
    (candidate) =>
      candidate.getAttribute('data-menu-key') === key && !candidate.hasAttribute('data-disabled'),
  );
  if (!(item instanceof HTMLElement)) return;
  event.preventDefault();
  item.click();
};

/** Chosen, an item off with a reason does nothing and its menu stays. */
const staysOpen = (event: Event): void => {
  event.preventDefault();
};

/** A row that is checked: a screen reader hears that what it opens is open. */
const CurrentRow = (
  props: React.ComponentProps<typeof RadixMenu.CheckboxItem>,
): React.JSX.Element => <RadixMenu.CheckboxItem {...props} checked />;

const MenuRow = ({
  onSelect,
  glyph,
  shortcut,
  chosenByKey,
  tone = 'default',
  disabled = false,
  current = false,
  reason,
  children,
}: MenuItemProps): React.JSX.Element => {
  const reasonId = useId();
  // What the item opens is open: said with a check, and choosing it still closes the menu.
  const Row = current ? CurrentRow : RadixMenu.Item;
  return (
    <Row
      className={cn(itemClasses, reason === undefined ? ONE_LINE : WITH_REASON, toneClasses[tone])}
      onSelect={reason === undefined ? onSelect : staysOpen}
      disabled={disabled && reason === undefined}
      {...(reason === undefined
        ? {}
        : {
            'aria-disabled': true,
            'data-disabled': '',
            'aria-describedby': reasonId,
            // Its name is its words alone, to the menu's typeahead too.
            ...(typeof children === 'string' ? { textValue: children } : {}),
          })}
      {...(shortcut === undefined ? {} : { 'aria-keyshortcuts': ariaKeyShortcuts(shortcut) })}
      {...(chosenByKey === true && shortcut !== undefined
        ? { 'data-menu-key': shortcut.toLocaleLowerCase('en') }
        : {})}
    >
      {glyph === undefined ? null : <Icon name={glyph} />}
      {reason === undefined ? (
        <span className="flex-1">{children}</span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span>{children}</span>
          {/* No width of its own: the menu's items set it, and the sentence wraps in it. Out of the name, read after it. */}
          <span id={reasonId} aria-hidden="true" className="w-0 min-w-full text-caption">
            {reason}
          </span>
        </span>
      )}
      {shortcut === undefined ? null : <Kbd inControl>{shortcut}</Kbd>}
      {current && <Icon name="confirm" />}
    </Row>
  );
};

/** An item of a menu, or the surface's own where the items are drawn elsewhere (`ui/menu-surface.ts`). */
export const MenuItem = (props: MenuItemProps): React.JSX.Element => {
  const surface = useContext(MenuSurface);
  return surface === null ? <MenuRow {...props} /> : <surface.Item {...props} />;
};

export interface MenuSubProps {
  readonly glyph?: GlyphName;
  /** What the item that opens it says; a chevron after it says there is more. */
  readonly label: string;
  readonly children: React.ReactNode;
}

/** How far from the window's edge a menu stays, and from the menu it opens out of. */
const EDGE_PX = lengthPx['space-2'];
const GAP_PX = lengthPx['space-1'];

/** The part of a box a submenu's place is worked out from. */
interface Box {
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
}

export interface SubPlacement {
  readonly sideOffset: number;
  readonly alignOffset: number;
}

/**
 * Where a submenu opens: beside its menu where a menu's width fits on either side, as on a desktop; where it does
 * not (a phone, a menu in the middle of a narrow window), over its own menu, from the item that opened it and
 * just under it — a negative offset of the item's width brings it back across, and the item's height keeps the
 * item in sight. Beside, on a phone, it ran off the screen's edge, as there is no side for it to flip to.
 */
export const subPlacement = (menu: Box, item: Box, viewportWidth: number): SubPlacement => {
  const room = Math.max(viewportWidth - menu.right, menu.left) - EDGE_PX - GAP_PX;
  return room >= menu.width
    ? { sideOffset: GAP_PX, alignOffset: 0 }
    : { sideOffset: -item.width, alignOffset: item.height };
};

const BESIDE: SubPlacement = { sideOffset: GAP_PX, alignOffset: 0 };

/**
 * The pointer has left a submenu's item. The library keeps the submenu open for a pointer on its way to it, and knows the way from
 * the menu's last `pointermove`; the browser says "left" before that move, so one step out of the item was judged by the way the
 * pointer went before it, and a quick hand lost the submenu on the way. So the menu hears of this move first. A pointer in the
 * submenu already is on no way at all, whichever side it came from: over its own menu, a submenu has none.
 */
const keepForThePointer = (event: React.PointerEvent<HTMLElement>): void => {
  if (event.pointerType !== 'mouse') return;
  const submenu = document.getElementById(event.currentTarget.getAttribute('aria-controls') ?? '');
  if (event.relatedTarget instanceof Node && submenu?.contains(event.relatedTarget) === true) {
    // The library leaves the submenu as it is.
    event.preventDefault();
    return;
  }
  const { clientX, clientY, pointerType } = event;
  event.currentTarget
    .closest('[role="menu"]')
    // On the menu itself, so none of its items takes it for its own.
    ?.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientX, clientY, pointerType }),
    );
};

/** A submenu's open state and its place, worked out by `subPlacement` from the item that opens it, as it opens. */
export interface SubMenuState {
  /** For the item that opens it. */
  readonly trigger: {
    readonly ref: React.RefObject<HTMLDivElement | null>;
    readonly onPointerLeave: (event: React.PointerEvent<HTMLElement>) => void;
  };
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly placement: SubPlacement;
}

/** The one way every submenu (Chat's and Projects') decides where it opens, and is reached by the pointer. */
export const useSubMenu = (): SubMenuState => {
  const item = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<SubPlacement>(BESIDE);
  const onOpenChange = (next: boolean): void => {
    const trigger = item.current;
    const menu = trigger?.closest('[role="menu"]');
    if (next && trigger != null && menu != null) {
      setPlacement(
        subPlacement(
          menu.getBoundingClientRect(),
          trigger.getBoundingClientRect(),
          document.documentElement.clientWidth,
        ),
      );
    }
    setOpen(next);
  };
  return {
    trigger: { ref: item, onPointerLeave: keepForThePointer },
    open,
    onOpenChange,
    placement,
  };
};

/**
 * A menu inside a menu: a group of choices that would crowd the menu it opens from, as a
 * submenu does in every desktop app. ArrowRight or Enter opens it and ArrowLeft closes it,
 * which is Radix's; the item stays highlighted while its submenu is open, so the eye can
 * follow where it came from. It never leaves the window: `subPlacement` decides, as it opens.
 */
const SubMenu = ({ glyph, label, children }: MenuSubProps): React.JSX.Element => {
  const { trigger, open, onOpenChange, placement } = useSubMenu();
  return (
    <RadixMenu.Sub open={open} onOpenChange={onOpenChange}>
      <RadixMenu.SubTrigger
        {...trigger}
        className={cn(
          itemClasses,
          ONE_LINE,
          toneClasses.default,
          'data-[state=open]:bg-surface-200',
        )}
      >
        {glyph === undefined ? null : <Icon name={glyph} />}
        <span className="flex-1">{label}</span>
        <span className="text-ink-subtle">
          <Icon name="next" />
        </span>
      </RadixMenu.SubTrigger>
      <RadixMenu.Portal>
        <RadixMenu.SubContent
          className={contentClasses}
          sideOffset={placement.sideOffset}
          alignOffset={placement.alignOffset}
          collisionPadding={EDGE_PX}
          sticky="always"
        >
          <ScrollCues>{children}</ScrollCues>
        </RadixMenu.SubContent>
      </RadixMenu.Portal>
    </RadixMenu.Sub>
  );
};

/** `SubMenu`, or the surface's own where the items are drawn elsewhere (`ui/menu-surface.ts`). */
export const MenuSub = (props: MenuSubProps): React.JSX.Element => {
  const surface = useContext(MenuSurface);
  return surface === null ? <SubMenu {...props} /> : <surface.Sub {...props} />;
};

interface MenuRadioItemProps {
  readonly value: string;
  readonly glyph?: GlyphName;
  /**
   * Drawn before the words in place of a glyph — a person's avatar. Its letters are not the item's:
   * typing jumps by `textValue`, so it is required with one.
   */
  readonly leading?: { readonly node: React.ReactNode; readonly textValue: string };
  readonly children: React.ReactNode;
}

/** One choice of several. The check is the *selected* signal; colour alone is never one. */
export const MenuRadioItem = ({
  value,
  glyph,
  leading,
  children,
}: MenuRadioItemProps): React.JSX.Element => (
  <RadixMenu.RadioItem
    value={value}
    className={cn(itemClasses, ONE_LINE, toneClasses.default)}
    {...(leading === undefined ? {} : { textValue: leading.textValue })}
  >
    {leading?.node}
    {glyph === undefined ? null : <Icon name={glyph} />}
    <span className="flex-1">{children}</span>
    <RadixMenu.ItemIndicator>
      <Icon name="confirm" />
    </RadixMenu.ItemIndicator>
  </RadixMenu.RadioItem>
);

interface MenuCheckboxItemProps {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly children: React.ReactNode;
}

/**
 * A switch among several that are set together: it says *on* with a check (`aria-checked`, never only a tint) and
 * leaves the menu open, so a few can be set without opening it again. A choice of one among several is
 * `MenuRadioItem`, which closes it.
 */
export const MenuCheckboxItem = ({
  checked,
  onCheckedChange,
  children,
}: MenuCheckboxItemProps): React.JSX.Element => (
  <RadixMenu.CheckboxItem
    checked={checked}
    onCheckedChange={onCheckedChange}
    onSelect={(event) => {
      event.preventDefault();
    }}
    className={cn(itemClasses, ONE_LINE, toneClasses.default)}
  >
    <span className="flex-1">{children}</span>
    <RadixMenu.ItemIndicator>
      <Icon name="confirm" />
    </RadixMenu.ItemIndicator>
  </RadixMenu.CheckboxItem>
);

/**
 * A row of square choices that are glyphs rather than words — the quick reactions. Each is a
 * checkbox item, so one already chosen says so (`aria-checked`) and not only by its tint, and the
 * arrows along the row move along it as the arrows down a list do.
 */
export const MenuTiles = ({
  children,
  grid = false,
  label,
}: {
  readonly children: React.ReactNode;
  /** The group's name, where the tiles are one of several groups in the menu (an emoji picker's Faces). */
  readonly label?: string;
  /**
   * Eight to a row instead of one long row, and ↑ ↓ move a row (D-181): an emoji picker is a grid, and a
   * grid that only the sideways arrows can cross is a list in disguise. Radix's own ↑ ↓ would step one.
   */
  readonly grid?: boolean;
}): React.JSX.Element => (
  <div
    role="group"
    {...(label === undefined ? {} : { 'aria-label': label })}
    className={grid ? 'grid grid-cols-8 gap-1' : 'flex gap-1'}
    onKeyDown={(event) => {
      const step =
        event.key === 'ArrowRight'
          ? 1
          : event.key === 'ArrowLeft'
            ? -1
            : grid && event.key === 'ArrowDown'
              ? GRID_COLUMNS
              : grid && event.key === 'ArrowUp'
                ? -GRID_COLUMNS
                : 0;
      if (step === 0) return;
      const tiles = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]'),
      );
      const at = tiles.findIndex((tile) => tile === document.activeElement);
      const to = at + step;
      // Sideways wraps round the whole group; a row up from the first or down from the last stays put,
      // for Radix to carry on to what is above or below the grid.
      if (Math.abs(step) === GRID_COLUMNS && (to < 0 || to >= tiles.length)) return;
      tiles[(to + tiles.length) % tiles.length]?.focus();
      event.preventDefault();
      event.stopPropagation();
    }}
  >
    {children}
  </div>
);

/** How many tiles a grid has in a row. */
const GRID_COLUMNS = 8;

interface MenuTileProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onSelect: () => void;
  /** Told when it is reached, by the pointer or the keyboard. */
  readonly onHighlight?: () => void;
  /**
   * As wide as the cell it is in, square, instead of a fixed height: a grid of eight on a phone is
   * narrower than eight finger-tall tiles (the picker ran off the screen's edge).
   */
  readonly fill?: boolean;
  readonly children: React.ReactNode;
}

export const MenuTile = ({
  label,
  checked,
  onSelect,
  onHighlight,
  fill = false,
  children,
}: MenuTileProps): React.JSX.Element => (
  <RadixMenu.CheckboxItem
    aria-label={label}
    checked={checked}
    onSelect={onSelect}
    {...(onHighlight === undefined ? {} : { onFocus: onHighlight })}
    className={cn(
      'chosen-forced flex aspect-square cursor-pointer items-center justify-center rounded-md text-title data-[highlighted]:bg-surface-200 data-[state=checked]:bg-accent-subtle',
      fill ? 'w-full' : 'h-row max-narrow:h-touch',
    )}
  >
    <span aria-hidden="true">{children}</span>
  </RadixMenu.CheckboxItem>
);
