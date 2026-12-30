/**
 * Sends what New item's window holds, an item or a template's items (D-516), under the id its press goes by (`new-item-making.ts`).
 * A line that adds items by their titles goes another way (`make-item.ts`): other words there are the next item.
 */
import type { CreateWorkItemRequest, ItemTemplate } from '@purlay/types';
import { codeOf } from '../../data/failure';
import { useWorkspace } from '../shell/workspace';
import type { MadeItem } from './item-templates/made-words';
import { choicesOver } from './item-templates/template-fill';
import { underFreeId } from './make-item';
import { madeEarlier, type SentItem } from './new-item-making';
import { useProjectsApi } from './projects-api';
import type { PressedItem } from './use-kept-new-item';

/** From a template, or `plain` where there is none. */
export type WindowMake = (
  press: PressedItem,
  from: ItemTemplate | null,
  shown: SentItem,
  by: {
    readonly today: string;
    readonly firstStatusId: string | undefined;
    readonly plain: CreateWorkItemRequest;
  },
) => Promise<MadeItem>;

export const useWindowMake = (projectId: string): WindowMake => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return async (press, from, shown, { today, firstStatusId, plain }): Promise<MadeItem> => {
    const send = async (id: string): Promise<Omit<MadeItem, 'earlier'>> => {
      if (from === null)
        return {
          item: await api.createWorkItem(workspace.id, { ...plain, id }),
          under: 0,
          left: [],
        };
      const {
        items: [item, ...under],
        left,
      } = await api.makeFromItemTemplate(workspace.id, projectId, from.id, {
        id,
        ...choicesOver(from, shown, today, firstStatusId),
        ...(shown.parentId === null ? {} : { parentId: shown.parentId }),
      });
      if (item === undefined) throw new Error('a template makes an item');
      return { item, under: under.length, left };
    };
    /**
     * An id that is taken is not only one in the trash: a template's request refuses that of an item made otherwise, or moved out of
     * its project. The item says which: read, it is there, and no other is made. Not known, nothing is made either. One another
     * press was told of meanwhile is known, whatever became of it since.
     */
    const sendOrFind = async (id: string): Promise<Omit<MadeItem, 'earlier'>> => {
      try {
        return await send(id);
      } catch (failure) {
        if (codeOf(failure) !== 'WORK_ITEM_ID_REUSED') throw failure;
        const known = press.known();
        if (known !== null) return known;
        const item = await api.workItem(workspace.id, id).catch((unread: unknown) => {
          throw codeOf(unread) === 'WORK_ITEM_NOT_FOUND' ? failure : unread;
        });
        return { item, under: 0, left: [] };
      }
    };
    const answered = await underFreeId(press.id, sendOrFind, press.renamed).catch(
      (failure: unknown) => {
        // Asked for in a window before this one too, and that answer came: it is there, whatever became of this one.
        const known = press.known();
        if (known === null) throw failure;
        return known;
      },
    );
    return { ...answered, earlier: madeEarlier(answered.item, press.asked) };
  };
};
