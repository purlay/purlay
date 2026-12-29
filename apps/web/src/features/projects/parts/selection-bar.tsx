/**
 * The bar for chosen rows, one frame for the List and My work (design §6.34, G1.5b): how many are chosen, the screen's actions,
 * what a change could not do with Retry, and Clear. The screen brings its actions; the frame keeps what both share.
 *
 * - **Where:** at a desk it floats at the foot of the list, toast style; on a phone it is a sheet along the screen's foot, the
 *   count (or what could not be changed, with Retry) and Clear on its first line and the actions across the second, each a
 *   finger's 44 (`selection-actions.tsx`).
 * - **Said:** the count is said to a screen reader as it changes (a status region), and the toasts stand above the bar while it
 *   is shown (on a phone they come down from the top), so what a change says never covers the next control (r3 M2).
 * - **Whole at every width of a desk** (D-502): the actions its list has no room for go into "⋯" from the end, measured as the
 *   list is resized (`selection-fit.ts`). Clear never leaves, and a focus on a button that leaves goes with it to "⋯". On a phone
 *   "⋯" holds every action the sheet does not draw.
 * - **Beside the open item panel**, never over it: it stands in the middle of what the panel leaves of its list, and where that is
 *   nothing, under the panel with it (`beside-panel.ts`).
 * - **Escape** lets the chosen rows go from anywhere on the bar but an open menu or picker, which keeps its own.
 * - **What could not be changed** stays chosen: the bar says how many, and Retry sends the same change for them again.
 */
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lengthPx } from '@purlay/tokens';
import { useI18n } from '../../../i18n/i18n-provider';
import type { CountKey } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { OVER_TOASTS } from '../../../ui/over-toasts';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { barAtFoot } from '../../../ui/window-foot';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { tokenPixels } from '../views/row-parts';
import { roomBesidePanel, useRestingMouse } from './beside-panel';
import { useBoxResize } from './measured-fit';
import {
  ActionRuler,
  BarMore,
  FINGER_ICON,
  FINGER_PRESS,
  OnBar,
  type BarAction,
} from './selection-actions';
import { ALL_SHOWN, fitSelection, sameFit, type SelectionFit } from './selection-fit';
import { showInPage } from './show-in-page';
import { WorkButton, workButtonClasses, WorkIconButton } from './work-button';
import { WhereToastsStand } from './work-menu';

/**
 * How tall the bar is as a phone's sheet: two lines of 44 with 8 above, between and below. A list under it keeps this much
 * room at its foot while it is up, so its last rows can be reached.
 */
export const SHEET_HEIGHT = 'calc(2 * var(--size-touch) + 3 * var(--space-2))';

/**
 * The room a list keeps under its rows at a desk while the bar is up, in px: the bar's 48 (a 32 control, 8 above and below),
 * lifted 24 off the list's foot and 24 clear of its last row, so in a list that fits its rows the bar floats in a room of its own
 * and in a longer one the last rows scroll out from under it (D-449).
 */
export const barRoomPixels = (): number =>
  2 * tokenPixels('--space-6') + 2 * tokenPixels('--space-2') + tokenPixels('--size-control');

/** How far the bar stays from its list's sides, in px. */
const SIDE_PX = lengthPx['space-2'];

/**
 * The bar's `ref`. It floats at its list's foot, which in a short window stands past the window's: a page that scrolls is
 * scrolled to it, and then it says where it stands.
 */
const standInWindow = (bar: HTMLElement | null): (() => void) | undefined => {
  showInPage(bar);
  return barAtFoot(bar);
};

/** What the last change left undone: how many, and the same change again for them. */
export interface BarFailure {
  readonly count: number;
  /** What is said of them, by their count. */
  readonly words: CountKey;
  readonly onRetry: () => void;
}

const COUNT = 'mr-2 text-control font-semibold tabular-nums max-phone:mr-0 max-phone:flex-1';
const FAILURE =
  'ml-2 flex items-center gap-2 text-control text-pill-red-ink max-phone:ml-0 max-phone:flex-1';
const LINE = 'mx-1 h-5 w-hair bg-table-divider max-phone:hidden';

/** The list the bar floats over, whose frame clips it. A phone's sheet has none: it is placed in the window. */
const listOf = (bar: HTMLElement): Element | null => bar.offsetParent;

/** What of the bar is drawn, and where its middle stands from its list's left: `null` for the list's own middle. */
interface Standing {
  readonly fit: SelectionFit;
  readonly middle: number | null;
}

const WHOLE: Standing = { fit: ALL_SHOWN, middle: null };

const sameStanding = (a: Standing, b: Standing): boolean =>
  a.middle === b.middle && sameFit(a.fit, b.fit);

/** Reads the ruler: how the bar stands in the room the list leaves, or `null` where nothing is laid out, or nothing left. */
const readStanding = (bar: HTMLElement, ruler: HTMLElement, beside: boolean): Standing | null => {
  const list = listOf(bar);
  const whole = list?.clientWidth ?? 0;
  if (list === null || whole === 0) return null;
  const room = beside ? roomBesidePanel(list) : whole;
  if (room === 0) return null;
  return { fit: readFit(bar, ruler, room), middle: room === whole ? null : room / 2 };
};

const readFit = (bar: HTMLElement, ruler: HTMLElement, room: number): SelectionFit => {
  const width = (part: string): number =>
    ruler.querySelector(`[data-measure="${part}"]`)?.getBoundingClientRect().width ?? 0;
  const style = getComputedStyle(bar);
  const px = (length: string): number => Number.parseFloat(length) || 0;
  const failure = width('failure');
  return fitSelection({
    room: room - 2 * SIDE_PX - px(style.paddingLeft) - px(style.paddingRight),
    gap: px(style.columnGap),
    count: width('count'),
    actions: [...ruler.querySelectorAll<HTMLElement>('[data-measure-action]')].map((action) => ({
      id: action.dataset['measureAction'] ?? '',
      width: action.getBoundingClientRect().width,
      keeps: action.dataset['keeps'] !== undefined,
    })),
    more: width('icon'),
    failure: failure === 0 ? null : failure,
    end: [width('line'), width('icon')],
  });
};

/**
 * The action the focus is on: its button's, or that of the menu or the picker it opened, which goes with its button. "⋯" stands
 * for the first action it holds, or for the one whose picker it opened. `null` with the focus elsewhere.
 */
const focusedAction = (bar: HTMLElement, fit: SelectionFit): string | null => {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  const more = bar.querySelector<HTMLElement>('[data-bar-more]');
  const firstFolded = [...fit.folded].at(-1) ?? null;
  if (bar.contains(active))
    return active === more ? firstFolded : (active.dataset['barAction'] ?? null);
  if (active.closest(`.${OVER_TOASTS}`) === null) return null;
  const opener = bar.querySelector<HTMLElement>('[data-bar-action][data-state="open"]');
  if (opener !== null) return opener.dataset['barAction'] ?? null;
  return more?.dataset['state'] === 'open'
    ? firstFolded
    : (more?.dataset['picking'] ?? firstFolded);
};

/** The strip of the list the bar stands in at a desk, as wide as the list: where it may come to be. */
const stripOf = (bar: HTMLElement): DOMRect => {
  const { top, height } = bar.getBoundingClientRect();
  const list = (listOf(bar) ?? bar).getBoundingClientRect();
  return DOMRect.fromRect({ x: list.left, y: top, width: list.width, height });
};

/**
 * What of the bar its list has room for, and where it stands, read again as `drawn` (the words on it) changes, as the list is
 * resized and as the item panel opens or closes. The focus goes with a button that leaves the bar to "⋯", and back from a "⋯" that
 * is no longer needed to the first action it held. `offPhone` are the actions a phone's sheet does not draw, parted by spaces.
 */
const useStanding = (
  bar: React.RefObject<HTMLDivElement | null>,
  ruler: React.RefObject<HTMLDivElement | null>,
  drawn: string,
  { beside, offPhone }: { readonly beside: boolean; readonly offPhone: string },
): Standing => {
  const phone = usePhone(useContext(NarrowPortContext));
  const [standing, setStanding] = useState<Standing>(WHOLE);
  const taken = useRef<Standing>(WHOLE);
  const focused = useRef<string | null>(null);
  const read = useCallback((): Standing | null => {
    if (bar.current === null || ruler.current === null) return null;
    if (!phone) return readStanding(bar.current, ruler.current, beside);
    // A phone's sheet has its own two lines: which actions they draw is fixed.
    const folded = new Set(offPhone === '' ? [] : offPhone.split(' '));
    return { fit: { ...ALL_SHOWN, folded }, middle: null };
  }, [bar, ruler, phone, beside, offPhone]);
  const take = useCallback((): void => {
    const next = read();
    const was = taken.current;
    if (bar.current === null || next === null || sameStanding(was, next)) return;
    focused.current = focusedAction(bar.current, was.fit);
    taken.current = next;
    setStanding(next);
  }, [bar, read]);
  const { isIn } = useRestingMouse(take);
  const refit = useCallback((): void => {
    const opened = beside && taken.current.middle === null && !phone;
    // The panel has just opened: the bar does not come under the mouse that opened it.
    if (opened && bar.current !== null && isIn(stripOf(bar.current))) return;
    take();
  }, [bar, beside, phone, isIn, take]);
  const { fit } = standing;
  useLayoutEffect(() => {
    refit();
  }, [refit, drawn]);
  useBoxResize(bar, listOf, refit);
  useLayoutEffect(() => {
    const held = focused.current;
    focused.current = null;
    // Still on the page, the button kept the focus itself.
    if (held === null || document.activeElement !== document.body) return;
    const button =
      bar.current?.querySelector<HTMLElement>(`[data-bar-action="${CSS.escape(held)}"]`) ??
      bar.current?.querySelector<HTMLElement>('[data-bar-more]');
    button?.focus();
  }, [bar, fit]);
  return standing;
};

export const SelectionBar = ({
  count,
  label,
  onClear,
  failure,
  above,
  beside = false,
  waiting = false,
  actions,
}: {
  readonly count: number;
  /** The toolbar's name: the screen's ("Chosen items"). */
  readonly label: string;
  readonly onClear: () => void;
  readonly failure?: BarFailure | null;
  /** How far above its place at a desk it stands, in px: over the List's totals, so they stay in sight (spec §4.5). */
  readonly above?: number | undefined;
  /** Whether the item panel is open: the bar stands beside it, and never over it. */
  readonly beside?: boolean;
  /** While a change of the chosen rows runs: its actions say so and do nothing, keeping the focus. */
  readonly waiting?: boolean;
  /** What can be done to the chosen rows, in the bar's order. */
  readonly actions: readonly BarAction[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const counted = t('projects.list.selected', { count });
  // The status region is drawn empty and filled after: a region that arrives with its words is often not read out.
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    setSpoken(counted);
  }, [counted]);
  const failed = failure !== undefined && failure !== null && failure.count > 0 ? failure : null;
  const failedWords = failed === null ? null : t(failed.words, { count: failed.count });
  const bar = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const stand = useCallback((element: HTMLDivElement | null): (() => void) => {
    bar.current = element;
    const leave = standInWindow(element);
    return (): void => {
      bar.current = null;
      leave?.();
    };
  }, []);
  const { fit, middle } = useStanding(
    bar,
    ruler,
    [counted, failedWords, ...actions.map((action) => action.label)].join('\n'),
    {
      beside,
      offPhone: actions
        .filter((action) => action.onPhone !== true)
        .map((action) => action.id)
        .join(' '),
    },
  );
  const folded = actions.filter((action) => fit.folded.has(action.id));
  return (
    <div
      ref={stand}
      role="toolbar"
      aria-label={label}
      data-selection-bar=""
      style={{
        ...(above === undefined ? {} : { bottom: `calc(var(--space-6) + ${String(above)}px)` }),
        ...(middle === null ? {} : { left: middle }),
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        onClear();
      }}
      className={cn(
        'absolute bottom-6 left-1/2 flex -translate-x-1/2 animate-rise-in items-center gap-1 rounded-popover bg-table-surface py-2 pr-2 pl-4 whitespace-nowrap shadow-float-edge max-phone:fixed max-phone:inset-x-0 max-phone:bottom-0 max-phone:left-0 max-phone:translate-x-0 max-phone:flex-wrap max-phone:gap-2 max-phone:rounded-b-none max-phone:px-4 max-phone:py-2',
        // Under the open panel, which is an overlay.
        beside ? 'z-sticky' : 'z-popover',
      )}
    >
      {/* On a phone, and where the list has no room for both, what could not be changed takes the count's place: what stays
          chosen is exactly that. */}
      <span
        aria-hidden="true"
        className={cn(COUNT, failed !== null && 'max-phone:hidden', !fit.counted && 'hidden')}
      >
        {counted}
      </span>
      <div className="flex items-center gap-1 max-phone:order-last max-phone:w-full max-phone:gap-2">
        <WhereToastsStand.Provider value>
          {actions.map((action) =>
            fit.folded.has(action.id) ? null : (
              <OnBar key={action.id} action={action} waiting={waiting} />
            ),
          )}
          {folded.length === 0 ? null : <BarMore actions={folded} waiting={waiting} />}
        </WhereToastsStand.Provider>
      </div>
      {failed === null || !fit.told ? null : (
        <span className={FAILURE}>
          <span className="max-phone:flex-1">{failedWords}</span>
          <WorkButton
            tier="secondary"
            height="small"
            phone="touch"
            onClick={failed.onRetry}
            className={FINGER_PRESS}
          >
            {t('common.retry')}
          </WorkButton>
        </span>
      )}
      <span aria-hidden="true" className={LINE} />
      <WorkIconButton
        glyph="close"
        label={t('projects.list.clearSelection')}
        onClick={onClear}
        className={cn('max-phone:size-touch', FINGER_ICON)}
      />
      <VisuallyHidden>
        <span role="status">{spoken}</span>
      </VisuallyHidden>
      {/* What every part measures, out of sight and out of reach: the fit reads it, nobody else. Its box has no size, so what it
          holds never makes the list wider. */}
      <div
        ref={ruler}
        aria-hidden="true"
        inert
        className="pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden"
      >
        <div className="flex w-max">
          {/* Each in a box of its own: a margin is not in what a box measures. */}
          <span data-measure="count" className="inline-flex">
            <span className={COUNT}>{counted}</span>
          </span>
          {actions.map((action) => (
            <ActionRuler key={action.id} action={action} />
          ))}
          <span data-measure="icon" className={cn('size-control shrink-0', FINGER_ICON)} />
          {failed === null ? null : (
            <span data-measure="failure" className="inline-flex">
              <span className={FAILURE}>
                {failedWords}
                <span className={workButtonClasses('secondary', 'small')}>{t('common.retry')}</span>
              </span>
            </span>
          )}
          <span data-measure="line" className="inline-flex">
            <span className={LINE} />
          </span>
        </div>
      </div>
    </div>
  );
};
