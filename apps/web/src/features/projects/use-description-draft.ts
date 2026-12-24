/**
 * The item panel's description as the person is writing it (`item-description.tsx`): the panel's item, server and toasts given to
 * what keeps and saves the texts (`description-writer.ts`), and the field's text as it stands. What is written is the item's, not
 * the panel's (`unsaved-descriptions.ts`).
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User, WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { isPersonHere } from '../../data/person-here';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import type { DescriptionText } from './description-editor';
import {
  descriptionWriter,
  fieldText,
  isTooLong,
  type DescriptionTools,
} from './description-writer';
import type { OptimisticChanges } from './optimistic-change';
import { useProjectsApi } from './projects-api';
import { unsavedDescriptionOf } from './unsaved-descriptions';
import { useDescriptionToasts } from './use-description-toasts';

export const useDescriptionDraft = ({
  item,
  itemKey,
  people,
  readOnly,
  changes,
}: {
  readonly item: WorkItem;
  readonly itemKey: string;
  readonly people: readonly User[];
  readonly readOnly: boolean;
  readonly changes: OptimisticChanges;
}): {
  /** What the person has written, until the item holds it; `null` while the description is as stored. */
  readonly draft: DescriptionText | null;
  readonly busy: boolean;
  readonly tooLong: boolean;
  readonly change: (written: DescriptionText | null) => void;
  /** The Save button. */
  readonly save: () => void;
  /** The text as the person left it: saved when it changed, kept and said when it may not be. */
  readonly leave: () => void;
} => {
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const userId = useSession().user.id;
  const store = useMemo(
    () => unsavedDescriptionOf(client, { userId, workspaceId: workspace.id, itemId: item.id }),
    [client, userId, workspace.id, item.id],
  );
  const say = useDescriptionToasts({ item, itemKey, people, store });
  const tools: DescriptionTools = {
    item,
    here: () => isPersonHere(client, userId),
    // In its turn among the person's other writes of the item, and one of them (#1992).
    write: ({ text, format }, against, sending) =>
      changes.write(item.id, against, { body: text, bodyFormat: format }, sending),
    read: () => api.workItem(workspace.id, item.id).catch(() => null),
    reread: () =>
      client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one', item.id] }),
    say,
  };
  const latest = useRef({ tools, readOnly });
  latest.current = { tools, readOnly };
  const writer = useMemo(() => descriptionWriter(store, () => latest.current.tools), [store]);
  const unsaved = useSyncExternalStore(store.subscribe, store.read, store.read);

  // The item read back holds what the person wrote, whether or not its save was answered: the field is the item's again.
  useEffect(() => {
    writer.readBack();
  }, [writer, unsaved, item.body, item.bodyFormat, item.updatedAt]);
  // Leaving by closing the panel or opening another item unmounts the field without a blur: the latest text is left then.
  useEffect(() => {
    const hide = store.show();
    return (): void => {
      hide();
      if (!latest.current.readOnly) writer.closed();
    };
  }, [store, writer]);

  const field = fieldText(unsaved);
  return {
    draft: field?.written ?? null,
    busy: unsaved.out !== null,
    tooLong: field !== undefined && isTooLong(field),
    change: writer.change,
    save: writer.save,
    leave: (): void => {
      if (!readOnly) writer.leave();
    },
  };
};
