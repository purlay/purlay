/** The sentence of an empty feed, and the one over the oldest message, for each person who can stand before them. */
import { expect, test } from 'bun:test';
import { emptyFeedBody, feedStart } from './empty-feed';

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

test.each([
  ['a member', { conversation: false, guest: false }, 'feed.start'],
  ['a guest', { conversation: false, guest: true }, 'feed.startGuest'],
  ['anybody in a conversation', { conversation: true, guest: false }, 'feed.startConversation'],
  ['a guest in a conversation', { conversation: true, guest: true }, 'feed.startConversation'],
] as const)('at the top of the messages: %s', (_who, reader, key) => {
  expect(feedStart(reader)).toBe(key);
});
