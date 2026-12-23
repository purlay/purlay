/**
 * The head of a page, one for Chat's list pages and Projects' (#2353): the page's name, what is said under it, and what the
 * page can do on the right. It stands on the page itself, with no bar, no line and no glyph of its own; its place, the page's
 * inset, is its page's to give (`WorkPage` in Projects, `ListPage` in Chat). On a narrow window a bar over the page says the
 * name, and the page does not say it again: it has one heading, drawn or not, at every width.
 */
import type { Ref } from 'react';
import { Button, type ButtonProps } from './button';
import { cn } from './cn';

const titleClasses = 'm-0 text-page-title text-ink outline-none';

/** The page's title: 24/32 semibold, 20/28 on a phone. A page that waits keeps the title's line with it. */
export const pageTitleClasses = cn(titleClasses, 'text-balance max-phone:text-page-title-narrow');

/**
 * The bar a narrow window draws over a page, as the rail and the sidebar become a drawer: the menu button and the page's name, in
 * the navigation's tone. Every class waits for the narrow window, so a page's own head can become it.
 */
export const narrowBarClasses =
  'max-narrow:h-13 max-narrow:items-center max-narrow:gap-2 max-narrow:border-b-hairline max-narrow:border-nav-border max-narrow:bg-nav-surface max-narrow:pr-4 max-narrow:pl-2';

/**
 * The line a view's track stands on, a channel's header and Open questions' alike: one height (its line under it with it), one inset and one gap, with a side
 * of equal room before the track and after it. The track is then in one place on both, and choosing a view moves only its mark.
 */
export const viewsLineClasses =
  'flex h-header shrink-0 items-center gap-3 border-b-hairline pr-4 pl-6';
/** The room on either side of that track. */
export const viewsSideClasses = 'flex-1 basis-0';

const ledeClasses = 'text-control font-normal text-ink-muted max-narrow:hidden';

/** A page's title where it stands on the page. */
export const PageTitle = ({
  titleRef,
  barred = false,
  children,
}: {
  readonly titleRef?: Ref<HTMLHeadingElement> | undefined;
  /** The narrow window's bar says this very name: there the heading is a screen reader's alone. Paper has no bar, and shows it. */
  readonly barred?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <h1
    ref={titleRef}
    tabIndex={-1}
    className={cn(pageTitleClasses, barred && 'not-print:max-narrow:sr-only')}
  >
    {children}
  </h1>
);

/**
 * What a list page can do, in its head. On a narrow window's bar its words end where the page's do and its ring is whole beside
 * the window's edge; on a phone it leaves its glyph out, so the name beside it is not cut short.
 */
export const PageAction = (
  props: Omit<ButtonProps, 'variant' | 'className'>,
): React.JSX.Element => (
  <Button
    {...props}
    variant="ghost"
    className="max-narrow:-mx-2 max-narrow:px-2 max-phone:*:hidden"
  />
);

interface PageHeadProps {
  readonly title: string;
  readonly titleRef?: Ref<HTMLHeadingElement> | undefined;
  /** Under the title. */
  readonly children?: React.ReactNode;
  readonly actions?: React.ReactNode;
}

/** The head on its page, under the bar that says its name on a narrow window. */
export const PageHead = ({
  title,
  titleRef,
  children,
  actions,
}: PageHeadProps): React.JSX.Element => (
  <div className="flex items-start gap-4 max-phone:gap-2">
    <div className="min-w-0 flex-1">
      <PageTitle barred titleRef={titleRef}>
        {title}
      </PageTitle>
      {children}
    </div>
    {actions}
  </div>
);

interface BarredPageHeadProps extends PageHeadProps {
  /** The button that opens the drawer; it draws itself on a narrow window alone. */
  readonly menu: React.ReactNode;
  /** Beside the name on the narrow window's bar, where the view that carries it is not drawn. */
  readonly count?: React.ReactNode;
}

/** The name in a head that is the narrow window's bar itself, cut short rather than wrapped. */
const BarredTitle = ({
  title,
  titleRef,
  count,
}: Pick<BarredPageHeadProps, 'title' | 'titleRef' | 'count'>): React.JSX.Element => (
  <>
    <h1
      ref={titleRef}
      tabIndex={-1}
      className={cn(titleClasses, 'truncate max-narrow:text-empty-title')}
    >
      {title}
    </h1>
    {count !== undefined && count !== null && (
      <span className="hidden max-narrow:inline-flex">{count}</span>
    )}
  </>
);

/**
 * The same head, and on a narrow window the bar itself: the page says its name once, and its actions stay in reach while the
 * page scrolls under it. On a wide one the line under the name has the page's width, whatever the actions take (as the Overview's).
 */
export const BarredPageHead = ({
  title,
  titleRef,
  children,
  actions,
  menu,
  count,
}: BarredPageHeadProps): React.JSX.Element => (
  <header
    className={cn(
      'flex shrink-0 items-start gap-x-4 px-8 pt-7 narrow:flex-wrap max-narrow:sticky max-narrow:top-0 max-narrow:z-sticky max-narrow:pt-0',
      narrowBarClasses,
    )}
  >
    {menu}
    <div
      data-header-title=""
      className="min-w-0 flex-1 max-narrow:flex max-narrow:items-center max-narrow:gap-2"
    >
      <BarredTitle title={title} titleRef={titleRef} count={count} />
    </div>
    {children !== undefined && (
      <p className={cn(ledeClasses, 'order-last mt-1 w-full')}>{children}</p>
    )}
    {actions}
  </header>
);

/**
 * The head of a page that is one of a channel's views: its name on the line the channel's header has, so the views are where the
 * channel has them. It holds still over the page, as a channel's header does; scrolled, it would take the views with it.
 */
export const ViewsPageHead = ({
  title,
  titleRef,
  children,
  views,
  menu,
  count,
}: Omit<BarredPageHeadProps, 'actions'> & {
  readonly views: React.ReactNode;
}): React.JSX.Element => (
  <header className="shrink-0">
    <div className={cn(viewsLineClasses, 'border-transparent', narrowBarClasses)}>
      {menu}
      <div
        data-header-title=""
        className={cn(viewsSideClasses, 'flex min-w-0 items-center gap-2 narrow:*:ml-2')}
      >
        <BarredTitle title={title} titleRef={titleRef} count={count} />
      </div>
      {views}
      <div aria-hidden="true" className={cn(viewsSideClasses, 'max-narrow:hidden')} />
    </div>
    {children !== undefined && <p className={cn(ledeClasses, '-mt-2 px-8')}>{children}</p>}
  </header>
);
