/**
 * A decision's words sent and not taken (#2270, #2367): kept for one person and idea, never handed to anybody else, and the
 * newest kept even where the browser's storage refuses the write.
 */
import { describe, expect, test } from 'bun:test';
import { PERSON_KEY, forgetPersonalData, type ClientStorage } from '../../../data/browser-storage';
import { memoryStorage } from '../../../testing/fakes';
import { decisionDraftsOf, type DecisionDraft } from './decision-drafts';

const FIRST: DecisionDraft = { reason: 'İlk yazılan', revisitIn: '1m', basedOn: null };
const NEWEST: DecisionDraft = { reason: 'Son yazılan', revisitIn: '3m', basedOn: 'event-2' };

// The page's own copies outlive a test as they outlive a panel: every test has its own idea.
let ideas = 0;
const nextIdea = (): string => `idea-${String((ideas += 1))}`;

const keyOf = (ideaId: string): string => `purlay.decision.ayse.${ideaId}`;
const claimed = (): ReturnType<typeof memoryStorage> => memoryStorage({ [PERSON_KEY]: 'ayse' });

const refuse = (): never => {
  throw new Error('QuotaExceededError');
};

describe('a decision’s draft', () => {
  test('is kept, read back and let go', () => {
    const storage = claimed();
    const drafts = decisionDraftsOf(storage, 'ayse', nextIdea());
    expect(drafts.read()).toBeUndefined();
    drafts.keep(NEWEST);
    expect(drafts.read()).toEqual(NEWEST);
    drafts.drop();
    expect(drafts.read()).toBeUndefined();
    expect(Object.keys(storage.data)).toEqual([PERSON_KEY]);
  });

  test.each([
    ['text that is no JSON', '{'],
    ['no object', '"words"'],
    ['nothing', 'null'],
    ['words that are no text', '{"reason":1,"revisitIn":"1m","basedOn":null}'],
    ['a time nobody offers', '{"reason":"x","revisitIn":"1y","basedOn":null}'],
    ['a decision that is no id', '{"reason":"x","revisitIn":"1m","basedOn":2}'],
  ])('is none where the record holds %s', (_, stored) => {
    const idea = nextIdea();
    const storage = memoryStorage({ [PERSON_KEY]: 'ayse', [keyOf(idea)]: stored });
    expect(decisionDraftsOf(storage, 'ayse', idea).read()).toBeUndefined();
  });

  test('is not put back once the page is somebody else’s', () => {
    const storage = memoryStorage({ [PERSON_KEY]: 'mehmet' });
    const idea = nextIdea();
    decisionDraftsOf(storage, 'ayse', idea).keep(FIRST);
    expect(storage.data[keyOf(idea)]).toBeUndefined();
    expect(decisionDraftsOf(storage, 'ayse', idea).read()).toBeUndefined();
  });

  test('goes with a sign-out, and stays gone', () => {
    const storage = claimed();
    const drafts = decisionDraftsOf(storage, 'ayse', nextIdea());
    drafts.keep(FIRST);
    forgetPersonalData(storage);
    expect(drafts.read()).toBeUndefined();
    drafts.keep(NEWEST);
    expect(drafts.read()).toBeUndefined();
  });

  test('lasts the page’s life where there is no storage', () => {
    const drafts = decisionDraftsOf(null, 'ayse', nextIdea());
    drafts.keep(FIRST);
    drafts.keep(NEWEST);
    expect(drafts.read()).toEqual(NEWEST);
    drafts.drop();
    expect(drafts.read()).toBeUndefined();
  });

  test('a refused write keeps the newest words, never the older record', () => {
    const storage = claimed();
    let full = false;
    const quota: ClientStorage = {
      ...storage,
      setItem: (key, value): void => {
        if (full) refuse();
        storage.setItem(key, value);
      },
    };
    const idea = nextIdea();
    const drafts = decisionDraftsOf(quota, 'ayse', idea);
    drafts.keep(FIRST);
    full = true;
    drafts.keep(NEWEST);
    expect(drafts.read()).toEqual(NEWEST);
    // Nor does a page loaded again find the older words.
    expect(storage.data[keyOf(idea)]).toBeUndefined();
    // Once there is room again, the record is the copy.
    full = false;
    drafts.keep(FIRST);
    expect(drafts.read()).toEqual(FIRST);
  });

  test('a storage that refuses everything throws nothing through, and the page keeps the words', () => {
    const closed: ClientStorage = {
      getItem: refuse,
      setItem: refuse,
      removeItem: refuse,
      key: refuse,
      length: 0,
    };
    const drafts = decisionDraftsOf(closed, 'ayse', nextIdea());
    drafts.keep(FIRST);
    expect(drafts.read()).toEqual(FIRST);
    drafts.drop();
    expect(drafts.read()).toBeUndefined();
  });
});
