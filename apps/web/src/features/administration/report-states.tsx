import type { UseQueryResult } from '@tanstack/react-query';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';

/** One read the problems card is made of. */
export interface ProblemSource {
  readonly name: string;
  readonly query: UseQueryResult;
}

/** The reads that failed, each with its own try again. */
export const ReadErrors = ({
  sources,
}: {
  readonly sources: readonly ProblemSource[];
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {sources.map(
        ({ name, query }) =>
          query.isError && (
            <div key={name} className="flex flex-wrap items-center gap-3 px-6 py-3 max-narrow:px-4">
              <p role="alert" className="text-body text-danger-text">
                {t('admin.problems.readError', { source: name })}
              </p>
              <Button
                busy={query.isFetching}
                onClick={() => {
                  void query.refetch();
                }}
              >
                {t('common.retry')}
              </Button>
            </div>
          ),
      )}
    </>
  );
};

/** When each report that says so was taken. */
export const CheckedAt = ({
  reports,
}: {
  readonly reports: readonly {
    readonly name: string;
    readonly query: UseQueryResult<{ readonly checkedAt: string }>;
  }[];
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <div className="flex flex-col gap-1 border-t-hairline border-border-subtle px-6 py-4 max-narrow:px-4">
      {reports.map(
        ({ name, query }) =>
          query.data !== undefined && (
            <p key={name} className="text-caption text-ink-muted">
              {name} · {t('admin.checked', { when: format.absolute(query.data.checkedAt) })}
            </p>
          ),
      )}
    </div>
  );
};
