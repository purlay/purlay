/**
 * The item panel over the list of every project (#2386): the project screen's own panel and dialogs, over the item's project
 * read as that screen reads it, with no view of the project's behind it. Keyed by the project, so another starts afresh.
 *
 * A chunk of its own: asked for when an item is opened.
 */
import { useRef, useState } from 'react';
import { useSession } from '../../session/session';
import { useMadeItem } from '../made-item';
import { useMissingItem } from '../missing-item';
import { FieldManagementProvider } from '../fields/field-management';
import { useTemplateDialogs } from '../item-templates/use-template-dialogs';
import { LabelManagementProvider } from '../labels/label-management';
import { NO_PROJECT_ID } from '../no-project';
import { PanelHost } from '../panel-host';
import { ProjectDialogs, useOpenDialogs } from '../project-dialogs';
import { heldOf, useNoProject, useServerProject, type ProjectSource } from '../project-source';
import { useProjectTallies } from '../project-tallies';
import { useWorkRights } from '../project-work';
import { useToday } from '../today';
import { useDuplicateItem } from '../use-duplicate-item';
import { useLiveLine } from '../use-live-line';
import { useNarrowing } from '../use-narrowing';
import { useNewItems } from '../use-new-items';
import type { OpenedItem } from '../use-opened-item';
import { useProjectPeople } from '../use-project-people';
import { useProjectWork } from '../use-project-work';
import { useRowChange } from '../use-row-change';
import { useRowNotes } from '../use-row-notes';
import { useScreenChanges } from '../use-screen-changes';
import { useScreenKeys } from '../screen-keys';
import { useWorkActions } from '../use-work-actions';
import { listDrag } from '../views/manual-order';
import { viewSlot, type ViewHandle } from '../views/view-handle';
import { PLAIN_STATE } from '../views/view-state';
import { VisuallyHidden } from '../../../ui/visually-hidden';

/** The list the panel stands over. */
export type ListBehind = Pick<ViewHandle, 'focusItem' | 'stepItem'>;

const Panel = ({
  projectId,
  noProject,
  useSource,
  opened,
  list,
}: {
  readonly projectId: string;
  readonly noProject: boolean;
  readonly useSource: (projectId: string) => ProjectSource;
  readonly opened: OpenedItem;
  readonly list: ListBehind;
}): React.JSX.Element | null => {
  const { user } = useSession();
  const source = useSource(projectId);
  const held = heldOf(source, noProject);
  const today = useToday();
  const rights = useWorkRights(held.project);
  const changing = useScreenChanges(projectId, noProject);
  const people = useProjectPeople(held.project);
  const { words, say } = useLiveLine();
  const notes = useRowNotes({ onList: false, say });
  const { blocking } = useProjectTallies(held, today);
  const narrowing = useNarrowing({
    held,
    state: PLAIN_STATE,
    blockedBy: blocking.blockedBy,
    today,
  });
  const row = useRowChange({
    projectId,
    held,
    members: people.members,
    changes: changing.changes,
    notes,
  });
  const work = useProjectWork({
    noProject,
    held,
    narrowing,
    people,
    blocking,
    changing,
    notes,
    rights,
    today,
  });
  // What the panel asks of the list behind it: its rows' focus and the order J and K walk.
  const latest = useRef(list);
  latest.current = list;
  const [view] = useState(() => {
    const slot = viewSlot();
    slot.give({
      focusItem: (itemId) => {
        latest.current.focusItem(itemId);
      },
      stepItem: (itemId, by) => latest.current.stepItem(itemId, by),
      showItem: null,
      revealItem: null,
      foldGroups: null,
    });
    return slot;
  });
  const newItems = useNewItems(projectId, held.project, rights);
  const dialogs = useOpenDialogs();
  const templates = useTemplateDialogs();
  const madeItem = useMadeItem({ project: held.project, noProject, open: opened.open });
  const duplicate = useDuplicateItem(held.project, {
    listMade: madeItem.listMade,
    open: opened.open,
  });
  const actions = useWorkActions({
    screen: {
      projectId,
      held,
      views: null,
      narrowing,
      change: row?.change ?? null,
      noteRefused: row?.noteRefused ?? null,
      notes,
      changing,
    },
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
  const absent = useMissingItem({
    projectId,
    noProject,
    openId: opened.id,
    items: held.items,
  });
  const order = listDrag({ sort: PLAIN_STATE.sort, grouping: null, narrowed: false, edit: false });
  const { project } = held;
  if (absent) return null;
  return (
    <FieldManagementProvider
      projectId={projectId}
      fields={held.fields}
      items={held.items ?? []}
      canManage={!noProject && rights.containers}
    >
      <LabelManagementProvider
        projectId={projectId}
        labels={work?.labels}
        items={held.items ?? []}
        canManage={!noProject && rights.containers}
      >
        <PanelHost opened={opened} project={project} work={work} actions={actions} order={order} />
        {project === undefined ? null : (
          <ProjectDialogs
            project={project}
            screen={{ noProject, work }}
            dialogs={dialogs}
            newItem={newItems.dialog}
            templates={templates}
            actions={actions}
          />
        )}
        <VisuallyHidden>
          <span role="status">{words}</span>
        </VisuallyHidden>
      </LabelManagementProvider>
    </FieldManagementProvider>
  );
};

/** `projectId` is null for an item in no project. */
const OpenedOverList = ({
  projectId,
  opened,
  list,
}: {
  readonly projectId: string | null;
  readonly opened: OpenedItem;
  readonly list: ListBehind;
}): React.JSX.Element =>
  projectId === null ? (
    <Panel
      key={NO_PROJECT_ID}
      projectId={NO_PROJECT_ID}
      noProject
      useSource={useNoProject}
      opened={opened}
      list={list}
    />
  ) : (
    <Panel
      key={projectId}
      projectId={projectId}
      noProject={false}
      useSource={useServerProject}
      opened={opened}
      list={list}
    />
  );

export default OpenedOverList;
