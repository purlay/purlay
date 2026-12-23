/** An item the address names and the project's screen (`project-screen.tsx`) does not hold: on its way out, elsewhere, or missing. */
import { useEffect, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { commentInSearch, itemInSearch, projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { useItemMove } from './moves-under-way';
import { useProjectsApi } from './projects-api';

/**
 * Whether an item the address names, and the list here does not hold, is elsewhere: in a project, where it is opened instead
 * of here (`replace`, so Back does not come back to a list without it), or gone. `null` asks nothing.
 */
const useElsewhere = (itemId: string | null): 'looking' | 'gone' => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { navigate, search } = useRoute();
  // A comment the address points at is kept through the move: the item's project is where it is shown (D-395).
  const comment = commentInSearch(search) ?? undefined;
  const [gone, setGone] = useState<string | null>(null);
  useEffect(() => {
    if (itemId === null) return;
    let live = true;
    api
      .workItem(workspace.id, itemId)
      .then((item) => {
        if (!live) return;
        if (item.projectId === null) setGone(itemId);
        else
          navigate(projectItemHref(workspace.slug, item.projectId, itemId, comment), {
            replace: true,
          });
      })
      .catch(() => {
        if (live) setGone(itemId);
      });
    return (): void => {
      live = false;
    };
  }, [api, itemId, comment, navigate, workspace.id, workspace.slug]);
  return itemId !== null && gone === itemId ? 'gone' : 'looking';
};

/**
 * Whether the item the address opens is absent from the items here, so no panel opens on it, and whether it is missing, to be
 * said so: one that is in another project is absent and is opened there instead.
 */
export const useMissingItem = ({
  projectId,
  noProject,
  openId,
  items,
}: {
  readonly projectId: string;
  /** The screen shows the items in no project. */
  readonly noProject: boolean;
  readonly openId: string | null;
  /** The project's items; none while they are first read, when nothing is missing yet. */
  readonly items: readonly SnapshotItem[] | undefined;
}): { readonly absent: boolean; readonly missing: boolean } => {
  const { search } = useRoute();
  // An item on its way to another project is not absent, though the items were read again without it: its panel holds it.
  const move = useItemMove(projectId, openId);
  const absent =
    openId !== null &&
    items !== undefined &&
    move?.state !== 'moving' &&
    !items.some((each) => each.id === openId);
  // A notice's link to an item lands on the items in no project whatever the item (`itemPath`): one that is in a project
  // opens there, as one moved from here does; only one nowhere to be found is missing.
  const askable = noProject ? itemInSearch(search) !== null : move?.state === 'moved';
  const elsewhere = useElsewhere(absent && askable ? openId : null);
  return { absent, missing: absent && (!askable || elsewhere === 'gone') };
};
