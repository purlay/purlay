/** Whether the browser has a connection at all (`navigator.onLine`): a known "no" is said before anything is asked. */
import { useSyncExternalStore } from 'react';

const subscribe = (notify: () => void): (() => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};

export const isOnline = (): boolean => window.navigator.onLine;

/** Read in the browser only: the card is never drawn on the server, so it has no server's answer to give. */
export const useOnline = (): boolean => useSyncExternalStore(subscribe, isOnline);
