/**
 * New item from anywhere in Projects (design §6.34, G1.4): the sidebar head's button, the palette's entry and C open an add
 * line — the current stage's on a project's screen and No project's own there (their `?new=item`), No project's from anywhere
 * else (owner question Q6: the New item dialog is not drawn yet; an item in no project moves to a project from its panel).
 */
import { useCallback, useEffect } from 'react';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { itemKeyFrom, typingAt } from './keys';
import { useCanEditProjects } from './projects-api';

export const useNewItem = (): (() => void) => {
  const { workspace } = useWorkspace();
  const { match, pathname, search, navigate } = useRoute();
  // A project's screen and No project have an add line of their own.
  const here = match.name === 'project' || match.name === 'projectsNone';
  return useCallback((): void => {
    if (here) {
      const params = new URLSearchParams(search);
      params.set('new', 'item');
      navigate(`${pathname}?${params.toString()}`, { replace: true });
      return;
    }
    navigate(`${href('projectsNone', { slug: workspace.slug })}?new=item`);
  }, [here, search, pathname, navigate, workspace.slug]);
};

/** C on a Projects screen without an add line of its own (the Overview): No project's add line opens. */
export const useNewItemKey = (): void => {
  const canEdit = useCanEditProjects();
  const open = useNewItem();
  useEffect(() => {
    if (!canEdit) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (typingAt(event.target) || itemKeyFrom(event, 'screen')?.kind !== 'new-item') return;
      event.preventDefault();
      open();
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [canEdit, open]);
};
