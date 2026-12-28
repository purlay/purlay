/**
 * A line a module writes under a chat message for the person who did what it says (D-450 §11.5, D-460: "F-59 olarak fikirlere
 * eklendi"), kept for the page's life and never sent: the module's own lookup tells everybody else (the menu's "Fikri aç:
 * F-59"). Chat draws it under the message from here, so a feed never loads a module's chunk to draw its notes.
 *
 * It is the person's alone: kept by who wrote it and the message, so another person signing in on the same page, which signing
 * out does not reload, never sees it. A message's id is the server's and names one message in one workspace.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { GlyphName } from '../components/icon';
import type { Translate } from '../i18n/types';
import { forgetWithPerson } from '../lib/page-person';

export interface MessageNote {
  readonly glyph: GlyphName;
  /** Its words, said in the language the interface is in when it is drawn. */
  readonly words: (t: Translate) => string;
  /** Where it leads, in the message's workspace, without the slash (`projects/ideas?idea=…`). */
  readonly path: string;
}

const notes = createStore<Readonly<Record<string, MessageNote>>>(() => ({}));
forgetWithPerson(() => {
  notes.setState({}, true);
});

const keyOf = (userId: string, messageId: string): string => `${userId}/${messageId}`;

export const writeMessageNote = (userId: string, messageId: string, note: MessageNote): void => {
  notes.setState({ ...notes.getState(), [keyOf(userId, messageId)]: note }, true);
};

export const eraseMessageNote = (userId: string, messageId: string): void => {
  const erased = keyOf(userId, messageId);
  notes.setState(
    Object.fromEntries(Object.entries(notes.getState()).filter(([key]) => key !== erased)),
    true,
  );
};

/** The note under this message for this person, or `null`. */
export const useMessageNote = (userId: string, messageId: string): MessageNote | null =>
  useStore(notes, (state) => state[keyOf(userId, messageId)] ?? null);
