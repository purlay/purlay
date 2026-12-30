/**
 * Making what New item's window holds, an item or a template's items (D-516), once: it is sent under one id until the server has
 * answered, so Create pressed again after a lost answer finds what the first press made, from a window opened again too. Where the
 * person has written on meanwhile, what comes back may then hold the earlier words, and that is told. A line that adds items by
 * their titles goes another way (`make-item.ts`): other words there are the next item.
 */
import { useRef } from 'react';
import type { CreateWorkItemRequest, ItemTemplate, WorkItem } from '@purlay/types';
import { newId } from '../../data/server-time';
import { useWorkspace } from '../shell/workspace';
import type { MadeItem } from './item-templates/made-words';
import { choicesOver, type ItemWindowFields } from './item-templates/template-fill';
import { underFreeId } from './make-item';
import { useProjectsApi } from './projects-api';

/** What a press sent of the item itself, as the window showed it. */
interface SentItem extends ItemWindowFields {
  readonly projectId: string | null;
  readonly parentId: string | null;
}

/** What was sent and not answered: the id it is under, what each press said of it, and its template (`null` for a plain item). */
export interface Making {
  readonly templateId: string | null;
  readonly id: string;
  readonly sent: readonly SentItem[];
}

const FIELDS = [
  'title',
  'body',
  'priority',
  'assigneeId',
  'dueOn',
  'typeId',
  'statusId',
  'parentId',
  'projectId',
] as const satisfies readonly (keyof SentItem)[];

/** Whether `item` is what an earlier press made: something written since that press is not in it. */
const madeEarlier = (item: WorkItem, sent: SentItem, before: readonly SentItem[]): boolean =>
  before.some((earlier) =>
    FIELDS.some((field) => earlier[field] !== sent[field] && item[field] !== sent[field]),
  );

export interface WindowMake {
  /** What has been sent and not answered, for a draft to go on from. */
  readonly unanswered: () => Making | null;
  /** From a template, or `plain` where there is none. */
  readonly make: (
    from: ItemTemplate | null,
    shown: SentItem,
    by: {
      readonly today: string;
      readonly firstStatusId: string | undefined;
      readonly plain: CreateWorkItemRequest;
    },
  ) => Promise<MadeItem>;
  /** What was sent is answered, or given up: what is made next has an id of its own. */
  readonly over: () => void;
}

export const useWindowMake = (projectId: string, begun: Making | null): WindowMake => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const making = useRef(begun);
  const over = (): void => {
    making.current = null;
  };
  return {
    unanswered: () => making.current,
    over,
    make: async (from, shown, { today, firstStatusId, plain }): Promise<MadeItem> => {
      const sent = { ...shown, body: shown.body.trim() };
      const templateId = from?.id ?? null;
      const unanswered = making.current?.templateId === templateId ? making.current : null;
      const before = unanswered ?? { templateId, id: newId(), sent: [] };
      let id = before.id;
      const {
        items: [item, ...under],
        left,
      } = await underFreeId(before.id, async (free) => {
        id = free;
        making.current = { ...before, id, sent: [...before.sent, sent] };
        if (from === null)
          return { items: [await api.createWorkItem(workspace.id, { ...plain, id })], left: [] };
        return await api.makeFromItemTemplate(workspace.id, projectId, from.id, {
          id,
          ...choicesOver(from, shown, today, firstStatusId),
          ...(shown.parentId === null ? {} : { parentId: shown.parentId }),
        });
      });
      if (item === undefined) throw new Error('a template makes an item');
      over();
      return {
        id,
        item,
        under: under.length,
        left,
        earlier: madeEarlier({ ...item, body: item.body.trim() }, sent, before.sent),
      };
    },
  };
};
