/** Which view of a project the address opens and what it shows (plan G1.V), and the motion from one view to the next. */
import { useCallback, useMemo } from 'react';
import { useRoute } from '../../router/router-provider';
import type { ProjectHeld } from './project-source';
import { useLeadsProject, type WorkRights } from './project-work';
import { useCanEditProjects } from './projects-api';
import type { ProjectPeople } from './use-project-people';
import type { ChangeView } from './views/arrangement';
import type { KnownValues } from './views/more-filters';
import { keepsMore } from './views/saved-views';
import { useProjectViews } from './views/saved-views-query';
import { useViewBar, type ViewBarModel } from './views/use-view-bar';
import { useViewArrival, useViewMotion, type ViewMotion } from './views/view-motion';

export interface ScreenViews extends Omit<ViewBarModel, 'change'> {
  readonly motion: ViewMotion;
  /** The saved view on screen keeps more than this build shows, or is one it cannot read: said while it is open. */
  readonly keepsMore: boolean;
  /** Changes a part of what the current view shows. */
  readonly change: ChangeView;
}

export const useScreenViews = ({
  projectId,
  noProject,
  held: { project, items, labels, fields },
  people,
  rights,
}: {
  readonly projectId: string;
  readonly noProject: boolean;
  readonly held: ProjectHeld;
  readonly people: ProjectPeople;
  readonly rights: WorkRights;
}): ScreenViews => {
  const { navigate, search, pathname } = useRoute();
  const member = useCanEditProjects();
  const leads = useLeadsProject(project);
  // The labels and the fields come with the items: until then a clause on them is not held against the project.
  const read = items !== undefined;
  // What the project holds now, which a view's filter is read against (design §6.34).
  const known = useMemo(
    (): KnownValues | null =>
      project === undefined
        ? null
        : {
            statuses: new Set(project.statuses.map((status) => status.id)),
            types: new Set(project.types.map((type) => type.id)),
            people:
              people.known === undefined ? null : new Set(people.known.map((person) => person.id)),
            labels: read ? new Set(labels.map((label) => label.id)) : null,
            fields: read ? fields : null,
          },
    [project, people.known, labels, read, fields],
  );
  const motion = useViewMotion();
  const { change, ...views } = useViewBar({
    projectId,
    noProject,
    write: rights.edit,
    // Until the project is read, the line under the views' bar stands for a member, as it will for most projects, not one line
    // short until the project lands (D-441); an archived project then takes it back.
    hintFor: project === undefined ? member : rights.edit,
    leads,
    search,
    pathname,
    navigate,
    known,
    nameOfPerson: people.nameOf,
    onLeave: motion.leave,
  });
  useViewArrival(motion, views.currentId);
  // The read the bar holds already, looked at again for the view it opened.
  const opened = useProjectViews(projectId, !noProject).data?.views.find(
    (view) => view.id === views.currentId,
  );
  const more =
    opened !== undefined && (opened.definition === null || keepsMore(opened, known?.fields));
  const { state } = views;
  const changePart: ChangeView = useCallback(
    (part): void => {
      change({ ...state, ...part });
    },
    [change, state],
  );
  return { ...views, keepsMore: more, motion, change: changePart };
};
