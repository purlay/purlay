/** The foot of a list read a page at a time (D-532): the next page asked for, and said when it could not be read. */
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkButton } from '../parts/work-button';

export interface MorePages {
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly isFetchNextPageError: boolean;
  readonly error: unknown;
}

export const MoreItems = ({
  read,
  onMore,
}: {
  readonly read: MorePages;
  readonly onMore: () => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  if (!read.hasNextPage) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t-hairline border-table-divider px-4 py-3">
      {read.isFetchNextPageError ? (
        <span role="alert" className="text-meta text-pill-red-ink">
          {t('projects.mine.lists.moreFailed')} {describe(read.error)}
        </span>
      ) : null}
      <WorkButton
        tier="ghost"
        phone="touch"
        aria-disabled={read.isFetchingNextPage}
        onClick={() => {
          if (!read.isFetchingNextPage) onMore();
        }}
      >
        {t(
          read.isFetchingNextPage ? 'projects.mine.lists.loadingMore' : 'projects.mine.lists.more',
        )}
      </WorkButton>
    </div>
  );
};
