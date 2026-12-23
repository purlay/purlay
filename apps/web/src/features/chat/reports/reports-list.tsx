/**
 * The reports somebody may decide on (D-479): a workspace's, for its owners and admins, and every workspace's, for the
 * server's administrator. The server never lists a report about the reader. Each says what was reported, why and by whom, and
 * how long it has waited; the buttons do what already exists — delete the message, remove the member, suspend the account —
 * and then say on the report that it was done.
 */
import { useState } from 'react';
import type { ContentReport, ReportOutcome, ReportPage, ReportsQuery } from '@purlay/types';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { attachmentUrl } from '../../../data/attachment-url';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { families, keys } from '../../../data/keys';
import type { GlyphName } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { nameOf } from '../../../lib/author';
import { Button } from '../../../ui/button';
import { ConfirmDialog } from '../../../ui/confirm-dialog';
import { Select } from '../../../ui/select';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { useToast } from '../../../ui/toast';
import { SettingsCard, cardNoteClasses, cardRowClasses } from '../../settings/page';

/** Whose reports: a workspace's or the server's, with the action that is each one's own. */
export type ReportsScope =
  | { readonly kind: 'workspace'; readonly workspaceId: string }
  | { readonly kind: 'server'; readonly suspend: (userId: string) => Promise<void> };

type Status = NonNullable<ReportsQuery['status']>;

/** What one report can be decided as: the outcome, what its button says, and the question before one that is not undone. */
interface Choice {
  readonly outcome: ReportOutcome;
  readonly label: string;
  readonly glyph: GlyphName;
  readonly ask?: { readonly title: string; readonly body: string };
  /** What is done before it is written on the report; none where it is so already. */
  readonly first?: () => Promise<void>;
}

const useChoices = (scope: ReportsScope, report: ContentReport): readonly Choice[] => {
  const { t } = useI18n();
  const api = useApi();
  const { message, reported } = report;
  const name = nameOf(reported, t('user.erased'));
  const choices: Choice[] = [];
  if (message !== null)
    choices.push(
      message.deleted
        ? { outcome: 'message_deleted', label: t('reports.wasDeleted'), glyph: 'confirm' }
        : {
            outcome: 'message_deleted',
            label: t('reports.deleteMessage'),
            glyph: 'delete',
            ask: { title: t('message.deleteTitle'), body: t('message.deleteBodyModerated') },
          },
    );
  if (scope.kind === 'workspace')
    choices.push(
      report.reportedIsMember
        ? {
            outcome: 'member_removed',
            label: t('reports.removeMember'),
            glyph: 'close',
            ask: { title: t('reports.removeTitle', { name }), body: t('reports.removeBody') },
            first: async (): Promise<void> => {
              await api.removeMember(scope.workspaceId, reported.id);
            },
          }
        : { outcome: 'member_removed', label: t('reports.wasRemoved'), glyph: 'confirm' },
    );
  else
    choices.push(
      report.reportedIsSuspended
        ? { outcome: 'account_suspended', label: t('reports.wasSuspended'), glyph: 'confirm' }
        : {
            outcome: 'account_suspended',
            label: t('reports.suspend'),
            glyph: 'lock',
            ask: { title: t('reports.suspendTitle', { name }), body: t('reports.suspendBody') },
            first: async (): Promise<void> => {
              await scope.suspend(reported.id);
            },
          },
    );
  choices.push({ outcome: 'dismissed', label: t('reports.dismiss'), glyph: 'close' });
  return choices;
};

/** Where the reported message was: a public channel's name, else only what kind of place it is. */
const usePlace = (message: NonNullable<ContentReport['message']>): string => {
  const { t } = useI18n();
  if (message.channelName !== null)
    return t('reports.place.public', { channel: message.channelName });
  return t(message.place === 'direct_message' ? 'reports.place.direct' : 'reports.place.private');
};

const ReportedMessageView = ({
  message,
}: {
  readonly message: NonNullable<ContentReport['message']>;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const place = usePlace(message);
  return (
    <figure className="flex flex-col gap-1 rounded-md border-hairline border-border-subtle bg-surface-050 p-3">
      <blockquote className="whitespace-pre-wrap break-words text-body text-ink">
        {message.content === null
          ? t('reports.message.erased')
          : message.content === ''
            ? t('reports.message.wordless')
            : message.content}
      </blockquote>
      {message.attachments.length > 0 && (
        <ul className="flex flex-col gap-1">
          {message.attachments.map((file) => (
            <li key={file.id}>
              <a
                className="break-words text-label underline"
                href={attachmentUrl(file.id)}
                target="_blank"
                rel="noreferrer"
              >
                {file.fileName}
              </a>
            </li>
          ))}
        </ul>
      )}
      <figcaption className="text-label text-ink-muted">
        {[
          place,
          format.absolute(message.createdAt),
          ...(message.deleted ? [t('reports.message.deleted')] : []),
        ].join(' · ')}
      </figcaption>
    </figure>
  );
};

const ReportRow = ({
  scope,
  report,
}: {
  readonly scope: ReportsScope;
  readonly report: ContentReport;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const choices = useChoices(scope, report);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Choice | null>(null);
  const reported = nameOf(report.reported, t('user.erased'));

  const decide = async ({ outcome, first }: Choice): Promise<void> => {
    setBusy(true);
    try {
      await first?.();
      await api.decideReport(report.id, outcome);
      show({ message: t('reports.decided') });
    } catch (failure) {
      show({ message: `${t('reports.decideFailed')} ${describe(failure)}` });
    } finally {
      // Read again either way: what was done first may stand though the second was refused, and somebody else may have decided.
      await client.invalidateQueries({ queryKey: families.reports });
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 px-6 py-5 not-first:border-t-hairline border-border-subtle max-narrow:px-4">
      <div className="flex flex-col gap-1">
        <h3 className="break-words text-label font-semibold text-ink">
          {t(report.message === null ? 'reports.about.person' : 'reports.about.message', {
            name: reported,
          })}
        </h3>
        <p className="text-label text-ink-muted">
          {[
            t(`report.reason.${report.reason}`),
            report.reporter === null
              ? t('reports.byNobody')
              : t('reports.by', { name: nameOf(report.reporter, t('user.erased')) }),
            format.absolute(report.createdAt),
            ...(scope.kind === 'server' ? [report.workspace.name] : []),
          ].join(' · ')}
        </p>
        {report.overdue && (
          <p className="text-label font-semibold text-danger-text">{t('reports.overdue')}</p>
        )}
      </div>
      {report.message !== null && <ReportedMessageView message={report.message} />}
      {report.note !== '' && (
        <p className="whitespace-pre-wrap break-words text-body text-ink">
          {t('reports.note', { note: report.note })}
        </p>
      )}
      {report.decision === null ? (
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <Button
              key={choice.outcome}
              {...(choice.ask === undefined ? {} : { variant: 'danger' as const })}
              glyph={choice.glyph}
              disabled={busy}
              onClick={() => {
                if (choice.ask === undefined) void decide(choice);
                else setAsking(choice);
              }}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-label text-ink-muted">
          {[
            t(`reports.outcome.${report.decision.outcome}`),
            report.decision.by === null
              ? t('user.erased')
              : nameOf(report.decision.by, t('user.erased')),
            format.absolute(report.decision.at),
          ].join(' · ')}
        </p>
      )}
      {asking?.ask !== undefined && (
        <ConfirmDialog
          open
          onOpenChange={() => {
            setAsking(null);
          }}
          title={asking.ask.title}
          description={asking.ask.body}
          confirmLabel={asking.label}
          confirmGlyph={asking.glyph}
          onConfirm={() => {
            void decide(asking);
          }}
        />
      )}
    </li>
  );
};

export const ReportsList = ({ scope }: { readonly scope: ReportsScope }): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();
  const [status, setStatus] = useState<Status>('open');
  const list = useInfiniteQuery({
    queryKey: keys.reports(scope.kind === 'workspace' ? scope.workspaceId : 'server', status),
    queryFn: async ({ pageParam, signal }): Promise<ReportPage> => {
      const query = { status, ...(pageParam === undefined ? {} : { before: pageParam }) };
      return scope.kind === 'workspace'
        ? await api.workspaceReports(scope.workspaceId, query, signal)
        : await api.serverReports(query, signal);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const pages = list.data?.pages;
  const reports = pages?.flatMap((page) => page.data);
  const counts = pages?.[0];
  return (
    <SettingsCard
      title={t('reports.list')}
      {...(counts === undefined
        ? {}
        : {
            description: [
              t('reports.openCount', { count: counts.openCount }),
              ...(counts.overdueCount === 0
                ? []
                : [t('reports.overdueCount', { count: counts.overdueCount })]),
            ].join(' · '),
          })}
      actions={
        <Select
          aria-label={t('reports.show')}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value === 'closed' ? 'closed' : 'open');
          }}
        >
          <option value="open">{t('reports.show.open')}</option>
          <option value="closed">{t('reports.show.closed')}</option>
        </Select>
      }
    >
      {reports === undefined ? (
        list.isError ? (
          <div className={cardRowClasses}>
            <p role="alert" className="min-w-0 flex-1 text-body text-ink-muted">
              {describe(list.error)}
            </p>
            <Button
              onClick={() => {
                void list.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <div className={cardRowClasses}>
            <LoadingStatus label={t('reports.loading')}>
              <Skeleton className="w-members" />
            </LoadingStatus>
          </div>
        )
      ) : reports.length === 0 ? (
        <p className={cardNoteClasses}>
          {t(status === 'open' ? 'reports.none.open' : 'reports.none.closed')}
        </p>
      ) : (
        <ul>
          {reports.map((report) => (
            <ReportRow key={report.id} scope={scope} report={report} />
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <div className={cardRowClasses}>
          <Button
            busy={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            {t('reports.more')}
          </Button>
        </div>
      )}
    </SettingsCard>
  );
};
