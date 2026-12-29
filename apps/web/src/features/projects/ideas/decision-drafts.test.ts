/**
 * A decision's words sent and not taken (#2270, #2367), as the browser holds them: the record a released version wrote is still
 * read, and anything that is no decision is none. How they are kept and forgotten is `begun-words.test.ts`'s.
 */
import { describe, expect, test } from 'bun:test';
import { PERSON_KEY } from '../../../data/browser-storage';
import { memoryStorage } from '../../../testing/fakes';
import { decisionDrafts, type DecisionDraft } from './decision-drafts';

const DRAFT: DecisionDraft = { reason: 'Son yazılan', revisitIn: '3m', basedOn: 'event-2' };
/** Written by v0.20.2, to the letter: people have such records in their browsers. */
const RELEASED = '{"reason":"Son yazılan","revisitIn":"3m","basedOn":"event-2"}';
const KEY = 'purlay.decision.ayse.idea-1';

describe('a decision’s draft', () => {
  test('is the record a released version wrote, read and written', () => {
    const storage = memoryStorage({ [PERSON_KEY]: 'ayse', [KEY]: RELEASED });
    expect(decisionDrafts(storage).read('ayse', 'idea-1')).toEqual(DRAFT);
    decisionDrafts(storage).keep('ayse', 'idea-2', DRAFT);
    expect(storage.data['purlay.decision.ayse.idea-2']).toBe(RELEASED);
  });

  test.each([
    ['words that are no text', '{"reason":1,"revisitIn":"1m","basedOn":null}'],
    ['a time nobody offers', '{"reason":"x","revisitIn":"1y","basedOn":null}'],
    ['a decision that is no id', '{"reason":"x","revisitIn":"1m","basedOn":2}'],
  ])('is none where the record holds %s', (_, stored) => {
    const storage = memoryStorage({ [PERSON_KEY]: 'ayse', [KEY]: stored });
    expect(decisionDrafts(storage).read('ayse', 'idea-1')).toBeUndefined();
  });
});
