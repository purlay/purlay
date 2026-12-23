/**
 * The item panel's description as the person is writing it (`item-description.tsx`): the draft, what it was written against,
 * and its save, which goes again over a write that left the description alone and never over somebody else's description. What is
 * written is the item's, not the panel's (`unsaved-descriptions.ts`).
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { User, WorkItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { isPersonHere } from '../../data/person-here';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import type { DescriptionText } from './description-editor';
import type { OptimisticChanges } from './optimistic-change';
import { useProjectsApi } from './projects-api';
import { descriptionWritingOf, sameDescription, type WritingStore } from './unsaved-descriptions';
import { useDescriptionToasts } from './use-description-toasts';
import { bodyProblem } from './work-item-text';

/** How many times a save goes again against a write that did not touch what it saves, before it says it failed. */
const STALE_RETRIES = 3;

/** How a save ended; `at` is the item's time of change it was last sent against, or that it gave the item. */
type SaveOutcome =
  | { readonly kind: 'saved'; readonly at: string }
  | { readonly kind: 'failed'; readonly at: string; readonly failure: unknown }
  /** Refused as stale each time, the description untouched, or with no way to read whose the change was (`failure`). */
  | { readonly kind: 'stale'; readonly at: string; readonly failure: unknown }
  /** Somebody else changed the description itself: the item as it is. */
  | { readonly kind: 'theirs'; readonly current: WorkItem };

/**
 * Sends a save until it lands. A write between that left the description alone (the person's own change of a field, or
 * another's) is no conflict for it: the save goes again against the item as it is, a few times at most.
 */
const sendDescription = async ({
  against,
  base,
  here,
  write,
  read,
}: {
  readonly against: string;
  /** The description the text was written against. */
  readonly base: string;
  /** Whether the page is still the writer's. */
  readonly here: () => boolean;
  readonly write: (
    against: string,
    sending: (at: string) => void,
  ) => Promise<{ readonly updatedAt: string }>;
  /** The item as it is now; `null` when it cannot be read. */
  readonly read: () => Promise<WorkItem | null>;
}): Promise<SaveOutcome> => {
  let expected = against;
  const sending = (at: string): void => {
    // Its turn may come, or it may go again, after they left: it is never sent under whoever is here then.
    if (!here()) throw new Error('The person who wrote the description has left.');
    expected = at;
  };
  for (let attempt = 0; attempt < STALE_RETRIES; attempt += 1) {
    try {
      const answer = await write(expected, sending);
      return { kind: 'saved', at: answer.updatedAt };
    } catch (failure) {
      if (!isApiError(failure) || failure.code !== 'WORK_ITEM_CHANGED')
        return { kind: 'failed', at: expected, failure };
      const current = await read();
      if (current === null) return { kind: 'stale', at: expected, failure };
      if (current.body !== base) return { kind: 'theirs', current };
      expected = current.updatedAt;
    }
  }
  return { kind: 'stale', at: expected, failure: null };
};

/** What the person has written for the item, and whether the page is still theirs. */
const useWriter = (
  itemId: string,
): { readonly writing: WritingStore; readonly here: () => boolean } => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const userId = useSession().user.id;
  return useMemo(
    () => ({
      writing: descriptionWritingOf(client, { userId, workspaceId: workspace.id, itemId }),
      here: () => isPersonHere(client, userId),
    }),
    [client, userId, workspace.id, itemId],
  );
};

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
  readonly save: (written: DescriptionText) => void;
  /** The text as the person left it: saved when it changed, kept and said when it may not be. */
  readonly leave: () => void;
} => {
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { writing, here } = useWriter(item.id);
  const { read, set } = writing;
  const say = useDescriptionToasts({ item, itemKey, people, now: () => read().draft });
  const { draft, saving } = useSyncExternalStore(writing.subscribe, read, read);

  // The text this opening of the panel sent: left again as it is, it is not sent again; a later opening tries anew.
  const sent = useRef<DescriptionText | null>(null);

  const change = (written: DescriptionText | null): void => {
    // Put back to what is stored, it is undone: neither sent after the save on its way nor there at the next opening.
    if (written === null) set({ draft: null, held: null });
    // A draft begins against the item as it is then; one kept from an earlier opening is still against the item as it was, so a
    // change of the description by somebody else since is refused, shown and offered as Use mine, never written over unseen.
    else if (read().draft === null)
      set({ draft: written, against: item.updatedAt, base: item.body });
    else set({ draft: written });
  };

  // The item read back holds what the person wrote, whether or not its save was answered: the field is the item's again.
  useEffect(() => {
    const written = read().draft;
    if (written !== null && sameDescription(written, { text: item.body, format: item.bodyFormat }))
      set({ draft: null });
  }, [item.body, item.bodyFormat, read, set]);

  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one', item.id] });

  /** Offers a text that somebody else's description took the place of, to be saved over theirs. */
  const offer = (mine: DescriptionText, theirs: WorkItem): void => {
    say.theirs(theirs, () => {
      set({ draft: read().draft ?? mine, against: theirs.updatedAt, base: theirs.body });
      submit(mine, () => {
        offer(mine, theirs);
      });
    });
  };

  /** Theirs is shown, and Use mine saves the person's text again, as far as they had written it. */
  const giveWay = async (written: DescriptionText, theirs: WorkItem): Promise<void> => {
    const mine = read().draft ?? written;
    // Not saved: the same words typed again over theirs are a change to send, not one already sent.
    sent.current = null;
    set({ draft: null, held: null });
    await reread();
    offer(mine, theirs);
  };

  const settle = async (written: DescriptionText, outcome: SaveOutcome): Promise<void> => {
    // As last sent, unless it was undone or written further meanwhile.
    const { draft: latest } = read();
    const stands = latest !== null && sameDescription(latest, written);
    switch (outcome.kind) {
      case 'saved':
        // What the next save is against: the item as this one left it, the person's own write. The field keeps the text until
        // the item is read back; with no panel open there is nothing to wait for.
        set({ against: outcome.at, base: written.text, landed: true });
        if (stands && !writing.shown()) set({ draft: null });
        say.saved();
        await reread();
        return;
      case 'theirs':
        await giveWay(written, outcome.current);
        return;
      case 'failed':
        if (stands) set({ against: outcome.at });
        say.failed(outcome.failure);
        return;
      case 'stale':
        if (stands) {
          set({ against: outcome.at });
          say.stale(written, outcome.failure);
        }
        await reread();
    }
  };

  /** `otherwise` has the text again when it did not land and the field holds another one by then. */
  const save = async (written: DescriptionText, otherwise?: () => void): Promise<void> => {
    const { draft: latest, saving: out, against, base } = read();
    if (out) {
      set({ draft: latest ?? written, held: written });
      return;
    }
    set({ draft: latest ?? written, saving: true, sent: written, landed: false });
    sent.current = written;
    const outcome = await sendDescription({
      against,
      base,
      here,
      // In its turn among the person's other writes of the item, and one of them (#1992).
      write: (at, sending) =>
        changes.write(item.id, at, { body: written.text, bodyFormat: written.format }, sending),
      read: () => api.workItem(workspace.id, item.id).catch(() => null),
    });
    // Signed out meanwhile, what they wrote was forgotten: this save is nobody's any more.
    if (read().sent !== written) return;
    if (here()) {
      const { draft: other } = read();
      const elsewhere = other !== null && !sameDescription(other, written);
      await settle(written, outcome);
      if (outcome.kind !== 'saved' && elsewhere) otherwise?.();
    }
    // What was asked for while this save was out goes now, against the item as this one left it.
    const { held: next } = read();
    set({ saving: false, held: null });
    if (next !== null && !sameDescription(next, written)) void save(next);
  };

  /** Saves a text, or keeps it and says so when it is over the limit. */
  const submit = (written: DescriptionText, otherwise?: () => void): void => {
    if (bodyProblem(written.text) === 'tooLong') say.tooLong(written);
    else void save(written, otherwise);
  };

  const leave = (): void => {
    const { draft: written, saving: out } = read();
    if (readOnly || written === null) return;
    if (sent.current !== null && sameDescription(written, sent.current) && !out) return;
    submit(written);
  };
  // Leaving by closing the panel or opening another item unmounts the field without a blur: the latest text is left then.
  const leaveLatest = useRef(leave);
  leaveLatest.current = leave;
  useEffect(
    () => (): void => {
      const { draft: written, sent: last, saving: out, landed } = read();
      // Landed, and only waiting to be read back: the item has it.
      if (landed && !out && written !== null && last !== null && sameDescription(written, last))
        set({ draft: null });
      else leaveLatest.current();
    },
    [read, set],
  );

  return {
    draft,
    busy: saving,
    tooLong: draft !== null && bodyProblem(draft.text) === 'tooLong',
    change,
    save: submit,
    leave,
  };
};
