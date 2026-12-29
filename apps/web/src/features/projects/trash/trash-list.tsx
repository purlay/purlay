/**
 * The deletions of a trash, in the table the ideas are in: the column names on their band, a row a deletion, more at its foot. A
 * row that leaves, by the person's own act or by somebody else's, gives the focus it had to the same act of the row beside it,
 * else to the page's title; focus that is elsewhere stays where it is.
 */
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import {
  itemKeyOf,
  type ProjectDetail,
  type TrashEntry,
  type TrashPage,
  type User,
} from '@purlay/types';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useMembers } from '../../../data/queries';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { isNowhere } from '../../../ui/focus-home';
import { LoadingStatus } from '../../../ui/skeleton';
import { useWorkspace } from '../../shell/workspace';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkButton } from '../parts/work-button';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { SkeletonBar } from '../parts/work-states';
import { knownPeople } from '../projects-api';
import { usePurgeDeletion, useRestoreDeletion } from '../trash-acts';
import { useWorkspaceDays } from '../workspace-days';
import { besideGone, daysLeft, type TrashAct } from './trash-model';
import { TRASH_COL, TrashRow } from './trash-row';

const FRAME = cn(
  TABLE_FRAME,
  '@container/trash mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-x-transparent',
);

const Head = ({ keyed }: { readonly keyed: boolean }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex h-9 items-center gap-3 px-4 text-fine-loose font-medium whitespace-nowrap text-ink-secondary trash-stacked:hidden',
        TABLE_HEAD,
      )}
    >
      {keyed ? <span className={TRASH_COL.key} /> : null}
      <span className="min-w-0 flex-1">{t('projects.trash.column.item')}</span>
      <span className={TRASH_COL.by}>{t('projects.trash.column.deletedBy')}</span>
      <span className={TRASH_COL.at}>{t('projects.trash.column.deletedAt')}</span>
      <span className={TRASH_COL.left}>{t('projects.trash.column.left')}</span>
      <span className={TRASH_COL.acts} />
    </div>
  );
};

/** The titles' bars while the table is read, of uneven lengths as titles are. */
const TITLE_BARS = ['w-1/2', 'w-2/5', 'w-3/5', 'w-1/3'] as const;

/** The table while it is read, its rows as tall as they will be, so nothing moves when they land. */
export const TrashWaiting = ({ keyed }: { readonly keyed: boolean }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className={FRAME}>
      <Head keyed={keyed} />
      <LoadingStatus label={t('projects.trash.loading')}>
        {TITLE_BARS.map((bar) => (
          <span
            key={bar}
            aria-hidden="true"
            className="flex h-12 items-center gap-3 border-table-divider trash-stacked:h-20 max-phone:h-24 px-4 not-first:border-t-hairline"
          >
            {keyed ? (
              <span className={cn(TRASH_COL.key, 'trash-stacked:hidden')}>
                <SkeletonBar className="w-12" />
              </span>
            ) : null}
            <span className="min-w-0 flex-1">
              <SkeletonBar className={bar} />
            </span>
            <span className={cn(TRASH_COL.by, 'trash-stacked:hidden')}>
              <SkeletonBar className="w-24" />
            </span>
            <span className={cn(TRASH_COL.at, 'trash-stacked:hidden')}>
              <SkeletonBar className="w-14" />
            </span>
            <span className={cn(TRASH_COL.left, 'trash-stacked:hidden')}>
              <SkeletonBar className="w-10" />
            </span>
            <span className={cn(TRASH_COL.acts, 'trash-stacked:hidden')} />
          </span>
        ))}
      </LoadingStatus>
    </div>
  );
};

/** The focus of a row that has left goes to the row beside it; what it was on is kept as the focus moves among the rows. */
const useFocusOfGone = (
  list: RefObject<HTMLElement | null>,
  title: RefObject<HTMLElement | null>,
  entries: readonly TrashEntry[],
): ((event: React.FocusEvent<HTMLElement>) => void) => {
  const last = useRef<{ readonly id: string; readonly act: string } | null>(null);
  const drawn = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    const before = drawn.current;
    const now = entries.map((entry) => entry.deletionId);
    drawn.current = now;
    const was = last.current;
    if (was === null || now.includes(was.id) || !before.includes(was.id)) return;
    last.current = null;
    if (!isNowhere()) return;
    const [beside] = besideGone(before, now, was.id).flatMap((id) => {
      const row = list.current?.querySelector(`[data-deletion="${id}"]`);
      const act =
        row?.querySelector<HTMLElement>(`[data-act="${was.act}"]`) ??
        row?.querySelector<HTMLElement>('[data-act]');
      return act == null ? [] : [act];
    });
    focusOnArrival(beside ?? title.current);
  }, [entries, list, title]);
  // The table goes with its last row, the empty page in its place: once that is drawn, its title has the focus the row had.
  useLayoutEffect(
    () => (): void => {
      const heading = title.current;
      if (last.current === null || heading === null) return;
      queueMicrotask(() => {
        if (heading.isConnected && isNowhere()) focusOnArrival(heading);
      });
    },
    [title],
  );
  return (event) => {
    const act = event.target.closest<HTMLElement>('[data-act]');
    const id = act?.closest<HTMLElement>('[data-deletion]')?.dataset['deletion'];
    last.current = act === null || id === undefined ? null : { id, act: act.dataset['act'] ?? '' };
  };
};

export const TrashList = ({
  trash,
  project,
  noProject,
  title,
}: {
  readonly trash: UseInfiniteQueryResult<InfiniteData<TrashPage, string | undefined>>;
  readonly project: ProjectDetail | undefined;
  readonly noProject: boolean;
  /** The page's title, which has the focus once the last row has left. */
  readonly title: RefObject<HTMLHeadingElement | null>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const describe = useDescribeFailure();
  const { dayOf } = useWorkspaceDays();
  const members = useMembers(workspace.id).data;
  const restore = useRestoreDeletion();
  const purge = usePurgeDeletion();
  const [asking, setAsking] = useState<TrashEntry | null>(null);
  const entries = useMemo(() => trash.data?.pages.flatMap((page) => page.data) ?? [], [trash.data]);
  const byId = useMemo(() => {
    const known = knownPeople(members, project?.people);
    return known && new Map<string, User>(known.map((user) => [user.id, user]));
  }, [members, project]);
  const list = useRef<HTMLUListElement>(null);
  const onFocus = useFocusOfGone(list, title, entries);
  // A second press while the first is on its way asks for nothing.
  const underWay = useRef(new Set<string>());
  const run = useCallback(
    async (entry: TrashEntry, act: (entry: TrashEntry) => Promise<boolean>): Promise<void> => {
      if (underWay.current.has(entry.deletionId)) return;
      underWay.current.add(entry.deletionId);
      await act(entry);
      underWay.current.delete(entry.deletionId);
    },
    [],
  );
  const latest = useRef({ restore });
  latest.current = { restore };
  const onAct = useCallback(
    (act: TrashAct, entry: TrashEntry): void => {
      if (act === 'purge') setAsking(entry);
      else void run(entry, latest.current.restore);
    },
    [run],
  );
  const now = systemClock.now();
  const archived = project?.archivedAt != null;
  const othersToo = !archived && entries.some((entry) => !entry.mayRestore);
  return (
    <>
      <div className={FRAME}>
        <Head keyed={!noProject} />
        <ul ref={list} onFocus={onFocus} className="m-0 list-none p-0">
          {entries.map((entry) => (
            <TrashRow
              key={entry.deletionId}
              entry={entry}
              itemKey={
                noProject
                  ? null
                  : project === undefined || entry.number === null
                    ? ''
                    : itemKeyOf(project.key, entry.number)
              }
              by={entry.deletedBy === null ? null : byId && (byId.get(entry.deletedBy) ?? null)}
              daysLeft={daysLeft(entry, now, dayOf)}
              onAct={onAct}
            />
          ))}
        </ul>
        {trash.hasNextPage ? (
          <div className="flex flex-wrap items-center justify-center gap-3 border-t-hairline border-table-divider px-4 py-3">
            {trash.isFetchNextPageError ? (
              <span role="alert" className="text-meta text-pill-red-ink">
                {t('projects.trash.moreFailed')} {describe(trash.error)}
              </span>
            ) : null}
            <WorkButton
              tier="ghost"
              phone="touch"
              aria-disabled={trash.isFetchingNextPage}
              onClick={() => {
                if (!trash.isFetchingNextPage) void trash.fetchNextPage();
              }}
            >
              {t(trash.isFetchingNextPage ? 'projects.trash.loadingMore' : 'projects.trash.more')}
            </WorkButton>
          </div>
        ) : null}
      </div>
      {/* Under the table, which would be pushed down by it as the rows land. */}
      {othersToo ? (
        <p className="mt-3 mb-0 text-meta text-ink-tertiary">
          {t(noProject ? 'projects.trash.whoRestoresNoProject' : 'projects.trash.whoRestores')}
        </p>
      ) : null}
      <WorkConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={t('projects.trash.purgeTitle')}
        description={
          asking === null
            ? ''
            : asking.subItems === 0
              ? t('projects.trash.purgeBody', { title: asking.title })
              : t('projects.trash.purgeBodyUnder', {
                  title: asking.title,
                  count: asking.subItems,
                })
        }
        confirmLabel={t('projects.trash.purge')}
        confirmGlyph="trash"
        returnFocus={() => {
          title.current?.focus();
        }}
        onConfirm={() => {
          if (asking !== null) void run(asking, purge);
        }}
      />
    </>
  );
};
