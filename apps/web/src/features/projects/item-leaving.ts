/** What the screen does once an item has left the project from its panel, moved to another or deleted. */
import type { SnapshotItem } from '@purlay/types';
import { itemInSearch, withoutItem } from '../../router/project-addresses';
import { useLocationNow, useRoute } from '../../router/router-provider';
import { focusAfterClosing, takingItsPlace } from './panel-focus';
import { ancestorsOf } from './project-work';
import type { ProjectWork, WorkActions } from './views/project-views';

/**
 * Closes the panel of an item that has left, one of those `gone`, whichever panel shows it now: the person may have closed it, opened it again or gone
 * on to another item since it was asked, so it is the address that tells. In place of the address that named the item, so Back
 * goes to where the person was before it (#2475). The focus goes to the row that takes its place, else to its parent's.
 */
export const useLeaveItem = (
  work: ProjectWork,
  focusItem: WorkActions['focusItem'],
): ((gone: readonly SnapshotItem[]) => void) => {
  const { navigate, pathname } = useRoute();
  const locationNow = useLocationNow();
  return (gone): void => {
    const here = locationNow();
    const open = itemInSearch(here.search);
    const item = gone.find((each) => each.id === open);
    if (here.pathname !== pathname || item === undefined) return;
    navigate(`${pathname}${withoutItem(here.search)}`, { replace: true });
    const parents = ancestorsOf(work.items, item).map((each) => each.id);
    void focusAfterClosing(focusItem, [
      ...takingItsPlace(work.items, item),
      ...parents.toReversed(),
    ]);
  };
};
