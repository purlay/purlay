/**
 * A comment begun on a work item and not sent, as the browser holds it: the record a released version wrote is still read, and
 * anything that is no comment is none. How it is kept and forgotten is `begun-words.test.ts`'s.
 */
import { describe, expect, test } from 'bun:test';
import { PERSON_KEY } from '../../data/browser-storage';
import { memoryStorage } from '../../testing/fakes';
import { commentDrafts } from './comment-drafts';

const DRAFT = { text: 'Işıl, bak @Çağla Demir', picked: [{ id: 'u2', name: 'Çağla Demir' }] };
/** Written by v0.20.2, to the letter: people have such records in their browsers. */
const RELEASED = '{"text":"Işıl, bak @Çağla Demir","picked":[{"id":"u2","name":"Çağla Demir"}]}';

describe('a kept comment', () => {
  test('is the record a released version wrote, read and written', () => {
    const storage = memoryStorage({ [PERSON_KEY]: 'u1', 'purlay.comment.u1.i1': RELEASED });
    expect(commentDrafts(storage).read('u1', 'i1')).toEqual(DRAFT);
    commentDrafts(storage).keep('u1', 'i2', DRAFT);
    expect(storage.data['purlay.comment.u1.i2']).toBe(RELEASED);
  });

  test.each([
    '{"text":3,"picked":[]}',
    '{"text":"","picked":[]}',
    '{"text":"a"}',
    '{"text":"a","picked":[{"id":1,"name":"x"}]}',
    '{"text":"a","picked":[null]}',
  ])('that is not a comment is none: %s', (stored) => {
    const storage = memoryStorage({ 'purlay.comment.u1.i1': stored });
    expect(commentDrafts(storage).read('u1', 'i1')).toBeUndefined();
  });
});
