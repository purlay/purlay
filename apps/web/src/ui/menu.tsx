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
import { cloneElement, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type GlyphName } from '../components/icon';
import { cn } from './cn';
import { Kbd } from './kbd';
import { MenuTrigger } from './menu-trigger';
import { useOpenUntilGone } from './use-open-until-gone';
import { VisuallyHidden } from './visually-hidden';

// Grows out of the control it opened from, and leaves a little faster (D-211). A long one scrolls inside the room the window
// leaves it (`max-h-menu-room`) rather than running past its edge, and says so (`ScrollCues`); an item the keyboard reaches
// is scrolled clear of the cue (`scroll-py-9`, the cue's height: its fade and its strip).
const contentClasses =
  'z-popover min-w-sidebar max-h-menu-room overflow-y-auto overscroll-contain scroll-py-9 rounded-popover border-hairline border-border-subtle bg-surface-100 p-1 shadow-float data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out';

/** What of a scrolling menu is out of sight: items above its top, items below its foot. */
export interface ScrollEdges {
  readonly above: boolean;
  readonly below: boolean;
}

const ALL_IN_SIGHT: ScrollEdges = { above: false, below: false };

/** Whole pixels only: a fraction of one is a zoomed window's rounding, not an item out of sight. */
export const scrollEdges = ({
  scrollTop,
  clientHeight,
  scrollHeight,
}: Pick<Element, 'scrollTop' | 'clientHeight' | 'scrollHeight'>): ScrollEdges => ({
  above: Math.floor(scrollTop) > 0,
  below: Math.ceil(scrollTop + clientHeight) < scrollHeight,
});

/**
 * One edge's sign: the items fade into a strip of the menu's own surface where a chevron points the way, so no item's words run
 * under the chevron. A press on the strip scrolls on, and never reaches the item the strip hides.
 */
const ScrollCue = ({
  edge,
  onPress,
}: {
  readonly edge: keyof ScrollEdges;
  readonly onPress: () => void;
}): React.JSX.Element => (
  <div
    data-scroll-cue={edge}
    className={cn(
      'pointer-events-none absolute inset-x-0 flex',
      // Past the menu's own padding, to its edge: a sticky line stops short of it.
      edge === 'above' ? '-top-1 flex-col-reverse' : '-bottom-1 flex-col',
    )}
  >
    <div
      className={cn(
        'h-3 from-transparent to-surface-100',
        edge === 'above' ? 'bg-linear-to-t' : 'bg-linear-to-b',
      )}
    />
    <div
      className="pointer-events-auto flex h-6 items-center justify-center bg-surface-100 text-ink-muted"
      onClick={onPress}
    >
      <Icon name={edge === 'above' ? 'more-above' : 'more-below'} size="sm" />
    </div>
  </div>
);

/**
 * A menu's items, and the sign at each edge that has more of them (D-466), as a long menu on a Mac shows its arrows. The signs
 * hang from sticky lines of no height, so they take no room. They are drawn for the eye: a screen reader is told of every item
 * already, and the keyboard's arrows reach each one.
 *
 * It is the menu's content, so it is mounted, and listens, only while the menu is open: a feed holds two closed menus a row.
 * Radix gives the menu its room after it is drawn, which the observer sees; the person's scrolling is the rest.
 */
const ScrollCues = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => {
  const top = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<ScrollEdges>(ALL_IN_SIGHT);
  const menuOf = (): Element | null => top.current?.closest('[role="menu"]') ?? null;
  useEffect(() => {
    const menu = menuOf();
    if (menu === null) return;
    const measure = (): void => {
      const next = scrollEdges(menu);
      setEdges((now) => (now.above === next.above && now.below === next.below ? now : next));
    };
    measure();
    menu.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(menu);
    return (): void => {
      menu.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);
  /** Half the menu's height: what was at the edge stays in sight. */
  const scrollOn = (direction: 1 | -1): void => {
    const menu = menuOf();
    if (menu !== null) menu.scrollTop += (direction * menu.clientHeight) / 2;
  };
  return (
    <>
      <div ref={top} aria-hidden="true" className="sticky top-0 h-0">
        {edges.above && (
          <ScrollCue
            edge="above"
            onPress={() => {
              scrollOn(-1);
            }}
          />
        )}
      </div>
      {children}
      <div aria-hidden="true" className="sticky bottom-0 h-0">
        {edges.below && (
          <ScrollCue
            edge="below"
            onPress={() => {
              scrollOn(1);
            }}
          />
        )}
      </div>
    </>
  );
};

// `rounded-row` inside the menu's `rounded-popover` and its 4px of padding: the item's corner follows the menu's.
const itemClasses =
  'flex h-control max-narrow:h-touch cursor-pointer items-center gap-2 rounded-row px-2 text-body data-[highlighted]:bg-surface-200 data-[disabled]:cursor-not-allowed data-[disabled]:text-ink-muted';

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

interface MenuItemProps {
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
  readonly tone?: keyof typeof toneClasses;
  readonly disabled?: boolean;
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

/** A row that is checked: a screen reader hears that what it opens is open. */
const CurrentRow = (
  props: React.ComponentProps<typeof RadixMenu.CheckboxItem>,
): React.JSX.Element => <RadixMenu.CheckboxItem {...props} checked />;

export const MenuItem = ({
  onSelect,
  glyph,
  shortcut,
  chosenByKey,
  tone = 'default',
  disabled = false,
  current = false,
  children,
}: MenuItemProps): React.JSX.Element => {
  // What the item opens is open: said with a check, and choosing it still closes the menu.
  const Row = current ? CurrentRow : RadixMenu.Item;
  return (
    <Row
      className={cn(itemClasses, toneClasses[tone])}
      onSelect={onSelect}
      disabled={disabled}
      {...(chosenByKey === true && shortcut !== undefined
        ? { 'data-menu-key': shortcut.toLocaleLowerCase('en'), 'aria-keyshortcuts': shortcut }
        : {})}
    >
      {glyph === undefined ? null : <Icon name={glyph} />}
      <span className="flex-1">{children}</span>
      {shortcut === undefined ? null : chosenByKey === true ? (
        // Its key is said as a key (aria-keyshortcuts), not read as a letter of its name.
        <span aria-hidden="true">
          <Kbd>{shortcut}</Kbd>
        </span>
      ) : (
        <Kbd>{shortcut}</Kbd>
      )}
      {current && <Icon name="confirm" />}
    </Row>
  );
};

interface MenuSubProps {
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

/** A submenu's open state and its place, worked out by `subPlacement` from the item that opens it, as it opens. */
export interface SubMenuState {
  readonly item: React.RefObject<HTMLDivElement | null>;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly placement: SubPlacement;
}

/** The one way every submenu (Chat's and Projects') decides where it opens. */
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
  return { item, open, onOpenChange, placement };
};

/**
 * A menu inside a menu: a group of choices that would crowd the menu it opens from, as a
 * submenu does in every desktop app. ArrowRight or Enter opens it and ArrowLeft closes it,
 * which is Radix's; the item stays highlighted while its submenu is open, so the eye can
 * follow where it came from. It never leaves the window: `subPlacement` decides, as it opens.
 */
export const MenuSub = ({ glyph, label, children }: MenuSubProps): React.JSX.Element => {
  const { item, open, onOpenChange, placement } = useSubMenu();
  return (
    <RadixMenu.Sub open={open} onOpenChange={onOpenChange}>
      <RadixMenu.SubTrigger
        ref={item}
        className={cn(itemClasses, toneClasses.default, 'data-[state=open]:bg-surface-200')}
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

const labelClasses = 'px-2 py-1 text-label text-ink-muted';

export const MenuLabel = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => <RadixMenu.Label className={labelClasses}>{children}</RadixMenu.Label>;

export const MenuSeparator = (): React.JSX.Element => (
  <RadixMenu.Separator className="my-1 border-t-hairline border-border-subtle" />
);

interface MenuRadioGroupProps {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** What the choices are about, drawn over them and said as their group's name (#1873). */
  readonly label?: string;
  readonly children: React.ReactNode;
}

export const MenuRadioGroup = ({
  value,
  onValueChange,
  label,
  children,
}: MenuRadioGroupProps): React.JSX.Element => {
  const labelId = useId();
  return (
    <RadixMenu.RadioGroup
      value={value}
      onValueChange={onValueChange}
      {...(label === undefined ? {} : { 'aria-labelledby': labelId })}
    >
      {label === undefined ? null : (
        <RadixMenu.Label id={labelId} className={labelClasses}>
          {label}
        </RadixMenu.Label>
      )}
      {children}
    </RadixMenu.RadioGroup>
  );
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
    className={cn(itemClasses, toneClasses.default)}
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
    className={cn(itemClasses, toneClasses.default)}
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
      'flex aspect-square cursor-pointer items-center justify-center rounded-md text-title data-[highlighted]:bg-surface-200 data-[state=checked]:bg-accent-subtle',
      fill ? 'w-full' : 'h-row max-narrow:h-touch',
    )}
  >
    <span aria-hidden="true">{children}</span>
  </RadixMenu.CheckboxItem>
);
