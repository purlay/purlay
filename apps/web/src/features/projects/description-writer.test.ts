/**
 * What a person writes as a description, walked through random orders of everything that can happen to it (#2490). Every write
 * adds a word of its own, so one rule can be held over all of them: no word ends without being held by the server, in the field,
 * offered, on its way, or dropped by the person. The walks are seeded, and the server answers when the walk says so.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import { WORK_ITEM_BODY_MAX, type WorkItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { aSession } from '../../testing/fixtures';
import {
  descriptionWriter,
  fieldText,
  type DescriptionTools,
  type DescriptionWriter,
} from './description-writer';
import {
  forgetUnsavedDescriptions,
  unsavedDescriptionOf,
  type UnsavedStore,
  type UnsavedText,
} from './unsaved-descriptions';

afterEach(forgetUnsavedDescriptions);

/** The walks of one test, and the seeds each begins after: a test each, so the slowest runner stays far from the limit. */
const WALKS = 300;
const PARTS = [0, 300, 600, 900, 1_200];
const STEPS = 60;
const USER = aSession().user.id;
const LONG = 'ğ'.repeat(WORK_ITEM_BODY_MAX);

/** mulberry32: the same walk for the same seed. */
const randomOf = (seed: number): (() => number) => {
  let state = seed;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
};

/** Lets every promise that can go on do so; nothing here waits for time. */
const turns = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
};

const wordsIn = (text: string): string[] => text.match(/\bw\d+\b/g) ?? [];

type Answer = 'ok' | 'stale' | 'lost' | 'refused' | 'refusedForGood';

interface Offer {
  readonly text: string;
  readonly use: () => void;
  readonly close: () => void;
}

interface Page {
  readonly steps: Readonly<Record<string, (random: () => number) => void>>;
  readonly copies: readonly unknown[];
  readonly store: UnsavedStore;
  readonly offers: ReadonlyMap<number, Offer>;
  readonly waiting: readonly unknown[];
  /** Leaves nothing on the page for the next walk, which goes and costs the same whatever was walked before it. */
  readonly end: () => void;
  /** The words that are nowhere any more, and that nobody dropped. */
  readonly lost: () => readonly string[];
}

interface Panel {
  readonly writer: DescriptionWriter;
  readonly hide: () => void;
}

/** The page of one item: a server that answers when told, the panel open or closed, and the toasts. */
const aPage = (): Page => {
  const client = new QueryClient();
  client.setQueryData(keys.me, aSession());
  const store = unsavedDescriptionOf(client, { userId: USER, workspaceId: 'w', itemId: 'i' });
  let clock = 0;
  const at = (): string => new Date(Date.UTC(2026, 11, 24, 10, 0, 0, ++clock)).toISOString();
  let held = { body: 'stored', bodyFormat: 'markdown', updatedAt: at() } as WorkItem;
  /** Every word the server has ever held. */
  const landed = new Set<string>();
  const dropped = new Set<string>();
  const offers = new Map<number, Offer>();
  const copies: { readonly id: number | undefined; readonly words: readonly string[] }[] = [];
  const waiting: ((answer: Answer) => void)[] = [];
  /** The offers there as Save was pressed. */
  const replaceable = new Set<number>();
  const drop = (text: string): void => {
    for (const each of wordsIn(text)) dropped.add(each);
  };
  let item = held;
  let here = true;
  let readable = true;
  /** What a read asked for a while ago, and still on its way, will show. */
  let oldRead = held;
  let word = 0;

  const stopReading = store.subscribe(() => {
    for (const [id, { text }] of offers) {
      const kept = store.read().texts.find((each) => each.id === id);
      if (kept?.state === 'offered') continue;
      offers.delete(id);
      // Only a save by the button may take one away, and only one that was there as it was pressed.
      if (kept === undefined && replaceable.has(id)) drop(text);
    }
  });
  const said = ({ id, written }: UnsavedText): void => {
    copies.push({ id, words: wordsIn(written.text) });
  };
  const tools = (): DescriptionTools => ({
    item,
    here: () => here,
    write: async ({ text, format }, against, sending): Promise<WorkItem> => {
      sending(against);
      const answer = await new Promise<Answer>((resolve) => {
        waiting.push(resolve);
      });
      if (answer === 'refused') throw new TypeError('Failed to fetch');
      if (answer === 'refusedForGood') throw new ApiError(403, 'FORBIDDEN', 'not yours to change');
      // Somebody's change of another field lands just before.
      if (answer === 'stale') held = { ...held, updatedAt: at() };
      if (against !== held.updatedAt) throw new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
      held = { ...held, body: text, bodyFormat: format, updatedAt: at() };
      for (const each of wordsIn(text)) landed.add(each);
      if (answer === 'lost') throw new TypeError('Failed to fetch');
      return held;
    },
    read: () => Promise.resolve(readable ? held : null),
    reread: (): Promise<void> => {
      if (readable) readAgain();
      return Promise.resolve();
    },
    say: {
      offer: ({ id, written }, use, close): void => {
        offers.set(id, { text: written.text, use, close });
      },
      tooLong: said,
      stale: said,
      failed: () => undefined,
    },
  });
  const open = (): Panel => ({ writer: descriptionWriter(store, tools), hide: store.show() });
  let panel: Panel | null = open();
  const readAgain = (): void => {
    item = held;
    panel?.writer.readBack();
  };
  /** The words of the field; they are the person's to drop only by what they do to them. */
  const field = (): string => fieldText(store.read())?.written.text ?? '';

  const answerWith = (answer: Answer) => (): void => {
    waiting.shift()?.(answer);
  };
  const anOffer = (random: () => number): [number, Offer] | undefined =>
    [...offers][Math.floor(random() * offers.size)];
  const theirs = (body = `theirs ${String(clock)}`): void => {
    held = { ...held, body, bodyFormat: 'markdown', updatedAt: at() };
    for (const each of wordsIn(body)) landed.add(each);
  };
  const steps: Readonly<Record<string, (random: () => number) => void>> = {
    write: () => {
      word += 1;
      const before = fieldText(store.read())?.written.text ?? item.body;
      panel?.writer.change({ text: `${before} w${String(word)}`, format: 'markdown' });
      if (panel === null) dropped.add(`w${String(word)}`);
    },
    writeTooLong: () => {
      const before = fieldText(store.read())?.written.text;
      if (before === undefined || before.length > LONG.length) return;
      panel?.writer.change({ text: `${before} ${LONG}`, format: 'markdown' });
    },
    shorten: () => {
      const before = field();
      if (before.includes(LONG))
        panel?.writer.change({ text: before.replace(` ${LONG}`, ''), format: 'markdown' });
    },
    putBack: () => {
      if (panel === null) return;
      drop(field());
      panel.writer.change(null);
    },
    leave: () => panel?.writer.leave(),
    save: () => {
      if (panel === null || field() === '' || field().length > LONG.length) return;
      for (const id of offers.keys()) replaceable.add(id);
      panel.writer.save();
    },
    answerOk: answerWith('ok'),
    answerStale: answerWith('stale'),
    answerLost: answerWith('lost'),
    answerRefused: answerWith('refused'),
    answerRefusedForGood: answerWith('refusedForGood'),
    close: () => {
      panel?.hide();
      panel?.writer.closed();
      panel = null;
    },
    open: () => {
      if (panel !== null) return;
      item = held;
      panel = open();
      panel.writer.readBack();
    },
    read: () => {
      if (panel !== null && readable) readAgain();
    },
    unreadable: () => {
      readable = false;
    },
    readableAgain: () => {
      readable = true;
    },
    askOldRead: () => {
      oldRead = held;
    },
    oldReadComes: () => {
      item = oldRead;
      panel?.writer.readBack();
    },
    useMine: (random) => {
      const [id, taken] = anOffer(random) ?? [];
      // The toast goes with its action; it is there again only if the text is offered again.
      if (id !== undefined) offers.delete(id);
      const said = copies.length;
      taken?.use();
      // Too long to be sent, what can be copied is that text, not the field's other one.
      if (taken !== undefined && copies.length > said)
        expect(copies.at(-1)).toEqual({ id, words: wordsIn(taken.text) });
    },
    closeOffer: (random) => {
      const [, closed] = anOffer(random) ?? [];
      if (closed === undefined) return;
      drop(closed.text);
      closed.close();
    },
    sessionOver: () => {
      here = false;
    },
    signedInAgain: () => {
      here = true;
    },
    theirs: () => {
      theirs();
    },
    /** Somebody else writes just what is in the field, or in an offer. */
    theirsTheSame: (random) => {
      const same = random() < 0.5 ? field() : anOffer(random)?.[1].text;
      if (same !== undefined && same !== '' && same.length < LONG.length) theirs(same);
    },
    /** What makes an offer once it is answered: written while somebody else writes, and left. */
    conflict: (random) => {
      steps['write']?.(random);
      theirs();
      panel?.writer.leave();
    },
  };
  /** Every word that is somewhere the person or the server can get it from. */
  const reachable = (): Set<string> => {
    const { out, queue } = store.read();
    return new Set([
      ...landed,
      ...dropped,
      ...wordsIn(field()),
      ...[...offers.values()].flatMap(({ text }) => wordsIn(text)),
      ...[out, ...queue].flatMap((each) => (each === null ? [] : wordsIn(each.written.text))),
    ]);
  };
  return {
    steps,
    copies,
    store,
    offers,
    waiting,
    end: (): void => {
      panel?.hide();
      panel = null;
      stopReading();
      forgetUnsavedDescriptions();
    },
    lost: (): string[] => {
      const there = reachable();
      return Array.from({ length: word }, (_, index) => `w${String(index + 1)}`).filter(
        (each) => !there.has(each),
      );
    },
  };
};

/** Asked for more often than the rest: a walk where nothing is written or answered says little. */
const OFTEN = [
  'conflict',
  'conflict',
  'write',
  'write',
  'leave',
  'leave',
  'theirs',
  'answerOk',
  'open',
  'open',
  'signedInAgain',
  'signedInAgain',
  'readableAgain',
];

const walk = async (
  seed: number,
): Promise<{ readonly offered: number; readonly copied: number }> => {
  const random = randomOf(seed);
  const page = aPage();
  const names = [...Object.keys(page.steps), ...OFTEN];
  const taken: string[] = [];
  let offered = 0;
  const rule = (): void => {
    const lost = page.lost();
    if (lost.length > 0)
      throw new Error(`seed ${String(seed)}: ${lost.join(', ')} lost after ${taken.join(', ')}`);
  };
  for (let step = 0; step < STEPS; step += 1) {
    const name = names[Math.floor(random() * names.length)] ?? '';
    taken.push(name);
    page.steps[name]?.(random);
    await turns();
    offered = Math.max(offered, page.offers.size);
    rule();
  }
  // What is on its way is answered, refused each time, and then nothing is left on its way.
  for (let left = 0; left < 100 && page.waiting.length > 0; left += 1) {
    taken.push('answerRefused');
    page.steps['answerRefused']?.(random);
    await turns();
    rule();
  }
  const { out, queue } = page.store.read();
  if (out !== null || queue.length > 0) throw new Error(`seed ${String(seed)}: a save never ended`);
  page.end();
  return { offered, copied: page.copies.length };
};

describe('a description’s texts, in any order of what can happen (#2490)', () => {
  test.each(PARTS)(
    'none ends without being saved, offered or dropped by the person, from seed %d on',
    async (before) => {
      const walks = [];
      for (let seed = before + 1; seed <= before + WALKS; seed += 1) walks.push(await walk(seed));
      // The walks go where the texts are many: two offers at once, and texts said to be kept.
      expect(walks.filter(({ offered }) => offered >= 2).length).toBeGreaterThan(WALKS / 20);
      expect(walks.filter(({ copied }) => copied > 0).length).toBeGreaterThan(WALKS / 20);
    },
  );
});
