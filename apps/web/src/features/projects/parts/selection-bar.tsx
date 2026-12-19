/**
 * The bar for chosen rows, one frame for the List and My work (design §6.34, G1.5b): how many are chosen, the screen's actions,
 * what a change could not do with Retry, and Clear. The screen brings its actions; the frame keeps what both share.
 *
 * - **Where:** at a desk it floats at the foot of the list, toast style; on a phone it is a sheet along the screen's foot, the
 *   count (or what could not be changed, with Retry) and Clear on its first line and the actions across the second, each a
 *   finger's 44 (`BAR_ACTION`).
 * - **Said:** the count is said to a screen reader as it changes (a status region), and the toasts stand above the bar while it
 *   is shown (on a phone they come down from the top), so what a change says never covers the next control (r3 M2).
 * - **Escape** lets the chosen rows go from anywhere on the bar but an open menu or picker, which keeps its own.
 * - **What could not be changed** stays chosen: the bar says how many, and Retry sends the same change for them again.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { tokenPixels } from '../views/row-parts';
import { WorkButton, WorkIconButton } from './work-button';
import { useToastsAboveBar } from './work-toast';

/** A bar's button while what it opens is open: the pressed fill, the keyboard's ring left for focus (addendum Q1). */
export const OPEN_PRESSED = 'data-[state=open]:bg-button-press data-[state=open]:text-ink';

/** An action of the bar on a phone: a share of the sheet's second line. Its height is the button's `touch` (`WorkButton`). */
export const BAR_ACTION = 'max-phone:flex-1';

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

/** What the last change left undone: how many, and the same change again for them. */
export interface BarFailure {
  readonly count: number;
  readonly onRetry: () => void;
}

/**
 * How far a desk's bar's top stands above the page's foot, in px, measured: it floats at the foot of the list it belongs to,
 * which ends above the page's foot when the list is short (D-449), and moves as that list grows or the window changes. 0 for a
 * phone's sheet, under which the toasts do not stand.
 */
const useTopAboveFoot = (bar: React.RefObject<HTMLDivElement | null>): number => {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const element = bar.current;
    if (element === null) return;
    // The list the bar floats in changes its height (rows chosen, added, folded), or the window its size.
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            read();
          });
    const read = (): void => {
      // The box the bar is placed in: the list's box at a desk, none for a phone's sheet (fixed). Read each time, as a
      // window made narrower or wider turns the bar into a sheet or back; a box already observed is not observed twice.
      // Where nothing is laid out (a test's document) there is no box either.
      const box = element.offsetParent;
      if (!(box instanceof Element)) {
        setTop(0);
        return;
      }
      observer?.observe(box);
      // By its place in its box, not its drawn box: it rises in from a little lower as it shows.
      const top = box.getBoundingClientRect().top + element.offsetTop;
      setTop(Math.max(0, Math.round(window.innerHeight - top)));
    };
    read();
    window.addEventListener('resize', read);
    return (): void => {
      observer?.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [bar]);
  return top;
};

export const SelectionBar = ({
  count,
  label,
  onClear,
  failure,
  above,
  children,
}: {
  readonly count: number;
  /** The toolbar's name: the screen's ("Chosen items"). */
  readonly label: string;
  readonly onClear: () => void;
  readonly failure?: BarFailure | null;
  /** How far above its place at a desk it stands, in px: over the List's totals, so they stay in sight (spec §4.5). */
  readonly above?: number | undefined;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  useToastsAboveBar(useTopAboveFoot(bar));
  const counted = t('projects.list.selected', { count });
  // The status region is drawn empty and filled after: a region that arrives with its words is often not read out.
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    setSpoken(counted);
  }, [counted]);
  const failed = failure !== undefined && failure !== null && failure.count > 0 ? failure : null;
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={label}
      data-selection-bar=""
      style={
        above === undefined ? undefined : { bottom: `calc(var(--space-6) + ${String(above)}px)` }
      }
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        onClear();
      }}
      className="absolute bottom-6 left-1/2 z-popover flex -translate-x-1/2 animate-rise-in items-center gap-1 rounded-popover bg-table-surface py-2 pr-2 pl-4 whitespace-nowrap shadow-float-edge max-phone:fixed max-phone:inset-x-0 max-phone:bottom-0 max-phone:left-0 max-phone:translate-x-0 max-phone:flex-wrap max-phone:gap-2 max-phone:rounded-b-none max-phone:px-4 max-phone:py-2"
    >
      {/* On a phone what could not be changed takes the count's place: what stays chosen is exactly that. */}
      <span
        aria-hidden="true"
        className={cn(
          'mr-2 text-control font-semibold tabular-nums max-phone:mr-0 max-phone:flex-1',
          failed !== null && 'max-phone:hidden',
        )}
      >
        {counted}
      </span>
      <div className="flex items-center gap-1 max-phone:order-last max-phone:w-full max-phone:gap-2">
        {children}
      </div>
      {failed === null ? null : (
        <span className="ml-2 flex items-center gap-2 text-control text-pill-red-ink max-phone:ml-0 max-phone:flex-1">
          <span className="max-phone:flex-1">
            {t('projects.bulk.failedLeft', { count: failed.count })}
          </span>
          <WorkButton tier="secondary" height="small" phone="touch" onClick={failed.onRetry}>
            {t('common.retry')}
          </WorkButton>
        </span>
      )}
      <span aria-hidden="true" className="mx-1 h-5 w-hair bg-table-divider max-phone:hidden" />
      <WorkIconButton
        glyph="close"
        label={t('projects.list.clearSelection')}
        onClick={onClear}
        className="max-phone:size-touch"
      />
      <VisuallyHidden>
        <span role="status">{spoken}</span>
      </VisuallyHidden>
    </div>
  );
};
