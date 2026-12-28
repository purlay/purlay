/**
 * What the page keeps of one person outside the query cache and the browser's storage: words begun and not sent, the places a
 * module was left at, what the toasts say. The page outlives them: signing out does not reload it, and neither does another
 * account signing in in another tab.
 *
 * **One rule for both (D-82, #694):** a module that keeps such a thing says here how it is forgotten, and the page forgets all
 * of it at once when the person leaves, whichever way. Work of theirs that ends after that says nothing (`useSaidWhileHere`).
 * A session that merely ended is no leaving: the same person finds everything where it was. What is the device's own choice (a
 * density, a language) is not kept here, nor what holds no more than an id under the person's own key.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { notifyManager } from '@tanstack/react-query';

const forgetters = new Set<() => void>();
const readers = new Set<() => void>();
/** Whom the page is for, as far as it has learnt; null before anybody, and after a sign-out. */
let person: string | null = null;
/** Counts those who left, so work begun before the last one did is known from the next one's, the same account's too. */
let left = 0;

/** Says how something kept of the person is forgotten; the returned function takes that back. */
export const forgetWithPerson = (forget: () => void): (() => void) => {
  forgetters.add(forget);
  return (): void => {
    forgetters.delete(forget);
  };
};

/** `memory`, emptied when the person leaves. */
export const ofThePerson = <Memory extends { readonly clear: () => void }>(
  memory: Memory,
): Memory => {
  forgetWithPerson(() => {
    memory.clear();
  });
  return memory;
};

/** The person has gone from the page: all that is kept of them is forgotten. */
export const personLeft = (): void => {
  person = null;
  left += 1;
  for (const forget of [...forgetters]) forget();
  for (const reader of [...readers]) reader();
};

/** Says whom the page is for, once their session has been read: another than before means that one has left. */
export const pageIsFor = (userId: string): void => {
  if (person !== null && person !== userId) personLeft();
  person = userId;
};

// In the batch the session's gate hears it in, so the screens of the one before are not drawn once more on their way out.
const subscribe = (reader: () => void): (() => void) => {
  const inBatch = notifyManager.batchCalls(reader);
  readers.add(inBatch);
  return (): void => {
    readers.delete(inBatch);
  };
};
const leftSoFar = (): number => left;

/** The id of a toast that was not shown: none has it. */
const NOT_SHOWN = 0;

/** `show` for as long as the person it was taken for is here; what they began and ends later shows nothing. */
export const useSaidWhileHere = <Input>(
  show: (input: Input) => number,
): ((input: Input) => number) => {
  const taken = useSyncExternalStore(subscribe, leftSoFar, leftSoFar);
  return useCallback((input) => (taken === left ? show(input) : NOT_SHOWN), [show, taken]);
};
