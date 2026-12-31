/** The parts of what every line of the assigned work is drawn from (`LineView`) that no choice, move or drag changes. */
import { useMemo } from 'react';
import { useRoute } from '../../../router/router-provider';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useWorkspace } from '../../shell/workspace';
import type { BlockedEntry } from '../blocking';
import { useProjectOverview } from '../overview-query';
import { useToday } from '../today';
import { useProjectHealth } from './done-lately';
import type { LineView } from './my-work-assigned-line';
import { useCreateInSection } from './my-work-data';
import type { Adding, Folds, Line } from './my-work-lines';
import type { MyWorkRead } from './my-work-read';
import type { AddLines } from './my-work-section-rows';
import { blockedEntryOf } from './model';
import type { AssignedItems } from './use-assigned-items';

/** What a line takes from around the list: the day, the workspace, each project's health and why a row is blocked. */
export const useLineSurroundings = (
  data: MyWorkRead,
): Pick<LineView, 'today' | 'slug' | 'health' | 'blockedOf' | 'openHref'> => {
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const today = useToday();
  const health = useProjectHealth();
  const blockedOf = useMemo(
    () =>
      (itemId: string): BlockedEntry | undefined => {
        const why = data.blocked[itemId];
        return why === undefined ? undefined : blockedEntryOf(why);
      },
    [data.blocked],
  );
  return { today, slug: workspace.slug, health, blockedOf, openHref: navigate };
};

/** What the sections' add lines write with. */
export const useAddLines = (
  adding: Adding,
  handle: React.RefObject<WindowedRowsHandle | null>,
): AddLines => {
  const createIn = useCreateInSection();
  const overview = useProjectOverview();
  return { adding, createIn, projects: overview.data?.rows ?? [], handle };
};

/** What a line takes from the items and their folding. */
export const itemsLineView = (
  items: AssignedItems,
  folds: Folds,
  lines: readonly Line[],
): Pick<
  LineView,
  'sections' | 'counts' | 'projectOf' | 'keyWidth' | 'indexOf' | 'toggleDone' | 'retryDone'
> => ({
  sections: items.sections,
  counts: items.counts,
  projectOf: items.projectOf,
  keyWidth: items.keyColumn.width,
  indexOf: (line) => lines.indexOf(line),
  toggleDone: (): void => {
    folds.setDoneCollapsed((was) => !was);
  },
  retryDone: (): void => {
    void items.done.refetch();
  },
});
