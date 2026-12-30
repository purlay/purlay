/**
 * Making New item's items from a template (D-516), once: they are sent under one id until the server has answered, so Create
 * pressed again after a lost answer finds what the first press made. Where the person has written on meanwhile, what comes back
 * may then hold the earlier words, and that is told.
 */
import { useRef } from 'react';
import type { ItemTemplate, WorkItem } from '@purlay/types';
import { newId } from '../../../data/server-time';
import { useWorkspace } from '../../shell/workspace';
import { underFreeId } from '../make-item';
import { useProjectsApi } from '../projects-api';
import type { MadeItem } from './made-words';
import { choicesOver, type ItemWindowFields } from './template-fill';

/** What a press sent of the item itself, as the window showed it. */
interface SentItem extends ItemWindowFields {
  readonly parentId: string | null;
}

/** Items sent and not answered: the id they are under, and what each press said of them. */
export interface Making {
  readonly templateId: string;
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
] as const satisfies readonly (keyof SentItem)[];

/** Whether `item` is what an earlier press made: something written since that press is not in it. */
const madeEarlier = (item: WorkItem, sent: SentItem, before: readonly SentItem[]): boolean =>
  before.some((earlier) =>
    FIELDS.some((field) => earlier[field] !== sent[field] && item[field] !== sent[field]),
  );

export interface TemplateMake {
  /** What has been sent and not answered, for a draft to go on from. */
  readonly unanswered: () => Making | null;
  readonly make: (
    from: ItemTemplate,
    shown: SentItem,
    by: { readonly today: string; readonly firstStatusId: string | undefined },
  ) => Promise<MadeItem>;
}

export const useTemplateMake = (projectId: string, begun: Making | null): TemplateMake => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const making = useRef(begun);
  return {
    unanswered: () => making.current,
    make: async (from, shown, { today, firstStatusId }): Promise<MadeItem> => {
      const sent = { ...shown, body: shown.body.trim() };
      const before =
        making.current?.templateId === from.id
          ? making.current
          : { templateId: from.id, id: newId(), sent: [] };
      const {
        items: [item, ...under],
        left,
      } = await underFreeId(before.id, async (id) => {
        making.current = { ...before, id, sent: [...before.sent, sent] };
        return await api.makeFromItemTemplate(workspace.id, projectId, from.id, {
          id,
          ...choicesOver(from, shown, today, firstStatusId),
          ...(shown.parentId === null ? {} : { parentId: shown.parentId }),
        });
      });
      if (item === undefined) throw new Error('a template makes an item');
      making.current = null;
      return {
        item,
        under: under.length,
        left,
        earlier: madeEarlier({ ...item, body: item.body.trim() }, sent, before.sent),
      };
    },
  };
};
