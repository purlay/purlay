/**
 * The list while it is read: the toolbar's place, a search box's bar, and in the list's frame its column names' band, the first
 * group's heading and the rows, where they will stand, so the list does not drop when it lands (UX §9, D-441).
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { SkeletonBar, SkeletonRows } from '../parts/work-states';

export const MineWaiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <div aria-hidden="true" className="mt-4 flex items-center">
        <SkeletonBar className="h-control w-search rounded-md max-phone:h-touch max-phone:w-full" />
      </div>
      <div
        className={cn(
          TABLE_FRAME,
          'mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
        )}
      >
        {/* The column names' band (none on a phone) and the first group's heading, at their heights, empty. */}
        <div aria-hidden="true" className={cn('h-9 max-phone:hidden', TABLE_HEAD)} />
        <div
          aria-hidden="true"
          className="flex h-row-comfortable items-center px-3 max-phone:h-touch"
        >
          <SkeletonBar className="w-24" />
        </div>
        <SkeletonRows label={t('projects.mine.loading')} />
      </div>
    </>
  );
};
