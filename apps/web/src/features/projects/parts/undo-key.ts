/**
 * Cmd/Ctrl+Z on a Projects screen takes back the person's last change (D-530). In a field, an editor, a menu or a dialog the
 * key is the browser's, as it is with nothing to take back; with Shift it is a redo, which there is none of. Heard on the way
 * out, so whoever handles the key first keeps it.
 */
import { useEffect } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { openDialog } from '../../../ui/layers';
import { useWorkspaceIfAny } from '../../shell/workspace';
import { typingAt } from '../keys';
import { lastChangesOf, takeBackLast, type Unanswered } from './last-changes';
import { useWorkToast } from './work-toast';

const isUndo = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) &&
  !event.shiftKey &&
  !event.altKey &&
  event.key.toLowerCase() === 'z';

export const useUndoKey = (): void => {
  const workspaceId = useWorkspaceIfAny()?.workspace.id;
  const { t } = useI18n();
  const { show } = useWorkToast();
  useEffect(() => {
    if (workspaceId === undefined) return;
    lastChangesOf(workspaceId);
    const unanswered = (what: Unanswered): void => {
      const words = what === 'change' ? 'projects.undoWaits' : 'projects.undoUnknown';
      show({ tone: 'error', tag: 'undone', message: t(words) });
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isUndo(event) || event.defaultPrevented || event.isComposing) return;
      if (typingAt(event.target) || openDialog() !== undefined) return;
      // A key held down repeats: one press is one change.
      if (event.repeat || takeBackLast(unanswered)) event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [workspaceId, t, show]);
};
