/** The Templates window's list while it is read (D-516), in a row's own shape: its drawing, its two lines and its button. */
import { useI18n } from '../../../i18n/i18n-provider';
import { LoadingStatus } from '../../../ui/skeleton';
import { SkeletonBar } from '../parts/work-states';

const NAMES = ['w-54/100', 'w-72/100', 'w-46/100', 'w-64/100'] as const;

export const TemplatesSkeleton = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus
      label={t('projects.itemTemplates.loading')}
      className="mt-4 border-t-hairline border-table-divider"
    >
      {NAMES.map((name) => (
        <span
          key={name}
          aria-hidden="true"
          data-skeleton-row=""
          className="flex min-h-14 items-center gap-3 border-b-hairline border-table-divider py-2"
        >
          <SkeletonBar className="size-4 shrink-0 rounded-sm" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <SkeletonBar className={name} />
            <SkeletonBar className="w-20" />
          </span>
          <SkeletonBar className="h-7 w-14 shrink-0 rounded-control" />
        </span>
      ))}
    </LoadingStatus>
  );
};
