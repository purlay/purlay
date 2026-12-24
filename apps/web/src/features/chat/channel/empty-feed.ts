/**
 * What a feed says where it holds no message (`UX.md` §8): under "No messages yet", the first thing this person can do there;
 * at the top of its messages, what begins there. It never points at a composer they are not given, nor calls a guest's view
 * the beginning of the channel, who is not shown what was written before they were let in.
 */
import type { PlainKey } from '../../../i18n/types';

interface Reader {
  /** A direct message or a group: nothing to describe, only its people (#662). */
  readonly conversation: boolean;
  readonly guest: boolean;
  /** Whether the person's role may post here (D-243). */
  readonly mayPost: boolean;
  readonly member: boolean;
}

export const emptyFeedBody = ({ conversation, guest, mayPost, member }: Reader): PlainKey => {
  if (conversation) return 'state.feed.empty.conversation';
  if (guest) return 'state.feed.empty.guest';
  if (!mayPost) return 'state.feed.empty.reader';
  if (!member) return 'state.feed.empty.visitor';
  return 'state.feed.empty.body';
};

/** Over the oldest message. To a guest it does not say whether there is anything older (#2551). */
export const feedStart = ({
  conversation,
  guest,
}: Pick<Reader, 'conversation' | 'guest'>): PlainKey => {
  if (conversation) return 'feed.startConversation';
  return guest ? 'feed.startGuest' : 'feed.start';
};
