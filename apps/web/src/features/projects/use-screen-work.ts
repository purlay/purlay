/**
 * A project's work as its screen has it: what is read of the project and who may change it, the view it is shown in and what the
 * search and the filter leave, the changes on their way and what is said beside the rows. Put together here, each from a hook of
 * its own, for the parts of the screen that draw it.
 */
import type { ItemChange, NoteRefused } from './views/project-views';
import {
  failedRead,
  heldOf,
  type FailedRead,
  type ProjectHeld,
  type ProjectSource,
} from './project-source';
import { useProjectTallies, type ProjectTallies } from './project-tallies';
import { useWorkRights, type WorkRights } from './project-work';
import { useToday } from './today';
import { useNarrowing, type Narrowing } from './use-narrowing';
import { useProjectPeople, type ProjectPeople } from './use-project-people';
import { useProjectWork, type OpenWork } from './use-project-work';
import { useRowChange } from './use-row-change';
import { useRowNotes, type RowNotes } from './use-row-notes';
import { useScreenChanges, type ScreenChanges } from './use-screen-changes';
import { useScreenViews, type ScreenViews } from './use-screen-views';
import type { ShownView } from './views/arrangement';
import { listDrag, type ListDrag } from './views/manual-order';
import { useShownView } from './views/use-shown-view';

/** The project a screen is of: one of the server's, or the items in no project drawn as one (`noProject`). */
interface AskedProject {
  readonly projectId: string;
  readonly noProject: boolean;
}

export interface ScreenWork extends AskedProject {
  readonly held: ProjectHeld;
  /** The items could not be read, though some read before may still be held. */
  readonly itemsFailed: FailedRead | null;
  readonly rights: WorkRights;
  readonly people: ProjectPeople;
  readonly today: string;
  readonly views: ScreenViews;
  /** What the view on screen shows, as the views draw it. */
  readonly shown: ShownView;
  readonly tallies: ProjectTallies;
  readonly narrowing: Narrowing;
  /** Whether the view shows its manual order: what a drag, the Sort menu's word and Move up/down all ask (G9.6 W2). */
  readonly order: ListDrag;
  readonly changing: ScreenChanges;
  readonly notes: RowNotes;
  /** None until the project is read. */
  readonly change: ItemChange | null;
  readonly noteRefused: NoteRefused | null;
  /** What the views and the panel draw from; none until the project and its items are read. */
  readonly work: OpenWork | null;
}

export const useScreenWork = (
  { projectId, noProject }: AskedProject,
  source: ProjectSource,
  openId: string | null,
  say: (words: string) => void,
): ScreenWork => {
  const held = heldOf(source, noProject);
  const today = useToday();
  const rights = useWorkRights(held.project);
  const changing = useScreenChanges(projectId, noProject);
  const people = useProjectPeople(held.project);
  const views = useScreenViews({ projectId, noProject, held, people, rights });
  const { kind, state } = views;
  const shown = useShownView(views, openId);
  const notes = useRowNotes({ onList: kind === 'list', say });
  const tallies = useProjectTallies(held, today);
  const { blocking } = tallies;
  const narrowing = useNarrowing({ held, state, blockedBy: blocking.blockedBy, today });
  const { members } = people;
  const { changes } = changing;
  const row = useRowChange({ projectId, held, members, changes, notes });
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
  const order = listDrag({
    sort: state.sort,
    grouping: shown.grouping,
    narrowed: narrowing.narrowed,
    edit: rights.edit && !noProject,
  });
  return {
    projectId,
    noProject,
    held,
    itemsFailed: failedRead(source, 'snapshot'),
    rights,
    people,
    today,
    views,
    shown,
    tallies,
    narrowing,
    order,
    changing,
    notes,
    change: row?.change ?? null,
    noteRefused: row?.noteRefused ?? null,
    work,
  };
};
