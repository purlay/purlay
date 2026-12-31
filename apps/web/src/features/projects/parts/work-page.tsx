/**
 * A Projects screen's frame (approved design, 2026-11-30): the work area on the page's tint (D-390), scrolling under nothing; its page padded 28
 * above, 32 at the sides, 48 below (20 / 16 / 40 on a narrow window, where a bar with the menu button and the screen's name
 * heads it, as the rail and the sidebar become a drawer).
 */
import { forwardRef, memo } from 'react';
import { cn } from '../../../ui/cn';
import { narrowBarClasses } from '../../../ui/page-head';
import { SCROLLS_ROWS } from '../../../ui/rows-clear';
import { NavToggle } from '../../shell/nav';
import { SCROLLING_PAGE } from './show-in-page';
import { BAND_PRESS } from './work-button';
import { useUndoKey } from './undo-key';
import { WorkToaster } from './work-toast';

/**
 * The narrow window's bar, and the toasts: memoised, so a screen that draws again for a change of its data (a status change
 * at 5 000 items, D-369) does not draw the menu button's tip and the toasts' stack again with it.
 */
const NarrowBar = memo(function NarrowBar({
  title,
}: {
  readonly title: string;
}): React.JSX.Element {
  return (
    <div className={cn('hidden shrink-0 max-narrow:flex print:hidden', narrowBarClasses)}>
      <NavToggle />
      {/* A screen reader has the name from the page: its heading, or the trail over it. */}
      <span aria-hidden="true" className="min-w-0 truncate text-empty-title">
        {title}
      </span>
    </div>
  );
});
const Toasts = memo(WorkToaster);

/** Cmd/Ctrl+Z on the screen, in a part of its own: a page is drawn again for its data, and the key is not heard anew for it. */
const UndoKey = memo(function UndoKey(): null {
  useUndoKey();
  return null;
});

/**
 * The keys reach into a list that may stand partly under the window's foot, on a page that scrolls (`floored`): the list
 * scrolls what has the focus into itself alone, so the whole list is brought into the page first. A pointer's focus moves
 * nothing under the pointer.
 */
export const showFocusedScroller = ({
  target,
  currentTarget,
}: {
  readonly target: Element;
  readonly currentTarget: Element;
}): void => {
  if (!target.matches(':focus-visible')) return;
  for (let at = target.parentElement; at !== null && at !== currentTarget; at = at.parentElement) {
    if (at.scrollHeight <= at.clientHeight) continue;
    if (!['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) continue;
    at.scrollIntoView({ block: 'nearest' });
    return;
  }
};

export const WorkPage = forwardRef<
  HTMLDivElement,
  {
    /** The screen's name on the narrow window's bar. */
    readonly title: string;
    readonly children: React.ReactNode;
    /** Drawn over the page, outside its scroll: the item panel, the bulk bar. */
    readonly overlays?: React.ReactNode;
    readonly className?: string;
    /**
     * The page holds a view that scrolls itself (a project's List and Board, drawn in windows): the page does not scroll,
     * and its content fills the height left under the head. `floored`, the view keeps a height of its own
     * (`viewRoomClasses`), and the page scrolls where the window has not that much left.
     */
    readonly fill?: boolean | 'floored';
  }
>(({ title, children, overlays, className, fill = false }, scroller) => (
  <div className="work-type work-surface relative flex min-h-0 min-w-0 flex-1 flex-col bg-table-page text-ink">
    <NarrowBar title={title} />
    <div
      ref={scroller}
      // One that fills is laid out by the height left to it: its views scroll their rows themselves.
      {...(fill === false ? SCROLLS_ROWS : {})}
      onFocus={fill === 'floored' ? showFocusedScroller : undefined}
      {...(fill === 'floored' ? SCROLLING_PAGE : {})}
      className={cn(
        'min-h-0 flex-1',
        fill === false && 'overflow-auto',
        fill === true && 'flex flex-col overflow-hidden',
        fill === 'floored' && 'flex flex-col overflow-x-hidden overflow-y-auto',
      )}
    >
      <div
        className={cn(
          'px-8 pt-7 max-narrow:px-4 max-narrow:pt-5',
          fill === false ? 'pb-12 max-narrow:pb-10' : 'flex min-h-0 flex-1 flex-col',
          className,
        )}
      >
        {children}
      </div>
    </div>
    {overlays}
    <Toasts />
    <UndoKey />
  </div>
));
WorkPage.displayName = 'WorkPage';

/**
 * The trail's way back to Projects over a page's title: 20 tall as words, pressed over a control's 32 round them, a finger's 44
 * on a phone (UX §13, WCAG 2.5.8).
 */
export const crumbLinkClasses = cn(
  BAND_PRESS,
  // Raised over what follows: the title under it would take what reaches below.
  'rounded-sm transition-colors duration-hover ease-standard after:-inset-x-0-5 hover:text-ink max-phone:after:z-raised',
);

/** A view's room under the head, on a page that fills `floored` (#1875). */
export const viewRoomClasses = 'relative mt-4 flex min-h-view-room flex-1 flex-col';
