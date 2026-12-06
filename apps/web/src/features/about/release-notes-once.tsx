/**
 * The release notes, once per version per browser (D-248): after an update, the first screen a signed-in person
 * opens shows what changed, and closing it — by the button, Escape or the scrim — is remembered, so the same
 * version never opens it again here, and the next one does.
 *
 * What is remembered is the version, in this browser's storage under `purlay.releaseNotesSeen`. It is the
 * device's, not the person's, so signing out does not forget it (`browser-storage.ts` forgets only what somebody
 * wrote). Storage that cannot be read shows nothing, not the window at every load: a message that cannot be
 * dismissed for good is worse than one that is missed. A server that does not say its version, a build with no
 * notes for it and notes that fail to load show nothing either — the app is never held up for them.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { isModuleMatch, moduleOf } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { MODULES } from '../../modules/registry';
import { useClientStorage } from '../../data/storage-provider';
import { useLatestRelease } from '../../data/queries';
import type { ClientStorage } from '../../data/browser-storage';
import { noteStorageFailure } from '../../data/browser-storage';
import { RenderBoundary } from '../shell/failure-boundary';
import { useReleaseNotes } from './release-notes-source';

const ReleaseNotesDialog = lazy(async () => ({
  default: (await import('./release-notes-dialog')).ReleaseNotesDialog,
}));

/** The version whose notes this browser has shown. */
export const RELEASE_NOTES_SEEN_KEY = 'purlay.releaseNotesSeen';

/** What is stored, or `null` — nothing, or storage that cannot be read, which `readable` tells apart. */
const seenIn = (
  storage: ClientStorage | null,
): { readonly readable: boolean; readonly version: string | null } => {
  if (storage === null) return { readable: false, version: null };
  try {
    return { readable: true, version: storage.getItem(RELEASE_NOTES_SEEN_KEY) };
  } catch {
    noteStorageFailure('release-notes-read');
    return { readable: false, version: null };
  }
};

const remember = (storage: ClientStorage | null, version: string): void => {
  try {
    storage?.setItem(RELEASE_NOTES_SEEN_KEY, version);
  } catch {
    noteStorageFailure('release-notes-write');
  }
};

/** Whether a dialog other than the notes is open: one window over another hid each from assistive technology (G0c UX-M5). */
const anotherDialogOpen = (): boolean =>
  typeof document !== 'undefined' && document.querySelector('[role="dialog"]') !== null;

/**
 * Whether the notes may open now: never over another dialog (a New project opened by its address, say), but once it has
 * gone. Watched from the page's own children, where every dialog's portal is put.
 */
const useNoDialogOpen = (): boolean => {
  const [clear, setClear] = useState(() => !anotherDialogOpen());
  useEffect(() => {
    const look = (): void => {
      setClear(!anotherDialogOpen());
    };
    look();
    const watch = new MutationObserver(look);
    watch.observe(document.body, { childList: true });
    return (): void => {
      watch.disconnect();
    };
  }, []);
  return clear;
};

export const ReleaseNotesOnce = (): React.JSX.Element | null => {
  const storage = useClientStorage();
  const { match } = useRoute();
  const here = isModuleMatch(match) ? moduleOf(match.name) : null;
  const quiet = MODULES.some((module) => module.id === here && 'quietReleaseNotes' in module);
  const clear = useNoDialogOpen();
  const version = useLatestRelease().data?.current;
  // What was stored when this page began, and what has been shown since: read once, so closing the window
  // (which stores the version) is not what makes it disappear, and a re-render never reads storage again.
  const [seen] = useState(() => seenIn(storage));
  const [closed, setClosed] = useState(false);

  const due = seen.readable && version !== undefined && seen.version !== version && !closed;
  const notes = useReleaseNotes(version, due).data;
  // Once open, it stays open whatever opens over it; it only waits to open.
  const [shown, setShown] = useState(false);
  const may = shown || (!quiet && clear);
  useEffect(() => {
    if (due && may && notes != null) setShown(true);
  }, [due, may, notes]);
  if (!due || !may || notes === null || notes === undefined) return null;
  return (
    <RenderBoundary fallback={null}>
      <Suspense fallback={null}>
        <ReleaseNotesDialog
          notes={notes}
          open
          onOpenChange={(open) => {
            if (open) return;
            remember(storage, version);
            setClosed(true);
          }}
        />
      </Suspense>
    </RenderBoundary>
  );
};
