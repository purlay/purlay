/**
 * What happens to the texts a person writes as an item's description (`unsaved-descriptions.ts`) as they write, leave the field,
 * press Save or Use mine, and as saves are answered. One save is out at a time, over a write that left the description alone and
 * never over somebody else's description. Without the page: `use-description-draft.ts` gives it the panel's item, server and words.
 */
import type { WorkItem } from '@purlay/types';
import { isApiError } from '../../data/errors';
import type { DescriptionText } from './description-editor';
import {
  sameDescription,
  type Sending,
  type Unsaved,
  type UnsavedStore,
  type UnsavedText,
} from './unsaved-descriptions';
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
  written,
  against,
  base,
  here,
  write,
  read,
}: {
  readonly written: DescriptionText;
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
      // It landed before, though its answer was lost.
      if (sameDescription({ text: current.body, format: current.bodyFormat }, written))
        return { kind: 'saved', at: current.updatedAt };
      if (current.body !== base) return { kind: 'theirs', current };
      expected = current.updatedAt;
    }
  }
  return { kind: 'stale', at: expected, failure: null };
};

export interface DescriptionTools {
  /** The item as the panel shows it. */
  readonly item: Pick<WorkItem, 'updatedAt' | 'body' | 'bodyFormat'>;
  /** Whether the page is still the writer's. */
  readonly here: () => boolean;
  readonly write: (
    written: DescriptionText,
    against: string,
    sending: (at: string) => void,
  ) => Promise<{ readonly updatedAt: string }>;
  readonly read: () => Promise<WorkItem | null>;
  /** Has the panel's item read again. */
  readonly reread: () => Promise<void>;
  readonly say: {
    /** Offers a text that gave way, for as long as it is offered. */
    readonly offer: (text: UnsavedText, use: () => void, close: () => void) => void;
    readonly tooLong: (text: UnsavedText) => void;
    readonly stale: (text: UnsavedText, failure: unknown) => void;
    readonly failed: (failure: unknown) => void;
  };
}

export interface DescriptionWriter {
  /** The field's text changed; `null` when it is put back to what is stored. */
  readonly change: (written: DescriptionText | null) => void;
  /** The Save button: once it lands, what was offered then is not theirs to choose any more. */
  readonly save: () => void;
  /** The field was left: saved when it changed, kept and said when it may not be. What is offered stays. */
  readonly leave: () => void;
  /** The panel was closed. */
  readonly closed: () => void;
  /** The item was read: what it holds is not unsaved. */
  readonly readBack: () => void;
}

export const fieldText = ({ texts }: Pick<Unsaved, 'texts'>): UnsavedText | undefined =>
  texts.find(({ state }) => state === 'field');

export const isTooLong = ({ written }: UnsavedText): boolean =>
  bodyProblem(written.text) === 'tooLong';

let nextId = 1;
let nextTurn = 1;

interface RecordChanges {
  readonly textOf: (id: number) => UnsavedText | undefined;
  readonly add: (text: Omit<UnsavedText, 'id'>) => void;
  readonly update: (id: number, change: Partial<UnsavedText>) => void;
  readonly remove: (gone: (text: UnsavedText) => boolean) => void;
  readonly unqueue: (id: number) => void;
  /** The server has what was sent, as the item of time `at`: every text left is saved after the person's own write. */
  readonly landed: (sent: Sending, at: string) => void;
}

/** The record's own changes: each leaves every other text as it is. */
const changesOf = ({ read, set, shown }: UnsavedStore): RecordChanges => {
  const keep = (texts: readonly UnsavedText[]): void => {
    const queue = read().queue.filter(({ id }) => texts.some((each) => each.id === id));
    set({ texts, queue });
  };
  return {
    textOf: (id: number): UnsavedText | undefined => read().texts.find((each) => each.id === id),
    add: (text: Omit<UnsavedText, 'id'>): void => {
      set({ texts: [...read().texts, { ...text, id: nextId++ }] });
    },
    update: (id: number, change: Partial<UnsavedText>): void => {
      set({ texts: read().texts.map((each) => (each.id === id ? { ...each, ...change } : each)) });
    },
    remove: (gone: (text: UnsavedText) => boolean): void => {
      if (read().texts.some(gone)) keep(read().texts.filter((each) => !gone(each)));
    },
    unqueue: (id: number): void => {
      set({ queue: read().queue.filter((each) => each.id !== id) });
    },
    landed: ({ written, replaces }: Sending, at: string): void => {
      const next = { against: at, base: written.text };
      keep(
        read().texts.flatMap((each) => {
          const has = sameDescription(each.written, written);
          if (has && each.state === 'field' && shown()) return [{ ...each, ...next, landed: true }];
          const replaced = each.state === 'offered' && replaces.includes(each.id);
          return has || each.landed || replaced ? [] : [{ ...each, ...next }];
        }),
      );
    },
  };
};

/** What the answer to a save does to its text: gone once the server has it, or else back in the field or offered. */
const settle = async (
  { id, written }: Sending,
  outcome: SaveOutcome,
  {
    store,
    tools: { here, reread, say },
    offer,
  }: {
    readonly store: UnsavedStore;
    readonly tools: DescriptionTools;
    readonly offer: (id: number) => void;
  },
): Promise<void> => {
  const { textOf, update, unqueue, landed } = changesOf(store);
  const text = textOf(id);
  if (outcome.kind === 'saved') {
    landed({ id, written, replaces: store.read().out?.replaces ?? [] }, outcome.at);
    if (here()) await reread();
  } else if (text === undefined) {
    // Put back to what was stored meanwhile: there is nothing to keep or to offer.
    if (here()) await reread();
  } else if (outcome.kind === 'theirs') {
    const { current } = outcome;
    unqueue(id);
    // As far as they had written it by now, and against theirs from here on.
    update(id, {
      state: 'offered',
      theirs: current,
      against: current.updatedAt,
      base: current.body,
    });
    if (here()) await reread();
    offer(id);
  } else {
    update(id, {
      against: outcome.at,
      ...(text.state === 'asked' ? { state: 'offered' as const } : {}),
    });
    offer(id);
    if (!here()) return;
    if (outcome.kind === 'failed') {
      say.failed(outcome.failure);
      return;
    }
    if (text.state === 'field' && sameDescription(text.written, written))
      say.stale(text, outcome.failure);
    await reread();
  }
};

export const descriptionWriter = (
  store: UnsavedStore,
  tools: () => DescriptionTools,
): DescriptionWriter => {
  const { read, set } = store;
  const { textOf, add, update, remove, unqueue } = changesOf(store);
  // What this opening of the panel sent: left again as it is, it is not sent again; a later opening tries anew.
  let tried: Sending | null = null;

  const offer = (id: number): void => {
    const text = textOf(id);
    if (text?.state !== 'offered') return;
    tools().say.offer(
      text,
      () => {
        useMine(id);
      },
      () => {
        remove((each) => each.id === id && each.state === 'offered');
      },
    );
  };

  const sendNext = async (): Promise<void> => {
    const { out, queue } = read();
    const [next, ...others] = queue;
    const text = next === undefined ? undefined : textOf(next.id);
    if (out !== null || next === undefined || text === undefined) return;
    const turn = nextTurn++;
    set({ out: { ...next, turn }, queue: others });
    tried = next;
    const outcome = await sendDescription({
      written: next.written,
      against: text.against,
      base: text.base,
      here: tools().here,
      write: (at, sending) => tools().write(next.written, at, sending),
      read: tools().read,
    });
    // Signed out meanwhile, what they wrote was forgotten: this save is nobody's any more.
    if (read().out?.turn !== turn) return;
    await settle(next, outcome, { store, tools: tools(), offer });
    if (read().out?.turn !== turn) return;
    set({ out: null });
    // What was asked for while this save was out goes now, against the item as this one left it.
    void sendNext();
  };

  const ask = ({ id, written }: UnsavedText, replaces: readonly number[]): void => {
    const { out, queue } = read();
    const before = queue.find((each) => each.id === id)?.replaces ?? [];
    const others = queue.filter((each) => each.id !== id);
    const all = [...new Set([...before, ...replaces])];
    if (out?.id === id && sameDescription(out.written, written)) {
      set({ out: { ...out, replaces: [...out.replaces, ...all] }, queue: others });
      return;
    }
    set({ queue: [...others, { id, written, replaces: all }] });
    void sendNext();
  };

  /** Into the field while that is as stored, or else beside what is being written there: neither takes the other's place. */
  const useMine = (id: number): void => {
    const text = textOf(id);
    if (text?.state !== 'offered') return;
    const field = fieldText(read());
    const free = field === undefined || field.landed;
    if (free) {
      remove((each) => each.state === 'field');
      update(id, { state: 'field' });
    }
    if (isTooLong(text)) {
      tools().say.tooLong(text);
      offer(id);
      return;
    }
    if (!free) update(id, { state: 'asked' });
    ask(text, []);
  };

  const leave = (): void => {
    const text = fieldText(read());
    if (text === undefined || text.landed) return;
    if (isTooLong(text)) {
      unqueue(text.id);
      tools().say.tooLong(text);
      return;
    }
    const again = tried?.id === text.id && sameDescription(tried.written, text.written);
    if (again && read().out?.id !== text.id) return;
    ask(text, []);
  };

  return {
    leave,
    change: (written): void => {
      const text = fieldText(read());
      // Put back to what is stored, it is undone: neither sent after the save on its way nor there at the next opening.
      if (written === null) remove((each) => each.state === 'field');
      // A text begins against the item as it is then; one kept from an earlier opening is still against the item as it was, so a
      // change of the description by somebody else since is refused, shown and offered as Use mine, never written over unseen.
      else if (text === undefined) {
        const { updatedAt, body } = tools().item;
        add({
          written,
          against: updatedAt,
          base: body,
          state: 'field',
          theirs: null,
          landed: false,
        });
      } else update(text.id, { written, landed: false });
    },
    save: (): void => {
      const { texts } = read();
      const text = fieldText({ texts });
      if (text === undefined) return;
      const offered = texts.filter(({ state }) => state === 'offered').map(({ id }) => id);
      if (isTooLong(text)) tools().say.tooLong(text);
      else if (text.landed) remove(({ id }) => offered.includes(id));
      else ask(text, offered);
    },
    closed: (): void => {
      // Landed, and only waiting to be read back: the item has it.
      if (fieldText(read())?.landed === true) remove((each) => each.state === 'field');
      else leave();
    },
    readBack: (): void => {
      const { item } = tools();
      const stored = { text: item.body, format: item.bodyFormat };
      const { out } = read();
      remove(
        (each) =>
          each.id !== out?.id &&
          (sameDescription(each.written, stored) ||
            // Its save is behind the item read: somebody has written since.
            (each.landed && item.updatedAt > each.against)),
      );
    },
  };
};
