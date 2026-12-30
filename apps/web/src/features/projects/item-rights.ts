/** What the viewer may do to an item of a project on screen, one rule for its menu, ⌘K and the bar of the rows chosen. */
import type { SnapshotItem } from '@purlay/types';
import { projectItemRights, type ItemRights } from './item-actions';
import { useCanDelete } from './item-change';
import { isContainer } from './project-work';
import type { ProjectWork } from './views/project-views';

export const useItemRights = (): ((work: ProjectWork, item: SnapshotItem) => ItemRights) => {
  const canDelete = useCanDelete();
  return (work, item) =>
    projectItemRights({
      edit: work.rights.edit,
      containers: work.rights.containers,
      archived: work.project.archivedAt !== null,
      inProject: !work.noProject,
      container: isContainer(work.project, item),
      depth: item.depth,
      open: item.state === 'open',
      deletable: canDelete(item),
    });
};
