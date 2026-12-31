/**
 * A project (design §6.10, §6.17, §6.25; D-366): its header — name, health in words with the reason, lead, dates, current stage
 * and a menu to edit, archive or delete it — and its views over the project's snapshot, List as a tree and Board, with an item
 * open in the panel beside them (`?item=`), so opening and closing an item never leaves the screen or its scroll.
 *
 * - **A change is shown at once** (`use-row-change.ts`): the row moves in the frame of the click, the server's answer settles
 *   it, and a refusal moves it back with the reason beside it; somebody else's write landing between is said, with their name.
 * - **Waiting has the screen's shape**: the header and a skeleton of indented rows, so nothing moves when the data lands.
 * - **Gone is not found**: a project of another workspace, or deleted, says so with the way back to the overview.
 *
 * The screen puts its parts together: its state is hooks of one concern each (`use-*.ts`), its drawing components that read them.
 * A chunk of its own, loaded by the project's address; each view, the panel and the dialogs are chunks of theirs.
 */
import { useState } from 'react';
import { codeOf, failureKey } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useTabPlace } from '../shell/tab-title';
import { ScreenAddRow } from './add-item-row';
import { FieldManagementProvider } from './fields/field-management';
import { LabelManagementProvider } from './labels/label-management';
import { useMadeItem } from './made-item';
import { useMissingItem } from './missing-item';
import { NO_PROJECT_ID } from './no-project';
import { PanelHost, preloadItemPanel } from './panel-host';
import { usePreloadWhenIdle } from './parts/preloadable';
import { SummaryStripWaiting } from './parts/summary-strip';
import { WorkPage, viewRoomClasses } from './parts/work-page';
import { useTemplateDialogs } from './item-templates/use-template-dialogs';
import { ProjectDialogs, useOpenDialogs } from './project-dialogs';
import { ProjectHeadWaiting } from './project-head';
import {
  NO_ITEMS,
  failedRead,
  useNoProject,
  useServerProject,
  type ProjectSource,
} from './project-source';
import { ProjectStale } from './project-stale';
import { FailedHead, GoneProject, ProjectError, ViewSkeleton } from './project-states';
import { ProjectView } from './project-view';
import { ScreenHead, ScreenSummary } from './screen-head';
import { useScreenKeys } from './screen-keys';
import { ScreenToolbar } from './screen-toolbar';
import { useDuplicateItem } from './use-duplicate-item';
import { useLiveLine } from './use-live-line';
import { useNewItems } from './use-new-items';
import { useOpenedItem } from './use-opened-item';
import { useScreenWork } from './use-screen-work';
import { useWorkActions } from './use-work-actions';
import { PROJECT_VIEWS } from './views/project-views';
import { ViewBar } from './views/view-bar';
import { preloadView } from './views/view-chunks';
import { viewSlot } from './views/view-handle';
import { ViewRoom } from './views/view-room';
import { ViewsTop } from './views/views-top';

/** What a person opens next from a project: its other views and an item's panel, fetched once the screen is idle (D-369). */
const NEXT_CHUNKS = [
  preloadItemPanel,
  ...PROJECT_VIEWS.map((view) => (): Promise<unknown> => preloadView(view)),
];

const screenClasses = 'flex min-h-0 flex-1 flex-col';

/**
 * A project's screen over what it is given: a project of the server's, or the items in no project drawn as one (`noProject`),
 * which has no head of a project's (no lead, health or menu) and makes an item with no project.
 */
const WorkScreen = ({
  projectId,
  useSource,
  noProject = false,
}: {
  readonly projectId: string;
  /**
   * Reads the project and its snapshot: called here, in the screen itself, as the screen read them before it drew the items in
   * no project too, so the snapshot and the screen's own state (a note, a move back) are one component's and render together.
   */
  readonly useSource: (projectId: string) => ProjectSource;
  readonly noProject?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  usePreloadWhenIdle(NEXT_CHUNKS);
  const source = useSource(projectId);
  const [view] = useState(viewSlot);
  const opened = useOpenedItem(view);
  const { words, say } = useLiveLine();
  const screen = useScreenWork({ projectId, noProject }, source, opened.id, say);
  const { held, rights, views, work, order } = screen;
  const { project, items } = held;
  const newItems = useNewItems(projectId, project, rights);
  const dialogs = useOpenDialogs();
  const templates = useTemplateDialogs();
  const madeItem = useMadeItem({ project, noProject, open: opened.open });
  const duplicate = useDuplicateItem(project, {
    listMade: madeItem.listMade,
    open: opened.open,
  });
  const actions = useWorkActions({
    screen,
    view,
    say,
    open: opened.open,
    finishAnyway: dialogs.finishAnyway,
    duplicate,
    saveAsTemplate: templates.save,
    repeat: dialogs.repeat,
    remind: dialogs.remind,
    newItems,
  });
  useScreenKeys({ work, actions, openId: opened.id, me: user.id, onNewItem: newItems.addOne });
  // The tab names the project (QC m3e minor 11), not only the workspace.
  useTabPlace(project?.name ?? null);
  const absent = useMissingItem({ projectId, noProject, openId: opened.id, items });

  const failure = source.project.error ?? source.snapshot.error;
  if (failure !== null && failureKey(codeOf(failure)) === 'failure.gone') return <GoneProject />;

  const toolbar = <ScreenToolbar screen={screen} actions={actions} newItem={newItems.choice} />;
  // Without the project there is no head to draw, but its place is kept, and so is the views' bar: the failure takes the
  // view's place, as the design's error keeps the view's frame (design §6.34), and Retry is where the items would be.
  const projectFailed = failedRead(source, 'project');
  if (projectFailed !== null) {
    return (
      <WorkPage title={t('projects.title')}>
        <div data-screen="project" className={screenClasses}>
          <FailedHead />
          <ViewBar {...views.bar} />
          {toolbar}
          <ProjectError read={projectFailed} />
        </div>
      </WorkPage>
    );
  }

  const panel = (
    <PanelHost opened={opened} project={project} work={work} actions={actions} order={order} />
  );
  // While it loads the screen is drawn in its own shape (UX §9): the head's lines, the views' bar and the toolbar as they will
  // be, the summary's frame and the view's skeleton under them, so nothing moves when the project lands (D-369).
  if (project === undefined || (work === null && screen.itemsFailed === null)) {
    return (
      <WorkPage title={project?.name ?? t('projects.title')} fill="floored" overlays={panel}>
        <div data-screen="project" className={screenClasses}>
          <ProjectHeadWaiting health={!noProject} projectId={projectId} />
          <ViewsTop views={views} toolbar={toolbar} />
          {noProject ? null : <SummaryStripWaiting board={views.kind === 'board'} />}
          <div className={viewRoomClasses}>
            <ViewSkeleton kind={views.kind} statuses={project?.statuses} />
          </div>
        </div>
      </WorkPage>
    );
  }

  const counted = items ?? NO_ITEMS;
  const canManage = !noProject && rights.containers;
  return (
    <FieldManagementProvider
      projectId={projectId}
      fields={held.fields}
      items={counted}
      canManage={canManage}
    >
      <LabelManagementProvider
        projectId={projectId}
        labels={work?.labels}
        items={counted}
        canManage={canManage}
      >
        <WorkPage
          // The phone's bar names the section; the project's name is the title right under it and the strip shows the view, so
          // nothing is said twice (views spec §2).
          title={t('projects.title')}
          fill="floored"
          overlays={
            <>
              {work !== null && !absent && panel}
              <ProjectDialogs
                project={project}
                screen={screen}
                dialogs={dialogs}
                newItem={newItems.dialog}
                templates={templates}
                actions={actions}
              />
            </>
          }
        >
          <div data-screen="project" className={screenClasses}>
            <ScreenHead
              project={project}
              screen={screen}
              onEdit={dialogs.edit}
              onTemplates={templates.list}
              onRepeats={dialogs.listRepeats}
            />
            <ViewsTop views={views} toolbar={toolbar} />
            <ProjectStale projectId={projectId} source={source} />
            <ScreenSummary screen={screen} />
            <ScreenAddRow screen={screen} newItems={newItems} madeItem={madeItem} />
            <ViewRoom motion={views.motion}>
              <ProjectView
                screen={screen}
                project={project}
                actions={actions}
                newItems={newItems}
                madeItem={madeItem}
              />
            </ViewRoom>
            <VisuallyHidden>
              <span role="status">{words}</span>
            </VisuallyHidden>
          </div>
        </WorkPage>
      </LabelManagementProvider>
    </FieldManagementProvider>
  );
};

/** A project of the server's, by the address's id. */
const ProjectScreen = ({
  params,
}: {
  readonly params: { readonly slug: string; readonly projectId: string };
}): React.JSX.Element => <WorkScreen projectId={params.projectId} useSource={useServerProject} />;

/** The items in no project, drawn as a project: the same List, Board and panel (G0 M7). */
export const NoProjectWork = (): React.JSX.Element => (
  <WorkScreen projectId={NO_PROJECT_ID} useSource={useNoProject} noProject />
);

export default ProjectScreen;
