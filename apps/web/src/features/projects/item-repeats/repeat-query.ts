/**
 * How one item repeats, as its window reads and writes it (D-521). It is read as the window opens, the item first, since a row does
 * not say whether its item repeats; and again once a lost connection is back. Nothing older is shown meanwhile: a repeat
 * somebody deleted would be offered for a change.
 */
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { ItemRepeat } from '@purlay/types';
import {
  knownRule,
  type ItemRead,
  type RepeatRead,
} from '../../../data/endpoints/projects-item-repeats';
import { codeOf } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';

export type RepeatOfOne =
  | { readonly kind: 'none'; readonly item: ItemRead }
  | {
      readonly kind: 'one';
      readonly item: ItemRead;
      readonly of: RepeatRead;
      readonly repeat: ItemRepeat;
    }
  /** Written by a later release: only that it repeats is known. */
  | { readonly kind: 'unreadable'; readonly item: ItemRead; readonly of: RepeatRead };

/** What a repeat's writes read again and hold, wherever it was read from: its item, or the project's list. */
export interface RepeatReads {
  /** Reads it again now, for a write the server refused because of what somebody did meanwhile; null where it is no more. */
  readonly readAgain: () => Promise<ItemRepeat | null>;
  /** The repeat as a write answered it. */
  readonly hold: (repeat: ItemRepeat) => Promise<void>;
  /** Deleted by this person: where it was read from lets it go. */
  readonly gone: () => Promise<void>;
  /** The items' pages read it again: their line, and what is said of it. */
  readonly itemsChanged: () => void;
}

export interface RepeatOfItemQuery {
  readonly query: UseQueryResult<RepeatOfOne>;
  readonly reads: RepeatReads;
  /** The item repeats from now on, set in its window, which goes on with it. */
  readonly nowRepeats: (projectId: string, repeat: ItemRepeat) => Promise<void>;
}

/** Every item read whole is read again once it is shown: a repeat's items are not told apart, for it has made any number. */
export const useItemsReadAgain = (): (() => void) => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return () => {
    void client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one'] });
  };
};

export const useRepeatOfItem = (itemId: string): RepeatOfItemQuery => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const itemsChanged = useItemsReadAgain();
  const queryKey = keys.itemRepeat(workspace.id, itemId);
  const read = async (signal?: AbortSignal): Promise<RepeatOfOne> => {
    const item = await api.workItem(workspace.id, itemId, signal);
    const of = item.repeat;
    if (of === undefined) return { kind: 'none', item };
    if (knownRule(of.rule) === null) return { kind: 'unreadable', item, of };
    try {
      const repeat = await api.itemRepeat(workspace.id, of.projectId, of.id, signal);
      return { kind: 'one', item, of, repeat };
    } catch (failure) {
      const code = codeOf(failure);
      if (code === 'ITEM_REPEAT_UNREADABLE') return { kind: 'unreadable', item, of };
      // Deleted between the two reads.
      if (code === 'ITEM_REPEAT_NOT_FOUND') return { kind: 'none', item };
      throw failure;
    }
  };
  const put = async (answer: RepeatOfOne): Promise<void> => {
    // A read already on its way would draw an older one over it.
    await client.cancelQueries({ queryKey, exact: true });
    client.setQueryData(queryKey, answer);
  };
  return {
    query: useQuery({
      queryKey,
      queryFn: ({ signal }) => read(signal),
      gcTime: 0,
    }),
    nowRepeats: async (projectId, repeat): Promise<void> => {
      const known = client.getQueryData<RepeatOfOne>(queryKey);
      if (known === undefined) return;
      const { id, rule, nextOn, pausedAt, setBy, startsOn } = repeat;
      const of = { id, projectId, occursOn: startsOn, rule, nextOn, pausedAt, setBy };
      await put({ kind: 'one', item: known.item, of, repeat });
    },
    reads: {
      readAgain: async (): Promise<ItemRepeat | null> => {
        const answer = await read();
        await put(answer);
        return answer.kind === 'one' ? answer.repeat : null;
      },
      hold: async (repeat): Promise<void> => {
        const known = client.getQueryData<RepeatOfOne>(queryKey);
        if (known?.kind === 'one') await put({ ...known, repeat });
      },
      // Its window closes with it, and keeps nothing.
      gone: () => Promise.resolve(),
      itemsChanged,
    },
  };
};
