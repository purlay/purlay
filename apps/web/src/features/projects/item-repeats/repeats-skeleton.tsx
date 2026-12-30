/** The list of a project's repeats while it is read (D-521), in a row's own shape: its drawing, its three lines and its menu's button. */
import { useI18n } from '../../../i18n/i18n-provider';
import { LoadingStatus } from '../../../ui/skeleton';
import { SkeletonBar } from '../parts/work-states';

const TITLES = ['w-54/100', 'w-72/100', 'w-46/100'] as const;

export const RepeatsSkeleton = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus
      label={t('projects.itemRepeats.list.loading')}
      className="mt-4 border-t-hairline border-table-divider"
    >
      {TITLES.map((title) => (
        <span
          key={title}
          aria-hidden="true"
          data-skeleton-row=""
          className="flex min-h-14 items-start gap-3 border-b-hairline border-table-divider py-3"
        >
          <SkeletonBar className="size-4 shrink-0 rounded-sm" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <SkeletonBar className={title} />
            <SkeletonBar className="w-2/3" />
            <SkeletonBar className="w-1/2" />
          </span>
          <SkeletonBar className="size-7 shrink-0 rounded-control" />
        </span>
      ))}
    </LoadingStatus>
  );
};
