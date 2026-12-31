/**
 * What happens to the texts a person writes as an item's description (`unsaved-descriptions.ts`) as they write, leave the field,
 * press Save or Use mine, and as saves are answered. One save is out at a time, over a write that left the description alone and
 * never over somebody else's description. Without the page: `use-description-draft.ts` gives it the panel's item, server and words.
 */
import type { WorkItem } from '@purlay/types';
import { isApiError, isUnconfirmedMutation } from '../../data/errors';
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
  /** `sent` is false when it never left the page, so that the server cannot hold it. */
  | {
      readonly kind: 'failed';
      readonly at: string;
      readonly failure: unknown;
      readonly sent: boolean;
    }
  /** Refused as stale each time, the description untouched, or with no way to read whose the change was (`failure`). */
  | { readonly kind: 'stale'; readonly at: string; readonly failure: unknown }
  /** Somebody else changed the description itself: the item as it is. */
  | { readonly kind: 'theirs'; readonly current: WorkItem };

const storedIn = ({
  body,
  bodyFormat,
}: Pick<WorkItem, 'body' | 'bodyFormat'>): DescriptionText => ({
  text: body,
  format: bodyFormat,
});

/**
 * Sends a save until it lands. A write between that left the description alone (the person's own change of a field, or
 * another's) is no conflict for it, nor is an earlier save of theirs whose answer was lost: the save goes again against the item
 * as it is, a few times at most.
 */
const sendDescription = async ({
  written,
  against,
  base,
  here,
  write,
  read,
  claim,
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
  /** Whether the item holds a save of the person's whose answer was lost, which is theirs from here on. */
  readonly claim: (current: WorkItem) => boolean;
}): Promise<SaveOutcome> => {
  let expected = against;
  let under = base;
  let sent = false;
  const sending = (at: string): void => {
    // Its turn may come, or it may go again, after they left: it is never sent under whoever is here then.
    if (!here()) throw new Error('The person who wrote the description has left.');
    expected = at;
    sent = true;
  };
  for (let attempt = 0; attempt < STALE_RETRIES; attempt += 1) {
    sent = false;
    try {
      const answer = await write(expected, sending);
      return { kind: 'saved', at: answer.updatedAt };
    } catch (failure) {
      if (!isApiError(failure) || failure.code !== 'WORK_ITEM_CHANGED')
        return { kind: 'failed', at: expected, failure, sent };
      const current = await read();
      if (current === null) return { kind: 'stale', at: expected, failure };
      // It landed before, though its answer was lost.
      if (sameDescription(storedIn(current), written))
        return { kind: 'saved', at: current.updatedAt };
      if (claim(current)) under = current.body;
      if (current.body !== under) return { kind: 'theirs', current };
      expected = current.updatedAt;
    }
  }
  return { kind: 'stale', at: expected, failure: null };
};

export interface DescriptionTools {
  /** The item as the panel shows it. */
  readonly item: WorkItem;
  /** The person who writes. */
  readonly userId: string;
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
    /** Offers a text the person may no longer save, to be copied, for as long as it is offered. */
    readonly refused: (text: UnsavedText, close: () => void) => void;
    readonly tooLong: (text: UnsavedText) => void;
    readonly stale: (text: UnsavedText, failure: unknown) => void;
    readonly failed: (failure: unknown) => void;
  };
}

export interface DescriptionWriter {
  /** The field's text changed; `null` when it is put back to what is stored. */
  readonly change: (written: DescriptionText | null) => void;
  /** The Save button: once it lands, what was offered then and no choice has set aside is not theirs to choose any more. */
  readonly save: () => void;
  /** The field was left, or its panel closed: saved when it changed, kept and said when it may not be. What is offered stays. */
  readonly leave: () => void;
  /** The item was read: what it holds is not unsaved. */
  readonly readBack: () => void;
}

export const fieldText = ({ texts }: Pick<Unsaved, 'texts'>): UnsavedText | undefined =>
  texts.find(({ state }) => state === 'field');

export const isTooLong = ({ written }: UnsavedText): boolean =>
  bodyProblem(written.text) === 'tooLong';

/** The item is gone from the person or no longer theirs to change: sent again, the save would be refused again. */
const isRefusedForGood = (outcome: SaveOutcome): boolean =>
  outcome.kind === 'failed' &&
  isApiError(outcome.failure) &&
  (outcome.failure.status === 403 || outcome.failure.status === 404);

/** A kept text as the table of D-384 names it. */
type KeptKind = 'field' | 'saved' | 'offered' | 'setAside' | 'refused';

const kindOf = ({ state, landed, refused, aside }: UnsavedText): KeptKind => {
  if (state === 'field') return landed ? 'saved' : 'field';
  if (refused) return 'refused';
  return aside ? 'setAside' : 'offered';
};

/** The table's Save column: what pressing Save takes away once the field's text lands (#2554). */
const GOES_WITH_SAVE: Readonly<Record<KeptKind, boolean>> = {
  field: false,
  saved: false,
  offered: true,
  setAside: false,
  refused: false,
};

const isReplaceable = (text: UnsavedText): boolean => GOES_WITH_SAVE[kindOf(text)];

/**
 * The table's last column, for a text whose words the server has. The field's stays, as saved, until the item is read back. One
 * set aside stays while the field's text is still to be saved over it, for the server may not hold its words after that. Every
 * other goes.
 */
const isToBeReplaced = (text: UnsavedText, texts: readonly UnsavedText[]): boolean =>
  kindOf(text) === 'setAside' &&
  texts.some((each) => kindOf(each) === 'field' && each.id !== text.id);

/** A text from here on against an item with another description, which it gave way to. */
const gaveWayTo = (
  item: WorkItem,
  userId: string,
): Pick<UnsavedText, 'theirs' | 'against' | 'base' | 'over'> => ({
  theirs: item,
  against: item.updatedAt,
  base: item.body,
  // Written in another tab of theirs, perhaps: chosen over it, the text leaves it offered.
  over: item.updatedBy === userId ? storedIn(item) : null,
});

/** The text the server holds that a chosen one is to be saved over, as the offer it becomes; `null` when it is somebody else's. */
const offerOfStored = (
  { over: written, against, base, theirs }: UnsavedText,
  userId: string,
): Pick<UnsavedText, 'written' | 'against' | 'base' | 'theirs' | 'state' | 'aside'> | null => {
  if (written === null) return null;
  // Shown as a change nobody is named for, it is still that. Any later one is a save of the person's own, in somebody else's
  // words perhaps.
  const isShown = theirs?.updatedBy === userId && sameDescription(storedIn(theirs), written);
  return {
    written,
    against,
    base,
    theirs: isShown ? theirs : null,
    state: 'offered',
    aside: true,
  };
};

let nextId = 1;
let nextTurn = 1;

interface RecordChanges {
  readonly textOf: (id: number) => UnsavedText | undefined;
  readonly add: (
    text: Pick<UnsavedText, 'written' | 'against' | 'base' | 'state'> & Partial<UnsavedText>,
  ) => number;
  readonly update: (id: number, change: Partial<UnsavedText>) => void;
  readonly remove: (gone: (text: UnsavedText) => boolean) => void;
  readonly unqueue: (id: number) => void;
  /** The server has what was sent, as the item of time `at`: every text left is saved after the person's own write. */
  readonly landed: (sent: Sending, at: string) => void;
  /**
   * Remembers a save sent whose failure does not say whether it landed, once however often it is tried: the item it was sent
   * against last had none of the tries before. One that did land leaves none before it to wonder about.
   */
  readonly answered: (written: DescriptionText, outcome: SaveOutcome) => void;
  /**
   * What an item read says of the saves that had no answer. One of them in it is the person's own: every text left is saved after
   * it, and it is what gives way to a text they choose. An item changed since they were sent holds, or will hold, no other.
   */
  readonly claim: (item: Pick<WorkItem, 'updatedAt' | 'body' | 'bodyFormat'>) => boolean;
  /**
   * With no text of theirs in it the field shows the item's description: every offer has given way to that one now, and chosen
   * goes over it. Under a text in the field a later description is not seen, and an offer chosen then is refused (#3126). What
   * the person had saved before stays what a chosen one sets aside; an offer that would have to set aside both that and what they
   * saved in another tab does not move, and is asked about again.
   */
  readonly shown: (item: WorkItem, userId: string) => void;
}

/** The record's own changes: each leaves every other text as it is. */
const changesOf = ({ read, set }: UnsavedStore): RecordChanges => {
  const keep = (texts: readonly UnsavedText[]): void => {
    const queue = read().queue.filter(({ id }) => texts.some((each) => each.id === id));
    set({ texts, queue });
  };
  return {
    textOf: (id: number): UnsavedText | undefined => read().texts.find((each) => each.id === id),
    add: (text): number => {
      const id = nextId++;
      const rest = { over: null, theirs: null, aside: false, refused: false, landed: false };
      set({ texts: [...read().texts, { ...rest, ...text, id }] });
      return id;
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
      const { texts } = read();
      const next = { against: at, base: written.text, over: written };
      // The field's own text is what was sent: nothing is left to be saved over one set aside with the same words.
      const last = texts.some(
        (each) => each.state === 'field' && sameDescription(each.written, written),
      );
      keep(
        texts.flatMap((each) => {
          const has = sameDescription(each.written, written);
          // Kept until the item is read back, whether or not a panel shows it: one opened before that reads the item of before, and
          // a text written on from there would go over this one unseen, their own save carrying its time on (#2554).
          if (has && each.state === 'field') return [{ ...each, ...next, landed: true }];
          if (has && !last && isToBeReplaced(each, texts)) return [{ ...each, ...next }];
          // Set aside since Save was pressed over it, chosen and written further perhaps, it is not replaced any more.
          const replaced = isReplaceable(each) && replaces.includes(each.id);
          return has || each.landed || replaced ? [] : [{ ...each, ...next }];
        }),
      );
    },
    answered: (written, outcome): void => {
      const { unanswered } = read();
      if (outcome.kind === 'saved') set({ unanswered: [] });
      if (outcome.kind === 'failed' && outcome.sent && isUnconfirmedMutation(outcome.failure)) {
        const others = unanswered.filter((each) => !sameDescription(each.written, written));
        set({ unanswered: [...others, { written, against: outcome.at }] });
      }
    },
    claim: ({ updatedAt: at, body, bodyFormat }): boolean => {
      const { texts, unanswered } = read();
      const stored = storedIn({ body, bodyFormat });
      // One read before they were sent says nothing of them.
      const settled = unanswered.filter(({ against }) => at > against);
      if (settled.length === 0) return false;
      const isOwn = settled.some(({ written }) => sameDescription(written, stored));
      const next = { against: at, base: body, over: stored };
      set({
        unanswered: unanswered.filter((each) => !settled.includes(each)),
        ...(isOwn && {
          texts: texts.map((each) =>
            each.landed || each.against > at ? each : { ...each, ...next },
          ),
        }),
      });
      return isOwn;
    },
    shown: (item, userId): void => {
      const { texts } = read();
      if (fieldText({ texts }) !== undefined) return;
      const next = gaveWayTo(item, userId);
      const isBehind = ({ against, base, over }: UnsavedText): boolean =>
        item.updatedAt > against && item.body !== base && (over === null || next.over === null);
      if (!texts.some(isBehind)) return;
      set({
        texts: texts.map((each) =>
          isBehind(each) ? { ...each, ...next, over: next.over ?? each.over } : each,
        ),
      });
    },
  };
};

/** What the answer to a save does to its text: gone once the server has it, or else back in the field or offered. */
const settle = async (
  { id, written }: Sending,
  outcome: SaveOutcome,
  {
    store,
    tools: { here, reread, say, userId },
    offer,
  }: {
    readonly store: UnsavedStore;
    readonly tools: DescriptionTools;
    readonly offer: (id: number) => void;
  },
): Promise<void> => {
  const { textOf, update, remove, unqueue, landed, answered } = changesOf(store);
  answered(written, outcome);
  const text = textOf(id);
  // Set aside while its save was out, it is offered already.
  const offered = text?.state === 'offered';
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
    update(id, { state: 'offered', ...gaveWayTo(current, userId) });
    if (here()) await reread();
    if (!offered) offer(id);
  } else if (isRefusedForGood(outcome)) {
    unqueue(id);
    // The same words refused before are this notice's now: two alike could not be told apart.
    remove((each) => each.id !== id && each.refused && sameDescription(each.written, text.written));
    update(id, { state: 'offered', refused: true });
    // Offered already, as Use mine: that would only be refused again.
    offer(id);
    if (here()) await reread();
  } else {
    update(id, { against: outcome.at });
    if (!here() || offered) return;
    if (outcome.kind === 'failed') {
      say.failed(outcome.failure);
      return;
    }
    if (sameDescription(text.written, written)) say.stale(text, outcome.failure);
    await reread();
  }
};

export const descriptionWriter = (
  store: UnsavedStore,
  tools: () => DescriptionTools,
): DescriptionWriter => {
  const { read, set } = store;
  const { textOf, add, update, remove, unqueue, claim, shown } = changesOf(store);
  // What this opening of the panel sent: left again as it is, it is not sent again; a later opening tries anew.
  let tried: Sending | null = null;

  const offer = (id: number): void => {
    const text = textOf(id);
    if (text?.state !== 'offered') return;
    const close = (): void => {
      remove((each) => each.id === id && each.state === 'offered');
    };
    if (text.refused) tools().say.refused(text, close);
    else
      tools().say.offer(
        text,
        () => {
          useMine(id);
        },
        close,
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
      claim,
    });
    // Signed out meanwhile, what they wrote was forgotten: this save is nobody's any more.
    if (read().out?.turn !== turn) return;
    await settle(next, outcome, { store, tools: tools(), offer });
    if (read().out?.turn !== turn) return;
    set({ out: null });
    // What was asked for while this save was out goes now, against the item as this one left it.
    void sendNext();
  };

  /** What waits to be sent for a text: the offers it is to replace, and the writes of every other. */
  const waitingFor = (id: number): { replaces: readonly number[]; others: readonly Sending[] } => {
    const { queue } = read();
    return {
      replaces: queue.find((each) => each.id === id)?.replaces ?? [],
      others: queue.filter((each) => each.id !== id),
    };
  };

  /** The write on its way holds just these words: what waited for the text is not wanted, and that one takes its place. */
  const joinOut = (id: number, written: DescriptionText, replaces: readonly number[]): void => {
    const { out } = read();
    if (out === null || !sameDescription(out.written, written)) return;
    const waited = waitingFor(id);
    set({
      out: { ...out, replaces: [...out.replaces, ...waited.replaces, ...replaces] },
      queue: waited.others,
    });
  };

  const ask = ({ id, written }: UnsavedText, replaces: readonly number[]): void => {
    const { out } = read();
    if (out?.id === id && sameDescription(out.written, written)) {
      joinOut(id, written, replaces);
      return;
    }
    const waited = waitingFor(id);
    const all = [...new Set([...waited.replaces, ...replaces])];
    set({ queue: [...waited.others, { id, written, replaces: all }] });
    void sendNext();
  };

  /** What the field holds, or the server from the person's own save, gives way to a text they chose; the text to offer. */
  const setAside = (chosen: UnsavedText): number | null => {
    const field = fieldText(read());
    if (field !== undefined && !field.landed) {
      // Its save, if it is out, is let land: the chosen one goes after it.
      unqueue(field.id);
      update(field.id, { state: 'offered', aside: true, theirs: null });
      return field.id;
    }
    remove((each) => each.state === 'field');
    const stored = offerOfStored(chosen, tools().userId);
    if (stored === null) return null;
    const same = read().texts.find((each) => sameDescription(each.written, stored.written));
    if (same !== undefined) {
      if (same.id !== chosen.id) update(same.id, { aside: true });
      return null;
    }
    return add(stored);
  };

  /** Into the field, and saved: it and what it takes the place of change places, so neither is written over by the other. */
  const useMine = (id: number): void => {
    const text = textOf(id);
    if (text?.state !== 'offered') return;
    const before = setAside(text);
    update(id, { state: 'field', aside: false });
    if (before !== null) offer(before);
    if (isTooLong(text)) tools().say.tooLong(text);
    else ask(text, []);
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
        add({ written, against: updatedAt, base: body, state: 'field' });
      } else {
        update(text.id, { written, landed: false });
        // Put back to what is on its way, what waited behind it would be sent over it, unasked for (#2607).
        joinOut(text.id, written, []);
      }
    },
    save: (): void => {
      const { texts } = read();
      const text = fieldText({ texts });
      if (text === undefined) return;
      const offered = texts.filter(isReplaceable).map(({ id }) => id);
      if (isTooLong(text)) tools().say.tooLong(text);
      else if (text.landed) remove(({ id }) => offered.includes(id));
      else ask(text, offered);
    },
    readBack: (): void => {
      const { item } = tools();
      const stored = storedIn(item);
      if (read().out === null) claim(item);
      const { out, texts } = read();
      // One read before the last write known of, their own or another's, says nothing of what the server holds since, nor does
      // any while a save is out.
      const isLatest = out === null && texts.every(({ against }) => item.updatedAt >= against);
      remove(
        (each) =>
          each.id !== out?.id &&
          !isToBeReplaced(each, texts) &&
          ((sameDescription(each.written, stored) && (each.landed || isLatest)) ||
            // Its save is behind the item read: somebody has written since.
            (each.landed && item.updatedAt > each.against)),
      );
      if (out === null) shown(item, tools().userId);
    },
  };
};
