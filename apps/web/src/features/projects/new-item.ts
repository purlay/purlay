/**
 * New item from anywhere in Projects (design §6.34, G1.4, addendum Q6): the sidebar head's button, the palette's entry and C open
 * the current stage's add line on a project's screen, No project's own there, and the New item dialog everywhere else.
 */
import { useCallback, useEffect } from 'react';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { useSingleKeys } from '../shortcuts/single-keys-context';
import { itemKeyFrom, typingAt } from './keys';
import { useCanEditProjects } from './projects-api';

/** `?new=item`: New item asked for, its add line or its dialog opened where the address is. */
export const NEW_PARAM = 'new';
const NEW_ITEM = 'item';

/**
 * Where New item opens, one rule for the sidebar's button, C and the palette: a project's screen and No project open their own add
 * line (their `?new=item`); the Overview and My work open the New item dialog over themselves (addendum Q6; My work's new item is
 * the person's own); anywhere else in Projects, the Overview with its dialog.
 */
export const newItemAddress = (
  here: { readonly name: string; readonly pathname: string; readonly search: string },
  slug: string,
): string => {
  const inPlace =
    here.name === 'project' ||
    here.name === 'projectsNone' ||
    here.name === 'projectsOverview' ||
    here.name === 'projectsMine';
  const params = new URLSearchParams(inPlace ? here.search : '');
  params.set(NEW_PARAM, NEW_ITEM);
  return `${inPlace ? here.pathname : href('projectsOverview', { slug })}?${params.toString()}`;
};

/** Whether an address asks for New item (`?new=item`). */
export const asksNewItem = (search: string): boolean =>
  new URLSearchParams(search).get(NEW_PARAM) === NEW_ITEM;

/** The address without its New item, once the dialog or the add line has been drawn and closed. */
export const withoutNewItem = (pathname: string, search: string): string => {
  const params = new URLSearchParams(search);
  params.delete(NEW_PARAM);
  const rest = params.toString();
  return rest === '' ? pathname : `${pathname}?${rest}`;
};

export const useNewItem = (): (() => void) => {
  const { workspace } = useWorkspace();
  const { match, pathname, search, navigate } = useRoute();
  return useCallback((): void => {
    const to = newItemAddress({ name: match.name, pathname, search }, workspace.slug);
    // On a screen that opens it in place the address is replaced: Back does not reopen it.
    navigate(to, { replace: to.startsWith(`${pathname}?`) });
  }, [match.name, search, pathname, navigate, workspace.slug]);
};

/** C on a Projects screen without an add line of its own (the Overview): the New item dialog opens. */
export const useNewItemKey = (): void => {
  const canEdit = useCanEditProjects();
  const open = useNewItem();
  const { allowed } = useSingleKeys();
  useEffect(() => {
    if (!canEdit) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (typingAt(event.target) || itemKeyFrom(event, 'screen', allowed)?.kind !== 'new-item')
        return;
      event.preventDefault();
      open();
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [canEdit, open, allowed]);
};
