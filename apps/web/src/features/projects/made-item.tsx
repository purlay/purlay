/** An item New item made (G1.4), from the server's answer to its row on the screen. */
import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type ProjectDetail, type WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { useWorkToast } from './parts/work-toast';

/** What is said of an item made, where that is more than that it was added. */
export interface SaidOfMade {
  readonly title?: string;
  readonly message: string;
  readonly durationMs?: number;
}

export interface MadeItem {
  /** The item made last, until its row was shown. */
  readonly item: WorkItem | null;
  readonly made: (item: WorkItem, said?: SaidOfMade) => Promise<void>;
  /** The items of a pasted list, shown from the first where they landed; said, with their Undo, by whoever made them (`make-list.ts`). */
  readonly listMade: (items: readonly WorkItem[]) => Promise<void>;
  readonly shown: () => void;
}

/**
 * The items read again, then the item shown where it landed — its stage opened, its row scrolled to, the focus left in the add
 * line for the next title — and said, with Open, as a row far down a long stage is out of sight.
 */
export const useMadeItem = ({
  project,
  noProject,
  open,
}: {
  readonly project: ProjectDetail | undefined;
  readonly noProject: boolean;
  readonly open: (itemId: string) => void;
}): MadeItem => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const [item, setItem] = useState<WorkItem | null>(null);
  const made = useCallback(
    async (item: WorkItem, said?: SaidOfMade): Promise<void> => {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      setItem(item);
      show({
        glyph: 'check',
        ...(said ?? {
          message:
            item.number === null || project === undefined || noProject
              ? t('projects.work.addedTitled', { title: item.title })
              : t('projects.work.added', { key: itemKeyOf(project.key, item.number) }),
        }),
        actionLabel: t('projects.newProject.open'),
        onAction: (): void => {
          open(item.id);
        },
      });
    },
    [client, workspace.id, show, t, project, noProject, open],
  );
  const listMade = useCallback(
    async ([first]: readonly WorkItem[]): Promise<void> => {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      if (first !== undefined) setItem(first);
    },
    [client, workspace.id],
  );
  const shown = useCallback((): void => {
    setItem(null);
  }, []);
  return { item, made, listMade, shown };
};

/** Reveal a created item after its lazy view has mounted and received the refreshed rows. */
export const RevealCreatedItem = ({
  item,
  showItem,
  onShown,
}: {
  readonly item: WorkItem;
  /** The view's own way to its rows, set once it is drawn (`WorkActions.showItem`). */
  readonly showItem: { readonly current: ((id: string, parentId: string | null) => void) | null };
  readonly onShown: () => void;
}): null => {
  useEffect(() => {
    showItem.current?.(item.id, item.parentId);
    onShown();
  }, [item, showItem, onShown]);
  return null;
};
