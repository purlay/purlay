/** Save view: the state on screen written over the saved view it opened from, and the address put back once Saved has shown. */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import type { BarView } from './saved-views';
import type { useSavedViewWrites } from './saved-views-query';
import type { ViewRefusals } from './use-view-refusals';
import { tooBigWords } from './use-view-refusals';
import { CLEARED_STATE, definitionFits, definitionOf, type ViewState } from './view-state';

export interface ViewSaveInputs {
  readonly current: BarView | undefined;
  readonly currentId: string;
  readonly state: ViewState;
  readonly writes: Pick<ReturnType<typeof useSavedViewWrites>, 'update'>;
  readonly failed: ViewRefusals['failed'];
  readonly go: (changes: Readonly<Record<string, string | null>>, replace?: boolean) => void;
}

export interface ViewSave {
  readonly save: () => Promise<void>;
  readonly afterSave: () => void;
  /** The view just saved, whose bar stays while Saved shows: what it saved no longer reads as modified, but the bar is not yet gone. */
  readonly settling: string | null;
}

export const useViewSave = ({
  current,
  currentId,
  state,
  writes,
  failed,
  go,
}: ViewSaveInputs): ViewSave => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const [settling, setSettling] = useState<string | null>(null);
  const save = useCallback(async (): Promise<void> => {
    if (current?.definition == null) return;
    const definition = definitionOf(state, current.kind === 'list');
    if (!definitionFits(definition)) {
      const refused = new Error('saved view definition over its bound');
      show({ tone: 'error', message: t(tooBigWords(current.kind)) });
      // Thrown, so Saved is never said for a view not saved; said here, not again by `failed`.
      throw refused;
    }
    try {
      await writes.update(current.id, {
        definition,
        expectedUpdatedAt: current.updatedAt,
      });
    } catch (failure) {
      failed(failure);
      // Thrown, not answered: the button then shows Try again, and Saved is never said for a view not saved.
      throw failure;
    }
    show({ glyph: 'check', message: t('projects.views.saved', { name: current.name }) });
    setSettling(current.id);
  }, [current, writes, state, failed, show, t]);
  const afterSave = useCallback((): void => {
    setSettling(null);
    go(CLEARED_STATE, true);
  }, [go]);
  // A bar left for another view is not held for the one it was saved on.
  useEffect(() => {
    if (settling !== null && settling !== currentId) setSettling(null);
  }, [settling, currentId]);

  return { save, afterSave, settling };
};
