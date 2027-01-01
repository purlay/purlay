/**
 * The actions of the bar for chosen rows (`selection-bar.tsx`), each said once by its screen and drawn in either of two places:
 * as a button on the bar, or, where the list leaves it no room, as an entry of "⋯" (#2520). What it opens is the same in both: a
 * menu is a submenu there, a picker opens beside "⋯" once its menu has gone and gives the focus back to it, and Delete keeps its
 * red and its question.
 */
import { useId, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { ItemActionMenu, ItemMenuOpener } from './item-menu';
import { workButtonClasses, WorkButton, WorkIconButton } from './work-button';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';
import { WorkMenu, WorkMenuItem, WorkMenuLabel, WorkMenuSeparator, WorkMenuSub } from './work-menu';
import { useWorkToast } from './work-toast';

/** A bar's button while what it opens is open: the pressed fill, the keyboard's ring left for focus (addendum Q1). */
const OPEN_PRESSED = 'data-[state=open]:bg-button-press data-[state=open]:text-ink';

/**
 * A button while a change of the chosen rows runs: faint once the bar says so (`data-waits`), a moment after it began, so a quick
 * change does not blink.
 */
export const WAITS =
  'waits-forced aria-disabled:cursor-progress aria-disabled:bg-transparent [[data-waits]_&]:text-disabled-ink';

/**
 * At a desk a finger presses a button of the bar over 44, its look unchanged: the bar is 48 tall round its 32. On a phone the
 * buttons are drawn at it.
 */
export const FINGER_PRESS =
  'phone:coarse:relative phone:coarse:after:absolute phone:coarse:after:inset-x-0 phone:coarse:after:top-1/2 phone:coarse:after:h-touch phone:coarse:after:-translate-y-1/2';
/** An icon button of the bar, wide enough for a finger too. */
export const FINGER_ICON = cn(FINGER_PRESS, 'phone:coarse:w-touch');
/** A menu the bar opens, its entries a finger's 44 wherever a finger presses them. */
const FINGER_ENTRIES = 'coarse:[&_[role^=menuitem]]:min-h-touch';

/** Where a picker opened from "⋯" stands: held open from outside, the focus given back to "⋯". */
export interface FromMore {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Which asking it is, for a picker opened by being asked (`DayPicker`); none until it is asked for. */
  readonly asked: number | undefined;
  readonly more: () => HTMLElement | null;
}

export type BarAction = {
  readonly id: string;
  readonly label: string;
  readonly glyph: WorkGlyphName;
  /** The key that does it from a chosen row, said to a screen reader on its button; none where that key does nothing. */
  readonly shortcut?: string;
  /** The last to go into "⋯": what a person chooses rows for most. */
  readonly keeps?: boolean;
  /** Into "⋯" before the others where the bar has no room for all (`first`), or there at every width (`always`). */
  readonly folds?: 'first' | 'always';
  /** Drawn on a phone's sheet, a share of its second line; the others are in "⋯" there. */
  readonly onPhone?: boolean;
  /** Why it is not open to these rows, in words: it stays in its place, and says so to whoever reaches or presses it. */
  readonly off?: string | undefined;
} & (
  | {
      readonly kind: 'press';
      /** It takes something away: red on the bar and in "⋯". */
      readonly danger?: boolean;
      readonly onPress: () => void;
    }
  | {
      readonly kind: 'menu';
      readonly entries: React.ReactNode;
      /** A key that chooses an entry (a status's number): whether it was one. */
      readonly onKey?: (key: string) => boolean;
      readonly className?: string;
    }
  | {
      readonly kind: 'picker';
      /** The picker at `trigger`: its button on the bar, or, given `from`, the place of "⋯". */
      readonly picker: (trigger: React.ReactElement, from?: FromMore) => React.ReactNode;
    }
);

/** An action not open to the chosen rows: it looks as any disabled one does, and takes the focus so its reason is heard. */
const OFF =
  'aria-disabled:cursor-not-allowed aria-disabled:bg-transparent aria-disabled:text-disabled-ink';

const tierOf = (action: BarAction): 'ghost' | 'quiet' =>
  action.kind === 'press' && action.danger === true ? 'quiet' : 'ghost';

/** An action that opens a menu, on the bar. */
const MenuOnBar = ({
  action,
  waiting,
  trigger,
}: {
  readonly action: BarAction & { readonly kind: 'menu' };
  readonly waiting: boolean;
  readonly trigger: React.ReactElement;
}): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  return (
    <WorkMenu
      side="top"
      open={open}
      onOpenChange={(next) => {
        setOpen(next && !waiting);
      }}
      label={action.label}
      className={cn(FINGER_ENTRIES, action.className)}
      onKeyDown={(event) => {
        if (action.onKey?.(event.key) !== true) return;
        event.preventDefault();
        setOpen(false);
      }}
      trigger={trigger}
    >
      {action.entries}
    </WorkMenu>
  );
};

/**
 * An action not open to these rows, on the bar: its reason is its tip, read out with its name, and said on a press, as a finger
 * draws no tip.
 */
const OffOnBar = ({
  action,
  reason,
}: {
  readonly action: BarAction;
  readonly reason: string;
}): React.JSX.Element => {
  const { show } = useWorkToast();
  const said = useId();
  return (
    <>
      <Tooltip look="slip" side="top" content={reason}>
        <WorkButton
          tier={tierOf(action)}
          glyph={action.glyph}
          data-bar-action={action.id}
          aria-disabled
          aria-describedby={said}
          {...(action.onPhone === true ? { phone: 'touch' as const } : {})}
          onClick={() => {
            show({ tag: `off:${action.id}`, message: reason });
          }}
          className={cn(FINGER_PRESS, OFF, action.onPhone === true && 'max-phone:flex-1')}
        >
          {action.label}
        </WorkButton>
      </Tooltip>
      <span id={said} hidden>
        {reason}
      </span>
    </>
  );
};

/** An action on the bar. While a change of the chosen rows runs it waits: it says so and keeps the focus. */
export const OnBar = ({
  action,
  waiting,
}: {
  readonly action: BarAction;
  readonly waiting: boolean;
}): React.ReactNode => {
  const { shown } = useSingleKeys();
  if (action.off !== undefined) return <OffOnBar action={action} reason={action.off} />;
  const opens = action.kind !== 'press';
  const onClick = (event: React.MouseEvent): void => {
    // Prevented, a picker's button does not open it either.
    if (waiting) event.preventDefault();
    else if (action.kind === 'press') action.onPress();
  };
  const button = (
    <WorkButton
      tier={tierOf(action)}
      glyph={action.glyph}
      data-bar-action={action.id}
      aria-keyshortcuts={action.shortcut === undefined ? undefined : shown(action.shortcut)}
      aria-disabled={waiting ? true : undefined}
      {...(action.onPhone === true ? { phone: 'touch' as const } : {})}
      onClick={onClick}
      className={cn(
        FINGER_PRESS,
        WAITS,
        opens && OPEN_PRESSED,
        action.onPhone === true && 'max-phone:flex-1',
      )}
    >
      {action.label}
    </WorkButton>
  );
  if (action.kind === 'press') return button;
  if (action.kind === 'picker') return action.picker(button);
  return <MenuOnBar action={action} waiting={waiting} trigger={button} />;
};

/** An action's width for the fit: its button's box and words, nothing that can be pressed. */
export const ActionRuler = ({ action }: { readonly action: BarAction }): React.JSX.Element => (
  <span
    data-measure-action={action.id}
    data-keeps={action.keeps === true ? '' : undefined}
    data-folds={action.folds}
    className={workButtonClasses(tierOf(action))}
  >
    <WorkGlyph name={action.glyph} />
    {action.label}
  </span>
);

/** What a picker opened from "⋯" opens beside: the button's own place, nothing to see or press. */
const AT_MORE = <span aria-hidden="true" className="block size-full" />;

/** "⋯", with the actions the list leaves no room for, in the bar's order, under what the bar has no room to say. */
export const BarMore = ({
  actions,
  waiting,
  head,
  onRetry,
  tipless,
}: {
  readonly actions: readonly BarAction[];
  readonly waiting: boolean;
  /** On a phone's sheet a tip of "⋯", given the focus back, would lie over Clear above it (#2772). */
  readonly tipless: boolean;
  /** How many are chosen, or what could not be changed; `null` where the bar says it. */
  readonly head: string | null;
  /** The last change again for those it left undone, where the bar has no room for its button. */
  readonly onRetry: (() => void) | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const held = actions.map((action) => action.id).join(' ');
  // Open with the actions it held then: as one of them goes back on the bar or comes from it, the menu closes.
  const [openWith, setOpenWith] = useState<string | null>(null);
  if (openWith !== null && openWith !== held) setOpenWith(null);
  const [picking, setPicking] = useState<{
    readonly id: string;
    readonly n: number;
    readonly open: boolean;
  } | null>(null);
  // Its action back on the bar, the asking is over: the picker would open by itself when the action is next in "⋯".
  if (picking !== null && !actions.some((action) => action.id === picking.id)) setPicking(null);
  const label = t('projects.panel.more');
  const fromMore = (id: string): FromMore => ({
    open: picking?.id === id && picking.open,
    asked: picking?.id === id ? picking.n : undefined,
    onOpenChange: (next): void => {
      setPicking((was) => (was?.id === id ? { ...was, open: next } : was));
    },
    more: () => button.current,
  });
  const entryOf = (action: BarAction): React.JSX.Element => {
    if (action.off !== undefined)
      return (
        <WorkMenuItem key={action.id} glyph={action.glyph} disabled description={action.off}>
          {action.label}
        </WorkMenuItem>
      );
    if (action.kind === 'menu')
      return (
        <WorkMenuSub
          key={action.id}
          glyph={action.glyph}
          label={action.label}
          className={cn(FINGER_ENTRIES, action.className)}
          onKeyDown={(event) => {
            if (action.onKey?.(event.key) !== true) return;
            event.preventDefault();
            setOpenWith(null);
          }}
        >
          {action.entries}
        </WorkMenuSub>
      );
    return (
      <ItemMenuOpener
        key={action.id}
        glyph={action.glyph}
        danger={action.kind === 'press' && action.danger === true}
        onOpen={() => {
          if (action.kind === 'picker') {
            setPicking((was) => ({ id: action.id, n: (was?.n ?? 0) + 1, open: true }));
            return;
          }
          // What it asks (Delete's question) gives the focus back to what had it.
          button.current?.focus();
          action.onPress();
        }}
      >
        {action.label}
      </ItemMenuOpener>
    );
  };
  return (
    <span className="relative inline-flex">
      {/* A grid, so what a picker draws at its anchor fills it and the picker opens from the button's edge. */}
      <span className="pointer-events-none absolute inset-0 grid">
        {actions.map((action) =>
          action.kind === 'picker' && action.off === undefined ? (
            <span key={action.id} className="col-start-1 row-start-1 grid">
              {action.picker(AT_MORE, fromMore(action.id))}
            </span>
          ) : null,
        )}
      </span>
      <ItemActionMenu
        label={label}
        side="top"
        modal
        open={openWith !== null}
        onOpenChange={(next) => {
          setOpenWith(next && !waiting ? held : null);
        }}
        className={FINGER_ENTRIES}
        trigger={
          <WorkIconButton
            ref={button}
            glyph="more"
            label={label}
            tipless={tipless}
            data-bar-more=""
            data-picking={picking?.id}
            aria-disabled={waiting ? true : undefined}
            className={cn(FINGER_ICON, WAITS, 'max-phone:size-touch')}
          />
        }
      >
        {head === null ? null : <WorkMenuLabel>{head}</WorkMenuLabel>}
        {onRetry === undefined ? null : (
          <>
            <ItemMenuOpener
              glyph="refresh"
              onOpen={() => {
                button.current?.focus();
                onRetry();
              }}
            >
              {t('common.retry')}
            </ItemMenuOpener>
            <WorkMenuSeparator />
          </>
        )}
        {actions.map(entryOf)}
      </ItemActionMenu>
    </span>
  );
};
