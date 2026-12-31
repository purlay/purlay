/**
 * My work (plan G4, D-386, the approved design spec v1 of 2026-12-09): the work assigned to the person, in sections they place it
 * in — To plan (where every new assignment lands, in due order), Do today, Do next week, Do later (each in their own order) —
 * beside the shared due date, read with Overdue and Today by the workspace's day (MW3). Its own chunk, loaded with the
 * module's screens; nothing the shell loads first imports it.
 *
 * - **Moving** an item: a drag (straight, never tilted), M's Move to menu, the row's Move to, Alt+↑/↓ one place and across a
 *   section's edge, and on a phone the row's sheet. To plan has no manual order: a step there is refused with "Move to a
 *   section first", and a drag inside it moves nothing.
 * - **Each move is drawn at once**, said to a screen reader where it landed, and a move to another section is said in a toast
 *   with Undo (`my-work-data.ts`).
 * - **A guest** reads their items and places them (a placement changes no item): no boxes, add lines, Mark done, due change or
 *   New item, and a line saying why.
 * - **Done lately** (G4.4, D-413) under the sections, and under "No open items" when nothing is open (`done-lately.tsx`); a
 *   blocked row carries the List's Blocked chip, and the list one tooltip naming the first blocker.
 * - **States**: loading (the frame's skeleton), the list's read failed (Try again), nothing ever assigned (first use), all done,
 *   a section empty, the projects' shape not read.
 * - **Its lists** (D-532): this, Assigned, and beside it the items the person made and those they follow, each an address
 *   (`mine-address.ts`) and drawn by `my-work-lists.tsx`. No saved views and no Board (MW5).
 */
import { lazy, Suspense } from 'react';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link, useRoute } from '../../../router/router-provider';
import { useSession } from '../../session/session';
import { usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { asksNewItem, useNewItem, useNewItemKey, withoutNewItem } from '../new-item';
import { useCanEditProjects } from '../projects-api';
import { useToday } from '../today';
import { WorkButton } from '../parts/work-button';
import { PageHead } from '../../../ui/page-head';
import { WorkPage } from '../parts/work-page';
import { WorkError, WorkState } from '../parts/work-states';
import { DoneLatelyBlock } from './done-lately';
import { useMyWork } from './my-work-data';
import { MyWorkList } from './my-work-assigned-list';
import { isPagedList, readMineAddress } from './mine-address';
import { Lede } from './my-work-lede';
import { MineListBody } from './my-work-lists';
import { MineTabs } from './my-work-tabs';
import { MineWaiting } from './my-work-waiting';
import { useMyReminders, type MyReminders } from './my-work-reminders';

const NewItemDialog = lazy(() => import('../new-item-dialog'));

const MyWorkScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { pathname, search: address, navigate } = useRoute();
  const me = useSession().user.id;
  const canEdit = useCanEditProjects();
  const today = useToday();
  const { list, state } = readMineAddress(address, !canEdit);
  const assigned = !isPagedList(list);
  const read = useMyWork(assigned);
  const data = assigned ? read.data : undefined;
  const asked = asksNewItem(address);
  useNewItemKey();
  const newItem = useNewItem();
  const reminders = useMyReminders(data);
  const phone = usePhone();

  const held = data !== undefined && data.items.length > 0;
  return (
    <WorkPage title={t('projects.mine.title')} fill="floored">
      <PageHead
        title={t('projects.mine.title')}
        actions={
          <span className="flex items-center gap-2">
            {/* On a phone it stands over the list, so the figures here keep their line; in the head where there is no list. */}
            {phone && (!assigned || read.isPending || held) ? null : (
              <WorkButton height="primary" glyph="reminder" press="grown" onClick={reminders.list}>
                {t('projects.itemReminders.mine.open')}
              </WorkButton>
            )}
            {canEdit && (!assigned || held) ? (
              <WorkButton
                tier="primary"
                height="primary"
                glyph="plus"
                press="grown"
                onClick={newItem}
              >
                {t('projects.toolbar.newItem')}
              </WorkButton>
            ) : null}
          </span>
        }
      >
        <Lede items={data?.items} waiting={assigned && read.isPending} today={today} />
      </PageHead>
      <MineTabs list={list} guest={!canEdit} />
      {assigned ? (
        <AssignedBody read={read} reminders={reminders} />
      ) : (
        // Drawn anew for each: what is chosen or open in one list is not carried to another.
        <MineListBody
          key={`${list} ${state}`}
          list={list}
          state={state}
          onReminders={reminders.list}
        />
      )}
      {canEdit && asked ? (
        <Suspense fallback={null}>
          <NewItemDialog
            assigneeId={me}
            onClose={() => {
              navigate(withoutNewItem(pathname, address), { replace: true });
            }}
          />
        </Suspense>
      ) : null}
      {reminders.windows}
    </WorkPage>
  );
};

/** The assigned work: the list, or what stands in its place while it is read, once it failed, and with nothing open. */
const AssignedBody = ({
  read,
  reminders,
}: {
  readonly read: ReturnType<typeof useMyWork>;
  readonly reminders: MyReminders;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const canEdit = useCanEditProjects();
  const describe = useDescribeFailure();
  const today = useToday();
  const newItem = useNewItem();
  const { data } = read;
  if (read.isPending) return <MineWaiting />;
  if (data === undefined)
    return (
      <WorkError
        className="mt-4"
        title={t('projects.mine.error.title')}
        // Said for whose failure it was: ours, or the connection's (D-441).
        body={describe(read.error)}
        retryLabel={t('common.retry')}
        failure={read.error}
        onRetry={() => void read.refetch()}
      />
    );
  if (data.items.length > 0) return <MyWorkList data={data} reminders={reminders} />;
  return (
    <>
      <WorkState
        className="mt-4"
        glyph={data.hadWork ? 'check' : 'user'}
        title={t(data.hadWork ? 'projects.mine.allDone.title' : 'projects.mine.firstUse.title')}
        body={t(data.hadWork ? 'projects.mine.allDone.body' : 'projects.mine.firstUse.body')}
        actions={
          <>
            {canEdit ? (
              <WorkButton tier="primary" glyph="plus" press="grown" onClick={newItem}>
                {t('projects.toolbar.newItem')}
              </WorkButton>
            ) : null}
            {data.hadWork ? null : (
              <Link
                to="projectsOverview"
                params={{ slug: workspace.slug }}
                className="inline-flex h-control items-center rounded-md border-hairline border-button-edge bg-table-surface px-3 text-control text-ink shadow-control hover:border-button-edge-hover hover:bg-button-secondary-hover"
              >
                {t('projects.mine.firstUse.projects')}
              </Link>
            )}
          </>
        }
      />
      {data.hadWork ? <DoneLatelyBlock today={today} /> : null}
    </>
  );
};
export default MyWorkScreen;
