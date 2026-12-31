/** Modified · Reset · Save view: what a changed view offers, or null while nothing is changed. */
import { useCallback, useMemo } from 'react';
import { mayChange, type ViewRights } from './saved-views';
import { useViewSave, type ViewSaveInputs } from './use-view-save';
import type { BarChanges } from './view-bar';
import { CLEARED_STATE } from './view-state';

export type ViewChangesInputs = ViewSaveInputs & {
  readonly modified: boolean;
  /** The view on screen keeps more than is drawn of it (`keepsMore`). */
  readonly newer: boolean;
  readonly rights: ViewRights;
  /** Whether a view may be made from what is on screen. */
  readonly mayAdd: boolean;
  readonly onSaveAsNew: () => void;
};

export const useViewChanges = ({
  modified,
  newer,
  rights,
  mayAdd,
  onSaveAsNew,
  ...saving
}: ViewChangesInputs): BarChanges | null => {
  const { current, go } = saving;
  const { save, afterSave, settling } = useViewSave(saving);
  const reset = useCallback((): void => {
    go(CLEARED_STATE, true);
  }, [go]);

  return useMemo((): BarChanges | null => {
    if (!modified && settling === null) return null;
    // A view a later build saved with what this one cannot draw is never saved over: Save writes only what is shown (D-431).
    const ownable = current?.definition != null && !newer && mayChange(current, rights);
    return {
      onReset: reset,
      ...(newer ? { newer } : {}),
      ...(ownable ? { onSave: save, afterSave } : {}),
      ...(mayAdd ? { onSaveAsNew } : {}),
    };
  }, [modified, settling, current, newer, rights, reset, save, afterSave, mayAdd, onSaveAsNew]);
};
