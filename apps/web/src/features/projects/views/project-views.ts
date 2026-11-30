/**
 * The ways one project is seen (D-366, design §6.17): every view draws from the project's snapshot, which the screen holds, so a
 * view is given the items and the work around them — the project's shape, the people, the change that is shown at once, what
 * is open in the panel — and derives its own shape (a tree, columns) in the browser. As the item views (`item-views.ts`), a
 * view is one file of its own, loaded the first time it is chosen, named here, its choice in the address (`?view=`).
 */
import type { TreeGrouping, TreeSort } from '@purlay/types';
import type { Only } from '../project-work';
import type {
  ProjectDetail,
  SnapshotItem,
  UpdateWorkItemRequest,
  WorkspaceMember,
} from '@purlay/types';
import type { ItemView } from './item-views';

/** A change a view asks for: what the row shows at once, and what is sent. */
export type ItemChange = (
  item: SnapshotItem,
  shown: Partial<
    Pick<SnapshotItem, 'title' | 'statusId' | 'state' | 'assigneeId' | 'dueOn' | 'parentId'>
  >,
  request: UpdateWorkItemRequest,
) => void;

/** What every view of a project shares, from the screen. */
export interface ProjectWork {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  readonly members: readonly WorkspaceMember[];
  /** The viewer's own day, which overdue is judged against. */
  readonly today: string;
  readonly grouping: TreeGrouping | null;
  readonly sort: TreeSort;
  /** The item open in the panel, if one is. */
  readonly openId: string | null;
  readonly open: (itemId: string) => void;
  readonly change: ItemChange;
  /** What is said beside an item's row: why a change of it was refused, or that somebody changed it meanwhile. */
  readonly notes: ReadonlyMap<string, { readonly words: string; readonly refused: boolean }>;
  /** Items whose refused change is moving back now: a view plays `move-back` on their row once. */
  readonly movingBack: ReadonlySet<string>;
  readonly movedBack: (itemId: string) => void;
  /** Takes away what is said beside an item: a refusal the person has read and dismissed. */
  readonly dismissNote: (itemId: string) => void;
  /** Where the view puts focus on an item's row or card when the panel closes; set by the view while it is drawn. */
  readonly focusItem: { current: ((itemId: string) => void) | null };
}

export interface ProjectViewProps {
  readonly work: ProjectWork;
  /** The same items as `work.items`: what tells the switch these are a view's props. */
  readonly items: readonly SnapshotItem[];
  /** What the view is, for a screen reader: the project's name. */
  readonly label: string;
}

export const PROJECT_VIEWS: readonly [ItemView<ProjectViewProps>, ...ItemView<ProjectViewProps>[]] =
  [
    {
      id: 'list',
      label: 'projects.view.list',
      glyph: 'bullet-list',
      load: () => import('./tree-view'),
    },
    {
      id: 'board',
      label: 'projects.view.board',
      glyph: 'board',
      load: () => import('./board-view'),
    },
  ];

export const GROUPINGS: readonly TreeGrouping[] = ['status', 'assignee', 'stage'];
export const SORTS: readonly TreeSort[] = ['created', 'due', 'start', 'title', 'remaining'];

/** The grouping an address names (`?group=`), none for anything else. */
export const groupingIn = (search: string): TreeGrouping | null => {
  const named = new URLSearchParams(search).get('group');
  return GROUPINGS.find((grouping) => grouping === named) ?? null;
};

/** The sort an address names (`?sort=`), the order items were made in for anything else. */
export const sortIn = (search: string): TreeSort => {
  const named = new URLSearchParams(search).get('sort');
  return SORTS.find((sort) => sort === named) ?? 'created';
};

/** The filter in the address (`?only=mine|overdue`), or none. */
export const ONLY_PARAM = 'only';
export const onlyIn = (search: string): Only | null => {
  const named = new URLSearchParams(search).get(ONLY_PARAM);
  return named === 'mine' || named === 'overdue' ? named : null;
};
