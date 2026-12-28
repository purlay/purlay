/** An item the address names and the project's screen (`project-screen.tsx`) does not hold: on its way out, elsewhere, or missing. */
import { useEffect, useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { commentInSearch, itemInSearch, projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { isOnItsWay, useItemMove } from './moves-under-way';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';
import { useGo } from './screen-address';
import { useRestoreDeletion } from './trash-acts';
import { useOpenTrash, useTrashedItem } from './trash/trashed-item';
import { ITEM_PARAM } from './use-opened-item';

interface AskedItem {
  readonly projectId: string;
  /** The screen shows the items in no project. */
  readonly noProject: boolean;
  readonly openId: string | null;
  /** The project's items; none while they are first read, when nothing is missing yet. */
  readonly items: readonly SnapshotItem[] | undefined;
}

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
const useWhereabouts = ({
  projectId,
  noProject,
  openId,
  items,
}: AskedItem): { readonly absent: boolean; readonly missing: boolean } => {
  const { search } = useRoute();
  // An item on its way out (moved, deleted) is not absent, though the items were read again without it: its panel holds it.
  const move = useItemMove(projectId, openId);
  const absent =
    openId !== null &&
    items !== undefined &&
    !isOnItsWay(move) &&
    !items.some((each) => each.id === openId);
  // A notice's link to an item lands on the items in no project whatever the item (`itemPath`): one that is in a project
  // opens there, as one moved from here does; only one nowhere to be found is missing.
  const askable = noProject ? itemInSearch(search) !== null : move?.state === 'moved';
  const elsewhere = useElsewhere(absent && askable ? openId : null);
  return { absent, missing: absent && (!askable || elsewhere === 'gone') };
};

/**
 * Whether the item the address opens is absent from the items here, so no panel opens on it. An address naming an item this
 * project does not hold says so and is put right (G0 minor 16), rather than opening nothing; one that is in the trash is said to be
 * there, with Restore for whoever may, else the way to it (D-508).
 */
export const useMissingItem = (asked: AskedItem): boolean => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const go = useGo();
  const { absent, missing } = useWhereabouts(asked);
  const trashed = useTrashedItem(missing ? asked.openId : null);
  const acts = { restore: useRestoreDeletion(), openTrash: useOpenTrash() };
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    if (!missing || trashed === 'looking') return;
    if (trashed === null) show({ tone: 'error', message: t('projects.work.itemMissing') });
    else {
      const { entry, projectId } = trashed;
      show({
        title: entry.title,
        glyph: 'trash',
        message: t('projects.trash.isInShort'),
        actionLabel: t(entry.mayRestore ? 'projects.trash.restore' : 'projects.trash.open'),
        onAction: () => {
          if (entry.mayRestore) void latest.current.restore(entry);
          else latest.current.openTrash(projectId);
        },
      });
    }
    go({ [ITEM_PARAM]: null }, true);
  }, [missing, trashed, show, t, go]);
  return absent;
};
