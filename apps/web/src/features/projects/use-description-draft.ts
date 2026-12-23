/**
 * The item panel's description as the person is writing it (`item-description.tsx`): the draft, what it was written against,
 * and its save, which goes again over a write that left the description alone and never over somebody else's description.
 */
import { useEffect, useRef, useState } from 'react';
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
import { sameDescription, unsavedDescriptionOf } from './unsaved-descriptions';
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

/** The person writing: what they have written for the item and not saved, and whether the page is still theirs. */
const useWriter = (
  itemId: string,
): {
  readonly unsaved: ReturnType<typeof unsavedDescriptionOf>;
  readonly here: () => boolean;
} => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const userId = useSession().user.id;
  return {
    unsaved: unsavedDescriptionOf(client, { userId, workspaceId: workspace.id, itemId }),
    here: () => isPersonHere(client, userId),
  };
};

export const useDescriptionDraft = ({
  item,
  people,
  readOnly,
  changes,
}: {
  readonly item: WorkItem;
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
  const say = useDescriptionToasts(item.id, people);
  const { unsaved, here } = useWriter(item.id);
  // A text kept from an earlier opening is saved against the item as it was then: a change of the description by somebody
  // else since is refused, shown and offered as Use mine, never written over unseen.
  const [kept] = useState(unsaved.read);
  const [draft, setDraft] = useState<DescriptionText | null>(kept?.written ?? null);
  const [busy, setBusy] = useState(false);
  // What the draft was written against: the item's time of change and its description when the person began, and after
  // each of their own saves, the time that save gave the item.
  const against = useRef(kept?.against ?? item.updatedAt);
  const base = useRef(kept?.base ?? item.body);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  // A draft begins against the item as it is then.
  const change = (written: DescriptionText | null): void => {
    if (written !== null && latestDraft.current === null) {
      against.current = item.updatedAt;
      base.current = item.body;
    }
    // Put back to what is stored, a kept text is undone: the next opening does not bring it back.
    if (written === null) unsaved.forget();
    setDraft(written);
  };

  // The item read back holds what the person wrote (their save landed): the field is the item's again.
  useEffect(() => {
    const written = latestDraft.current;
    if (written !== null && written.text === item.body && written.format === item.bodyFormat)
      setDraft(null);
  }, [item.body, item.bodyFormat]);

  const reread = (): Promise<void> =>
    client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'one', item.id] });
  // A save on its way, read at once; and the latest text asked for meanwhile, sent when it has its answer.
  const saving = useRef(false);
  const held = useRef<DescriptionText | null>(null);
  const sent = useRef<DescriptionText | null>(null);

  const keep = (written: DescriptionText): void => {
    unsaved.keep({ written, against: against.current, base: base.current });
  };
  /** A text that did not land, kept as last sent (`at`) and there in the field; `false` when it was undone or written further. */
  const keepRefused = (written: DescriptionText, at: string): boolean => {
    if (!unsaved.holds(written)) return false;
    against.current = at;
    keep(written);
    if (latestDraft.current === null) setDraft(written);
    return true;
  };

  /** Theirs is shown, and Use mine saves the person's text again, as far as they had written it. */
  const giveWay = async (written: DescriptionText, current: WorkItem): Promise<void> => {
    // A kept text goes: Use mine holds it now, and theirs is what the next opening shows.
    const mine = latestDraft.current ?? unsaved.read()?.written ?? written;
    unsaved.forget();
    held.current = null;
    // Not saved: the same words typed again over theirs are a change to send, not one already sent.
    sent.current = null;
    setDraft(null);
    await reread();
    say.theirs(current, () => {
      against.current = current.updatedAt;
      base.current = current.body;
      submit(mine);
    });
  };

  const settle = async (written: DescriptionText, outcome: SaveOutcome): Promise<void> => {
    switch (outcome.kind) {
      case 'saved':
        if (unsaved.holds(written)) unsaved.forget();
        say.saved();
        // What the next save is against: the item as this one left it, the person's own write.
        against.current = outcome.at;
        base.current = written.text;
        await reread();
        return;
      case 'theirs':
        await giveWay(written, outcome.current);
        return;
      case 'failed':
        keepRefused(written, outcome.at);
        say.failed(outcome.failure);
        return;
      case 'stale':
        if (keepRefused(written, outcome.at)) say.stale(written, outcome.failure);
        await reread();
    }
  };

  const save = async (written: DescriptionText): Promise<void> => {
    keep(written);
    if (saving.current) {
      held.current = written;
      return;
    }
    saving.current = true;
    sent.current = written;
    setBusy(true);
    try {
      const outcome = await sendDescription({
        against: against.current,
        base: base.current,
        here,
        // In its turn among the person's other writes of the item, and one of them (#1992).
        write: (at, sending) =>
          changes.write(item.id, at, { body: written.text, bodyFormat: written.format }, sending),
        read: () => api.workItem(workspace.id, item.id).catch(() => null),
      });
      if (here()) await settle(written, outcome);
    } finally {
      saving.current = false;
      setBusy(false);
      // What was asked for while this save was out goes now, against the item as this one left it.
      const next = held.current;
      held.current = null;
      if (next !== null && !sameDescription(next, written)) void save(next);
    }
  };

  /** Saves a text, or keeps it and says so when it is over the limit. */
  const submit = (written: DescriptionText): void => {
    if (bodyProblem(written.text) !== 'tooLong') {
      void save(written);
      return;
    }
    keep(written);
    say.tooLong(written);
  };

  const leave = (): void => {
    const written = latestDraft.current;
    if (readOnly || written === null) return;
    if (sent.current !== null && sameDescription(written, sent.current) && !saving.current) return;
    submit(written);
  };
  // Leaving by closing the panel or opening another item unmounts the field without a blur: the latest text is left then.
  const leaveLatest = useRef(leave);
  leaveLatest.current = leave;
  useEffect(
    () => (): void => {
      leaveLatest.current();
    },
    [],
  );

  return {
    draft,
    busy,
    tooLong: draft !== null && bodyProblem(draft.text) === 'tooLong',
    change,
    save: submit,
    leave,
  };
};
