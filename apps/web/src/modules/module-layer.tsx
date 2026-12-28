/**
 * A dialog a module opens away from its own screens (D-460: an idea's Düzenle, from the toast a chat message's conversion
 * left). The shell draws it inside the workspace's providers, so it outlives the menu, the row and the toast that opened it,
 * and a module draws it without chat holding a place for it. One at a time: opening another puts it in the first one's place.
 *
 * It belongs to the person and the workspace it was opened in: the shell of another workspace, or of another person signed in
 * on the same page, does not draw it.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { useSession } from '../features/session/session';
import { useWorkspace } from '../features/shell/workspace';
import { forgetWithPerson } from '../lib/page-person';

interface Layer {
  readonly owner: string;
  readonly node: React.ReactNode;
}

const layer = createStore<{ readonly open: Layer | null }>(() => ({ open: null }));

const ownerOf = (userId: string, workspaceId: string): string => `${userId}/${workspaceId}`;

export const openModuleLayer = (
  userId: string,
  workspaceId: string,
  node: React.ReactNode,
): void => {
  layer.setState({ open: { owner: ownerOf(userId, workspaceId), node } });
};

export const closeModuleLayer = (): void => {
  layer.setState({ open: null });
};
forgetWithPerson(closeModuleLayer);

/** Where the shell draws it, once, inside a workspace. */
export const ModuleLayer = (): React.ReactNode => {
  const open = useStore(layer, (state) => state.open);
  const owner = ownerOf(useSession().user.id, useWorkspace().workspace.id);
  return open?.owner === owner ? open.node : null;
};
