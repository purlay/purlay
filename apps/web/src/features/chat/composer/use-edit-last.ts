/** `↑` on an empty channel composer edits the last message of one's own (`UX.md` §5). */
import { useQueryClient } from '@tanstack/react-query';
import type { ComposerKeyEvent } from '../../content/editing/composer-input';
import { useSession } from '../../session/session';
import { lastOwnMessage, useEditing } from '../messages/editing';

/** Takes the key where it did that, and says so; a thread's box (`parentId`) leaves `↑` to the caret. */
export const useEditLast = (
  channelId: string,
  parentId: string | undefined,
): ((event: ComposerKeyEvent) => boolean) => {
  const client = useQueryClient();
  const session = useSession();
  const editing = useEditing();
  return (event) => {
    if (event.key !== 'ArrowUp' || parentId !== undefined || event.currentTarget.value !== '') {
      return false;
    }
    if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
    const last = lastOwnMessage(client, channelId, session.user.id);
    if (last === undefined) return false;
    event.preventDefault();
    editing.start(last.id);
    return true;
  };
};
