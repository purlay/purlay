/**
 * What a notification says and where it leads (D-106): one reading, for the inbox's rows and for the
 * notice an open tab in the background shows (D-148), so the two cannot say a thing two ways.
 */
import type { Channel, Notification } from '@purlay/types';
import type { Translate } from '../i18n/types';
import { href, messageHref, threadHref } from '../router/routes';
import { authorOf } from './author';

/** Told of a reply because they started the thread, or because they replied in it: the root's author says which. */
const isOwnThread = ({ thread }: Notification, me: string): boolean =>
  thread === null || thread.authorId === me;

/**
 * Why the person was told, in words: who did it, except for a resolution of their own question.
 * `me` decides whose thread a reply is in (D-162); `name` says who, when a row gathers several.
 */
export const whyOf = (
  t: Translate,
  notification: Notification,
  channel: Channel | undefined,
  me: string,
  name: string = authorOf(notification.message, t('user.erased')).displayName,
): string => {
  switch (notification.type) {
    case 'reminder':
      return t('inbox.why.reminder');
    case 'mention':
      return t('inbox.why.mention', { name });
    case 'direct_message':
      // In a group it was written to several people, not to you alone (D-127).
      return channel !== undefined && channel.peers.length >= 2
        ? t('inbox.why.group', { name })
        : t('inbox.why.direct', { name });
    case 'thread_reply':
      return isOwnThread(notification, me)
        ? t('inbox.why.reply', { name })
        : t('inbox.why.replyIn', { name });
    case 'thread_resolved':
      return t('inbox.why.resolved');
    case 'channel_message':
      return t('inbox.why.channel', { name });
  }
};

/** The four reasons that name who did it, without the name. */
const briefKeys = {
  mention: 'alerts.brief.mention',
  direct_message: 'alerts.brief.direct',
  own_thread: 'alerts.brief.reply',
  thread: 'alerts.brief.replyIn',
} as const;

/**
 * Why, under a title that is already the person's name: in a conversation of two the name is not said again (#2474). Elsewhere
 * the title is a channel or several people and who did it is news, or the reason names nobody: null, and `whyOf` says it.
 */
export const whyUnderName = (
  t: Translate,
  notification: Notification,
  channel: Channel | undefined,
  me: string,
): string | null => {
  if (channel?.type !== 'direct_message' || channel.peer === null) return null;
  switch (notification.type) {
    case 'mention':
    case 'direct_message':
      return t(briefKeys[notification.type]);
    case 'thread_reply':
      return t(briefKeys[isOwnThread(notification, me) ? 'own_thread' : 'thread']);
    case 'reminder':
    case 'thread_resolved':
    case 'channel_message':
      return null;
  }
};

/**
 * Where a notification takes the person: the thread a reply or a resolution belongs to, the message a
 * reminder is about (it may be far up the channel by the time it is due), or the channel.
 */
export const targetOf = (slug: string, notification: Notification): string => {
  const { message } = notification;
  if (message.parentId !== null) return threadHref(slug, message.channelId, message.parentId);
  if (notification.type === 'thread_resolved' || notification.type === 'thread_reply') {
    return threadHref(slug, message.channelId, message.id);
  }
  if (notification.type === 'reminder') return messageHref(slug, message.channelId, message.id);
  return href('channel', { slug, channelId: message.channelId });
};
