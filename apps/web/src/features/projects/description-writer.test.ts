/**
 * What a person writes as a description, walked through random orders of everything that can happen to it (#2490). Every write
 * adds a word of its own, so one rule can be held over all of them: no word ends without being held by the server, in the field,
 * offered, on its way, or dropped by the person. A second rule is held over what they chose by Use mine (#2554): no text that
 * was not chosen is written over it, and what it took the place of is still there to be chosen. The walks are seeded, and the server answers when the walk says so.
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
  /** `null` where the text can only be copied, which leaves it offered. */
  readonly use: (() => void) | null;
  readonly close: () => void;
}

interface Page {
  readonly steps: Readonly<Record<string, (random: () => number) => void>>;
  readonly copies: readonly unknown[];
  readonly store: UnsavedStore;
  readonly offers: ReadonlyMap<number, Offer>;
  readonly waiting: readonly unknown[];
  /** The description the server holds. */
  readonly body: () => string;
  /** Leaves nothing on the page for the next walk, which goes and costs the same whatever was walked before it. */
  readonly end: () => void;
  /** The words that are nowhere any more, and that nobody dropped. */
  readonly lost: () => readonly string[];
  /** With no text left in the page's record, what the server holds is the item's, whoever wrote it. */
  readonly settled: () => void;
  /** The writes over a chosen text by one that was not, and the words that gave way to one and cannot be chosen now. */
  readonly wronged: () => readonly string[];
  /** How often a chosen text and what was in the field changed places, and how often one was saved over their own save. */
  readonly swaps: () => number;
  readonly overOwn: () => number;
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
  /** The words of the text the person chose last, until they do something else with it; and the writes that broke the rule. */
  let chosen: readonly string[] = [];
  const over: string[] = [];
  /** The save out as they chose: it lands first, however often it is sent again, and the chosen one goes over it. */
  let outAtChoice: number | undefined;
  /** The words that gave way to a chosen text: what the server once held is not enough for them. */
  const gaveWay = new Set<string>();
  /**
   * Words the item holds, or held, without the page knowing of a save of theirs: its answer was lost, somebody
   * else wrote the same, or wrote over it.
   */
  const unclaimed = new Set<string>();
  let swaps = 0;
  let overOwn = 0;
  /** Whether the description the server holds is the person's own save, and the page's record knows of it still. */
  let own = false;
  const dropped = new Set<string>();
  /** The writes that waited when the field was put back to what was on its way: none of them is sent after all. */
  const takenBack = new Set<string>();
  const offers = new Map<number, Offer>();
  const copies: { readonly id: number | undefined; readonly words: readonly string[] }[] = [];
  const waiting: ((answer: Answer) => void)[] = [];
  /**
   * The offers Save was pressed over, with their words: those there as it was pressed that no choice had set aside. One chosen
   * or set aside since is not given up by that press any more.
   */
  const replaceable = new Map<number, string>();
  const drop = (text: string): void => {
    for (const each of wordsIn(text)) dropped.add(each);
  };
  let item = held;
  let here = true;
  let readable = true;
  /** What a read asked for a while ago, and still on its way, will show. */
  let oldRead = held;
  let word = 0;

  const textOf = (id: number): UnsavedText | undefined =>
    store.read().texts.find((each) => each.id === id);
  const stopReading = store.subscribe(() => {
    for (const id of replaceable.keys()) {
      const kept = textOf(id);
      if (kept !== undefined && (kept.state !== 'offered' || kept.aside)) replaceable.delete(id);
    }
    for (const [id, { text }] of offers) {
      const kept = textOf(id);
      if (kept?.state === 'offered') continue;
      offers.delete(id);
      // Only a save by the button may take one away, and only the words it was pressed over.
      if (kept === undefined && replaceable.get(id) === text) drop(text);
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
      if (takenBack.has(text)) over.push(`"${wordsIn(text).join(' ')}" sent though taken back`);
      const answer = await new Promise<Answer>((resolve) => {
        waiting.push(resolve);
      });
      if (answer === 'refused') throw new TypeError('Failed to fetch');
      if (answer === 'refusedForGood') throw new ApiError(403, 'FORBIDDEN', 'not yours to change');
      // Somebody's change of another field lands just before.
      if (answer === 'stale') held = { ...held, updatedAt: at() };
      if (against !== held.updatedAt) throw new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
      const isAfterChoice = store.read().out?.turn !== outAtChoice;
      // Their own save, gone from the server by their choice of another text, is one of the offers.
      const isChoice = chosen.length > 0 && chosen.every((each) => wordsIn(text).includes(each));
      const givesWay = wordsIn(held.body).some((each) => !wordsIn(text).includes(each));
      if (own && isChoice && givesWay && isAfterChoice) {
        overOwn += 1;
        for (const each of wordsIn(held.body)) gaveWay.add(each);
      }
      own = true;
      held = { ...held, body: text, bodyFormat: format, updatedAt: at() };
      if (isAfterChoice && chosen.some((each) => !wordsIn(text).includes(each)))
        over.push(`"${wordsIn(text).join(' ')}" over "${chosen.join(' ')}"`);
      for (const each of wordsIn(text)) landed.add(each);
      if (answer === 'lost') for (const each of wordsIn(text)) unclaimed.add(each);
      if (answer === 'lost') throw new TypeError('Failed to fetch');
      return held;
    },
    read: () => Promise.resolve(readable ? held : null),
    reread: (): Promise<void> => {
      // The panel draws what changed before the item it asks for comes.
      panel?.readBack();
      if (readable) readAgain();
      return Promise.resolve();
    },
    say: {
      offer: ({ id, written }, use, close): void => {
        offers.set(id, { text: written.text, use, close });
        // Refused since it was chosen, as far as they had written it by then: it is one of the offers again.
        if (chosen.every((each) => wordsIn(written.text).includes(each))) chosen = [];
      },
      refused: ({ id, written }, close): void => {
        offers.set(id, { text: written.text, use: null, close });
        chosen = [];
      },
      tooLong: said,
      stale: said,
      failed: () => undefined,
    },
  });
  const open = (): DescriptionWriter => descriptionWriter(store, tools);
  let panel: DescriptionWriter | null = open();
  const readAgain = (): void => {
    item = held;
    panel?.readBack();
  };
  /** The words of the field; they are the person's to drop only by what they do to them. */
  const field = (): string => fieldText(store.read())?.written.text ?? '';

  const answerWith = (answer: Answer) => (): void => {
    waiting.shift()?.(answer);
  };
  const anOffer = (random: () => number): [number, Offer] | undefined =>
    [...offers][Math.floor(random() * offers.size)];
  const theirs = (body = `theirs ${String(clock)}`): void => {
    // What they wrote over is theirs to have taken: the person's choice ends with it.
    for (const each of [...wordsIn(held.body), ...wordsIn(body)]) unclaimed.add(each);
    chosen = [];
    own = false;
    held = { ...held, body, bodyFormat: 'markdown', updatedAt: at() };
    for (const each of wordsIn(body)) landed.add(each);
  };
  const steps: Readonly<Record<string, (random: () => number) => void>> = {
    write: () => {
      word += 1;
      const before = fieldText(store.read())?.written.text ?? item.body;
      panel?.change({ text: `${before} w${String(word)}`, format: 'markdown' });
      if (panel === null) dropped.add(`w${String(word)}`);
    },
    writeTooLong: () => {
      const before = fieldText(store.read())?.written.text;
      if (before === undefined || before.length > LONG.length) return;
      panel?.change({ text: `${before} ${LONG}`, format: 'markdown' });
    },
    shorten: () => {
      const before = field();
      if (before.includes(LONG))
        panel?.change({ text: before.replace(` ${LONG}`, ''), format: 'markdown' });
    },
    putBack: () => {
      if (panel === null) return;
      drop(field());
      chosen = [];
      panel.change(null);
    },
    leave: () => panel?.leave(),
    /** The field put back to what is on its way while a write waits behind it: what was written since is taken back. */
    writeBack: () => {
      const { out, queue } = store.read();
      const inField = fieldText(store.read());
      if (panel === null || out === null || inField === undefined || queue.length === 0) return;
      const kept = wordsIn(out.written.text);
      for (const { written } of queue) {
        // Just the words on their way are not taken back: they are on their way.
        if (written.text !== out.written.text) takenBack.add(written.text);
        for (const each of wordsIn(written.text)) if (!kept.includes(each)) dropped.add(each);
      }
      for (const each of wordsIn(field())) if (!kept.includes(each)) dropped.add(each);
      // A chosen text the field held is taken back with it.
      chosen = [];
      panel.change(out.written);
    },
    save: () => {
      if (panel === null || field() === '' || field().length > LONG.length) return;
      // A notice to copy is not the press's to take: it goes by its Close, or once the server has its words.
      for (const [id, { text, use }] of offers)
        if (use !== null && textOf(id)?.aside === false) replaceable.set(id, text);
      panel.save();
    },
    answerOk: answerWith('ok'),
    answerStale: answerWith('stale'),
    answerLost: answerWith('lost'),
    answerRefused: answerWith('refused'),
    answerRefusedForGood: answerWith('refusedForGood'),
    close: () => {
      panel?.leave();
      panel = null;
    },
    open: () => {
      if (panel !== null) return;
      item = held;
      panel = open();
      panel.readBack();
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
      panel?.readBack();
    },
    useMine: (random) => {
      const [id, taken] = anOffer(random) ?? [];
      if (id === undefined || taken === undefined || taken.use === null) return;
      const inField = fieldText(store.read());
      const before = inField?.landed === false ? inField.written.text : '';
      // The toast goes with its action; it is there again only if the text is offered again.
      offers.delete(id);
      const said = copies.length;
      chosen = wordsIn(taken.text);
      // Chosen, it is wanted again.
      takenBack.delete(taken.text);
      outAtChoice = store.read().out?.turn;
      taken.use();
      // They changed places: the chosen text is in the field, and what was there is offered.
      expect(field()).toBe(taken.text);
      if (before !== '') {
        // What they had saved before it, they wrote over themselves.
        own = false;
        for (const each of wordsIn(held.body)) gaveWay.delete(each);
        expect([...offers.values()].map(({ text }) => text)).toContain(before);
        swaps += 1;
        for (const each of wordsIn(before)) gaveWay.add(each);
      }
      // Too long to be sent, what can be copied is that text, not the field's other one.
      if (copies.length > said) expect(copies.at(-1)).toEqual({ id, words: wordsIn(taken.text) });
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
      panel?.leave();
    },
    /** A save of their own, by leaving the field. */
    writeAndLeave: (random) => {
      steps['write']?.(random);
      panel?.leave();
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
    body: () => held.body,
    end: (): void => {
      panel = null;
      stopReading();
      forgetUnsavedDescriptions();
    },
    settled: (): void => {
      if (store.read().texts.length > 0) return;
      own = false;
      for (const each of wordsIn(held.body)) gaveWay.delete(each);
    },
    swaps: () => swaps,
    overOwn: () => overOwn,
    wronged: (): string[] => {
      if (gaveWay.size === 0) return over;
      const { out, queue } = store.read();
      const there = new Set([
        ...dropped,
        ...wordsIn(held.body),
        ...wordsIn(field()),
        ...[...offers.values()].flatMap(({ text }) => wordsIn(text)),
        ...[out, ...queue].flatMap((each) => (each === null ? [] : wordsIn(each.written.text))),
      ]);
      return [...over, ...[...gaveWay].filter((each) => !there.has(each) && !unclaimed.has(each))];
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

/** Every other walk's: their own saves land and texts are chosen, so the one chosen and the other change places many times. */
const CHOOSING = [
  ...['conflict', 'conflict', 'open', 'signedInAgain', 'readableAgain'],
  ...['writeAndLeave', 'writeAndLeave', 'writeAndLeave', 'writeAndLeave', 'write', 'write'],
  ...['useMine', 'useMine', 'useMine', 'useMine', 'useMine', 'useMine'],
  ...['answerOk', 'answerOk', 'answerOk', 'answerOk', 'answerOk', 'answerOk'],
  ...['askOldRead', 'askOldRead', 'oldReadComes', 'oldReadComes'],
  ...['writeBack', 'writeBack', 'writeBack'],
];

const walk = async (
  seed: number,
): Promise<{
  readonly offered: number;
  readonly copied: number;
  readonly swaps: number;
  readonly overOwn: number;
}> => {
  const random = randomOf(seed);
  const page = aPage();
  const often = seed % 2 === 0 ? OFTEN : [...CHOOSING, ...CHOOSING, ...CHOOSING];
  const names = [...Object.keys(page.steps), ...often];
  const taken: string[] = [];
  let offered = 0;
  const rule = (): void => {
    const lost = page.lost();
    if (lost.length > 0)
      throw new Error(`seed ${String(seed)}: ${lost.join(', ')} lost after ${taken.join(', ')}`);
    const wronged = page.wronged();
    if (wronged.length > 0)
      throw new Error(
        `seed ${String(seed)}: the choice was not kept: ${wronged.join(', ')} after ${taken.join(', ')}`,
      );
  };
  for (let step = 0; step < STEPS; step += 1) {
    const name = names[Math.floor(random() * names.length)] ?? '';
    taken.push(name);
    page.steps[name]?.(random);
    await turns();
    page.settled();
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
  return { offered, copied: page.copies.length, swaps: page.swaps(), overOwn: page.overOwn() };
};

describe('a description’s texts, in any order of what can happen (#2490)', () => {
  test('a write that waited is not sent once the field is put back to what is on its way (#2607)', async () => {
    const page = aPage();
    const step = async (name: string): Promise<void> => {
      page.steps[name]?.(randomOf(0));
      await turns();
    };
    await step('write');
    await step('save');
    await step('write');
    await step('leave');
    await step('writeBack');
    await step('answerOk');
    expect(page.waiting).toHaveLength(0);
    expect(page.body()).toBe('stored w1');
    page.end();
  });

  test.each(PARTS)(
    'none ends without being saved, offered or dropped by the person, and none is saved over one they chose, from seed %d on',
    async (before) => {
      const walks = [];
      for (let seed = before + 1; seed <= before + WALKS; seed += 1) walks.push(await walk(seed));
      // The walks go where the texts are many: two offers at once, and texts said to be kept.
      expect(walks.filter(({ offered }) => offered >= 2).length).toBeGreaterThan(WALKS / 20);
      expect(walks.filter(({ copied }) => copied > 0).length).toBeGreaterThan(WALKS / 20);
      expect(walks.filter(({ swaps }) => swaps > 0).length).toBeGreaterThan(WALKS / 20);
      expect(walks.filter(({ overOwn }) => overOwn > 0).length).toBeGreaterThan(WALKS / 40);
    },
  );
});
