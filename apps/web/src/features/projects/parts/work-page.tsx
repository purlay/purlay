/**
 * A Projects screen's frame (approved design, 2026-11-30): the white work area, scrolling under nothing; its page padded 28
 * above, 32 at the sides, 48 below (20 / 16 / 40 on a narrow window, where a bar with the menu button and the screen's name
 * heads it, as the rail and the sidebar become a drawer).
 */
import { forwardRef, memo } from 'react';
import { cn } from '../../../ui/cn';
import { NavToggle } from '../../shell/nav';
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
    <div className="hidden h-13 shrink-0 items-center gap-2 border-b-hairline border-table-divider pr-4 pl-2 max-narrow:flex print:hidden">
      <NavToggle />
      <span className="min-w-0 truncate text-empty-title">{title}</span>
    </div>
  );
});
const Toasts = memo(WorkToaster);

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
     * and its content fills the height left under the head.
     */
    readonly fill?: boolean;
  }
>(({ title, children, overlays, className, fill = false }, scroller) => (
  <div className="work-type work-surface relative flex min-h-0 min-w-0 flex-1 flex-col bg-table-page text-ink">
    <NarrowBar title={title} />
    <div
      ref={scroller}
      className={cn('min-h-0 flex-1', fill ? 'flex flex-col overflow-hidden' : 'overflow-auto')}
    >
      <div
        className={cn(
          'px-8 pt-7 max-narrow:px-4 max-narrow:pt-5',
          fill ? 'flex min-h-0 flex-1 flex-col' : 'pb-12 max-narrow:pb-10',
          className,
        )}
      >
        {children}
      </div>
    </div>
    {overlays}
    <Toasts />
  </div>
));
WorkPage.displayName = 'WorkPage';

/** The page's head: its title and the line under it on the left, its actions on the right. */
export const PageHead = ({
  children,
  actions,
}: {
  readonly children: React.ReactNode;
  readonly actions?: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex items-start gap-4">
    <div className="min-w-0 flex-1">{children}</div>
    {actions === undefined ? null : (
      <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
    )}
  </div>
);

/** The page's title: 24/32 semibold, 20/28 on a phone. */
export const pageTitleClasses =
  'm-0 text-page-title text-balance text-ink outline-none max-phone:text-page-title-narrow';
