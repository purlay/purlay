/**
 * The bar a screen with no header of its own shows on a narrow window, so the sidebar is
 * never out of reach: a screen that is still loading, a channel that is not there, a workspace
 * with nothing joined yet.
 *
 * Wide, the sidebar is always on screen and this draws nothing (`hidden`); narrow, it is the
 * toggle in the strip the screen will have, so neither the toggle nor what is below it moves when
 * the real one arrives (#2353): a conversation's header, or the bar of a page (`ui/page-head`).
 */
import { cn } from '../../ui/cn';
import { narrowBarClasses } from '../../ui/page-head';
import { NavToggle } from './nav';

export const ScreenBar = ({
  of = 'conversation',
}: {
  readonly of?: 'conversation' | 'page';
}): React.JSX.Element => (
  <header
    className={cn(
      'hidden shrink-0 max-narrow:flex',
      of === 'page'
        ? narrowBarClasses
        : 'h-header items-center border-b-hairline border-border-subtle px-4',
    )}
  >
    <NavToggle />
  </header>
);
