/**
 * The templates of a menu (D-516): they scroll by themselves, so what stands with them (the kinds, No template) is in sight
 * however many there are, and each edge with more past it says so as a long menu's does.
 */
import { Children } from 'react';
import { cn } from '../../../ui/cn';
import { SCROLLS_ITEMS, ScrollCues, WORK_GROUND } from '../../../ui/scroll-cues';

/** In a window too low for the menu these stay in sight, and the menu itself scrolls. */
const ROWS_THAT_STAY = 3;

export const TemplatesScroll = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  // Its padding is the sign's, which reaches past the items as in a menu's own, and takes no room.
  <div
    {...{ [SCROLLS_ITEMS]: '' }}
    className={cn(
      '-my-1 max-h-palette-list overflow-y-auto overscroll-contain scroll-py-9 py-1',
      Children.count(children) >= ROWS_THAT_STAY && 'min-h-24',
    )}
  >
    <ScrollCues ground={WORK_GROUND}>{children}</ScrollCues>
  </div>
);
