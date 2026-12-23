/** The sentence of an empty feed, for each person who can stand before one. */
import { expect, test } from 'bun:test';
import { emptyFeedBody } from './empty-feed';

const writer = { conversation: false, guest: false, mayPost: true, member: true } as const;

test.each([
  ['a member who may write', writer, 'state.feed.empty.body'],
  ['somebody who has not joined', { ...writer, member: false }, 'state.feed.empty.visitor'],
  ['a member who may not post here', { ...writer, mayPost: false }, 'state.feed.empty.reader'],
  // Joining would not let them write: the way to join is under the feed, and promises nothing it cannot keep.
  [
    'somebody who has not joined, where joining lets nobody write',
    { ...writer, member: false, mayPost: false },
    'state.feed.empty.reader',
  ],
  ['a guest', { ...writer, guest: true }, 'state.feed.empty.guest'],
  [
    'a guest who may not post here',
    { ...writer, guest: true, mayPost: false },
    'state.feed.empty.guest',
  ],
  [
    'a guest in a conversation',
    { ...writer, guest: true, conversation: true },
    'state.feed.empty.conversation',
  ],
] as const)('%s', (_who, reader, key) => {
  expect(emptyFeedBody(reader)).toBe(key);
});
