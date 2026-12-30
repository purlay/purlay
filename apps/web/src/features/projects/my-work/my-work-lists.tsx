/**
 * The items the person made, or follows (D-532): one list, newest made first, a page of fifty at a time, whoever has each. Its
 * rows, menus and keys are My work's (`my-work-row.tsx`), without what only the assigned work has: no sections, so no Move to,
 * no M and no drag, and no search, which would look only through the pages read (⌘K finds any item).
 *
 * - **Open items are a member's to change** from here as in My work: Mark done, a due date, one or many chosen. A done one, and
 *   every one for a guest, is read, so its row has no box.
 * - **What the person no longer sees leaves**: the server says what each list holds, asked again with a change to any item, on
 *   the window's return and as the list opens.
 */
import { useRef } from 'react';
import type { MyWorkList, WorkItemState } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useCanEditProjects } from '../projects-api';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkGlyph } from '../parts/work-glyph';
import { SkeletonRows, WorkError, WorkState } from '../parts/work-states';
import { useMyWorkProjects } from './my-work-data';
import { MineListRows } from './my-work-list-rows';
import { useMineList } from './my-work-lists-data';
import { MineListTools } from './my-work-tabs';

const NO_ITEMS = [] as const;

/** The list while it is read: its column names' band and its rows, where they will stand. */
const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        TABLE_FRAME,
        'mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
      )}
    >
      <div aria-hidden="true" className={cn('h-9 max-phone:hidden', TABLE_HEAD)} />
      <SkeletonRows label={t('projects.mine.lists.loading')} />
    </div>
  );
};

const Listed = ({
  list,
  state,
}: {
  readonly list: MyWorkList;
  readonly state: WorkItemState;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const canEdit = useCanEditProjects();
  const { read, data } = useMineList(list, state);
  const projects = useMyWorkProjects(data?.items ?? NO_ITEMS);
  const drawnOnce = useRef(false);
  const failed = (failure: unknown, retry: () => void): React.JSX.Element => (
    <WorkError
      className="mt-4"
      title={t('projects.mine.lists.failed')}
      body={describe(failure)}
      retryLabel={t('common.retry')}
      failure={failure}
      // New item stands in the head beside it for whoever may add one: Retry is then the secondary (D-441).
      retryTier={canEdit ? 'secondary' : 'primary'}
      onRetry={retry}
    />
  );
  if (data === undefined)
    return read.isPending ? <Waiting /> : failed(read.error, () => void read.refetch());
  if (data.items.length === 0 && !read.hasNextPage)
    return (
      <WorkState
        className="mt-4"
        glyph={state === 'done' ? 'check' : list === 'made' ? 'edit' : 'eye'}
        title={t(`projects.mine.lists.empty.${list}.${state}.title`)}
        body={t(`projects.mine.lists.empty.${list}.${state}.body`)}
      />
    );
  // A row draws its project's key and status, so the first draw waits for the projects it names. Later, the rows of a project
  // not read yet (the next page's) are drawn without them for the moment it takes; one that could not be read is said, never
  // drawn as an item in no project.
  if (projects.pending && !drawnOnce.current) return <Waiting />;
  drawnOnce.current = true;
  if (!projects.pending && projects.failure !== null)
    return failed(projects.failure, projects.retry);
  return <MineListRows list={list} state={state} read={read} data={data} projects={projects} />;
};

export const MineListBody = ({
  list,
  state,
  onReminders,
}: {
  readonly list: MyWorkList;
  readonly state: WorkItemState;
  readonly onReminders: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const canEdit = useCanEditProjects();
  return (
    <>
      <MineListTools list={list} state={state} onReminders={onReminders} />
      {canEdit ? null : (
        <p className="m-0 mt-4 flex items-center gap-3 rounded-xl border-hairline border-edge-container bg-table-surface px-4 py-3 text-control font-normal text-ink-secondary">
          <WorkGlyph name="eye" className="shrink-0 text-ink-tertiary" />
          {t('projects.mine.lists.guest')}
        </p>
      )}
      <Listed list={list} state={state} />
    </>
  );
};
