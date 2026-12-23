/**
 * What a notification says (D-106), for the kind a reminder adds: it names nobody, because the person asked
 * for it themselves.
 */
import { describe, expect, test } from 'bun:test';
import type { Channel, Notification } from '@purlay/types';
import { en } from '../i18n/catalogue/en';
import { tr } from '../i18n/catalogue/tr';
import { createTranslate } from '../i18n/translate';
import { whyOf, whyUnderName } from './notification-why';

const reminder = {
  id: 'n-1',
  type: 'reminder',
  message: { sender: { id: 'alice', displayName: 'Alice', username: 'alice', avatarUrl: null } },
  thread: null,
} as unknown as Notification;

const of = (type: Notification['type'], thread: { authorId: string } | null = null): Notification =>
  ({ ...reminder, type, thread }) as unknown as Notification;
const alice = { id: 'alice', displayName: 'Alice', username: 'alice', avatarUrl: null };
const two = { type: 'direct_message', peer: alice, peers: [alice] } as unknown as Channel;
const several = { type: 'direct_message', peer: null, peers: [alice, alice] } as unknown as Channel;
const deploys = { type: 'public', peer: null, peers: [], name: 'deploys' } as unknown as Channel;

describe('why, under a title that is the person’s name', () => {
  test('in a conversation of two the name is not said again, in each language', () => {
    const under = (locale: 'en' | 'tr', notification: Notification): string | null =>
      whyUnderName(createTranslate(locale, { en, tr }[locale]), notification, two, 'me');
    expect(under('en', of('direct_message'))).toBe('Wrote to you');
    expect(under('en', of('mention'))).toBe('Mentioned you');
    expect(under('en', of('thread_reply', { authorId: 'me' }))).toBe('Replied in your thread');
    expect(under('en', of('thread_reply', { authorId: 'alice' }))).toBe(
      'Replied in a thread you’re in',
    );
    expect(under('tr', of('direct_message'))).toBe('Size yazdı');
    expect(under('tr', of('thread_reply'))).toBe('Konunuza yanıt verdi');
    expect(under('en', reminder)).toBeNull();
  });

  test('in a channel, among several or in a conversation not read yet, the whole reason stands, with who it was', () => {
    const t = createTranslate('en', en);
    expect(whyUnderName(t, of('mention'), deploys, 'me')).toBeNull();
    expect(whyUnderName(t, of('direct_message'), several, 'me')).toBeNull();
    expect(whyUnderName(t, of('direct_message'), undefined, 'me')).toBeNull();
  });
});

describe('why a person was told', () => {
  test('a reminder says it is due, in each language, naming nobody', () => {
    expect(whyOf(createTranslate('en', en), reminder, undefined, 'me')).toBe(
      en['inbox.why.reminder'],
    );
    expect(whyOf(createTranslate('tr', tr), reminder, undefined, 'me')).toBe(
      tr['inbox.why.reminder'],
    );
  });
});
