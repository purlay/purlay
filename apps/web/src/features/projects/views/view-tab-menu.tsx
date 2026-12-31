/** A view's menu (`view-bar.tsx`): where it opens from and the menu itself. */
import { lengthPx } from '@purlay/tokens';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { MenuTrigger } from '../../../ui/menu-trigger';
import { WorkMenuContent } from '../parts/work-menu';

/** How far below the bar's line a view's menu opens. */
const MENU_STEP_PX = lengthPx['space-1'];

/** The part of a box a view's menu is placed from. */
interface Edge {
  readonly left: number;
  readonly bottom: number;
}

/** Where a view's menu opens, as Radix's offsets from the button that opens it. */
export interface TabMenuPlacement {
  readonly alignOffset: number;
  readonly sideOffset: number;
}

/**
 * A view's menu opens from its tab, as Asana's does and as a right-click on the tab opens it: its left edge under the tab's, a
 * step below the bar. Radix places it from the chevron, at the tab's far end and above the bar's line, so the offsets bring
 * it back; measured as it opens (D-388).
 */
export const tabMenuPlacement = (tab: Edge, trigger: Edge): TabMenuPlacement => ({
  alignOffset: tab.left - trigger.left,
  sideOffset: tab.bottom - trigger.bottom + MENU_STEP_PX,
});

export const UNDER_TRIGGER: TabMenuPlacement = { alignOffset: 0, sideOffset: MENU_STEP_PX };

/** A view's menu, opened from its chevron or, for another view, from its tab; either way it opens under the tab. */
export const TabMenu = ({
  open,
  onOpenChange,
  placement,
  label,
  trigger,
  tip,
  onClosed,
  children,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly placement: TabMenuPlacement;
  readonly label: string;
  readonly trigger: React.ReactElement;
  readonly tip?: string;
  readonly onClosed?: (personGone: boolean) => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <RadixMenu.Root open={open} onOpenChange={onOpenChange}>
    <MenuTrigger open={open} onOpenChange={onOpenChange} tip={tip}>
      {trigger}
    </MenuTrigger>
    <RadixMenu.Portal>
      <WorkMenuContent
        label={label}
        alignOffset={placement.alignOffset}
        sideOffset={placement.sideOffset}
        onClose={() => {
          onOpenChange(false);
        }}
        {...(onClosed === undefined
          ? {}
          : {
              onCloseAutoFocus: (event: Event): void => {
                const personGone = event.defaultPrevented;
                event.preventDefault();
                onClosed(personGone);
              },
            })}
      >
        {children}
      </WorkMenuContent>
    </RadixMenu.Portal>
  </RadixMenu.Root>
);
