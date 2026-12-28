/** A card of All unreads while its messages are not there (#2619). */
import { CATCH_UP_PAGE } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { TO_COME } from './held-place';

/** As tall as a line of text, and as wide as nothing. */
const LINE = '\u200b';

/** The shape of a message of one line, as tall as one: its avatar, its author line, its words and its link (`UX.md` §8). */
const LineShape = (): React.JSX.Element => (
  <span className="flex gap-3 border-border-subtle px-5 py-3 not-first:border-t-hairline max-narrow:px-4">
    <span className="block size-avatar shrink-0 rounded-row bg-surface-200" />
    <span className="block min-w-0 flex-1">
      <span className="flex items-center text-label">
        {LINE}
        <Skeleton className="w-1/3" />
      </span>
      <span className="flex items-center text-body">
        {LINE}
        <Skeleton className="w-3/4" />
      </span>
      <span className="mt-2 flex items-center text-caption max-narrow:min-h-touch">
        {LINE}
        <Skeleton className="w-20" />
      </span>
    </span>
  </span>
);

/**
 * What stands in a card until its messages are there: room for as many rows as will come, so that little moves when they do.
 * Said to be loading once it is; until the card is near nothing is under way, and one row is drawn, the rest is its height
 * again: hundreds of cards may wait.
 */
export const LinesToCome = ({
  count,
  loading,
}: {
  readonly count: number;
  readonly loading: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const rows = Math.min(count, CATCH_UP_PAGE);
  const shapes = (
    <span
      aria-hidden="true"
      className="grid"
      style={{ gridTemplateRows: `repeat(${String(rows)}, 1fr)` }}
    >
      {Array.from({ length: loading ? rows : 1 }, (_, row) => (
        <LineShape key={row} />
      ))}
    </span>
  );
  return (
    <li {...{ [TO_COME]: '' }}>
      {loading ? (
        <LoadingStatus label={t('unreads.loading')}>{shapes}</LoadingStatus>
      ) : (
        <>
          {shapes}
          <VisuallyHidden>{t('unreads.notLoaded')}</VisuallyHidden>
        </>
      )}
    </li>
  );
};
