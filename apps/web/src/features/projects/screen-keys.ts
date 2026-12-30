/**
 * The single keys a project's screen answers (`keys.ts`, G1.3): one listener on the document while the screen is drawn. It finds
 * the target — the focused row or card, or the open panel — and does what the key asks: I assigns the item to the viewer, D
 * opens its due date in the panel, W, P, A, L and G another of its fields there (D-531), C opens the add line of the current stage, J and K open the next or the previous item in the
 * view's order. The number keys are the views' own, on their rows and cards.
 */
import { useEffect, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { ownRowOf } from '../../ui/grid-focus';
import { useSingleKeys } from '../shortcuts/single-keys-context';
import { useAssignMe } from './assign-me';
import { itemKeyFrom, typingAt, type KeyPlace } from './keys';
import type { PanelAsk, ProjectWork, WorkActions } from './views/project-views';

interface ScreenKeys {
  readonly work: ProjectWork | null;
  readonly actions: WorkActions;
  readonly openId: string | null;
  readonly me: string;
  /** C: the add line of the current stage; absent where the viewer may make nothing. */
  readonly onNewItem: (() => void) | undefined;
}

/** Whether the item panel covers the page (a phone's), a dialog of its own. */
const panelCovers = (): boolean =>
  document.querySelector('[data-item-panel][aria-modal="true"]') !== null;

/** Where a key landed: the item it is for and the kind of place, or the screen at large. */
const placeOf = (
  target: EventTarget | null,
  openId: string | null,
): { readonly place: KeyPlace; readonly itemId: string | null } => {
  const element = target instanceof Element ? target : null;
  const holder = element?.closest<HTMLElement>('[data-item-id]');
  const itemId = holder?.dataset['itemId'];
  // Only the row or the card itself, or one of the row's cells (D-446): a key on a control inside it (its pill, its menu's
  // button) is that control's.
  if (
    holder !== null &&
    holder !== undefined &&
    (holder === element || holder === ownRowOf(element)) &&
    itemId !== undefined
  )
    return { place: holder.dataset['boardCard'] === undefined ? 'row' : 'card', itemId };
  if (
    openId !== null &&
    (element === null || element === document.body || element.closest('[data-item-panel]') !== null)
  )
    return { place: 'panel', itemId: openId };
  return { place: 'screen', itemId: null };
};

/** Opens the item in the panel on a field. An item in no project wears no labels: its panel has no such field to open. */
const openIn = (actions: WorkActions, itemId: string, what: PanelAsk, noProject: boolean): void => {
  if (what !== 'labels' || !noProject) actions.open(itemId, what);
};

export const useScreenKeys = (keys: ScreenKeys): void => {
  const assignMe = useAssignMe(keys.work, keys.actions, keys.me);
  // Stable for the provider's life, and current at every key: the listener is bound once.
  const { allowed } = useSingleKeys();
  const latest = useRef({ ...keys, assignMe });
  latest.current = { ...keys, assignMe };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (typingAt(event.target)) return;
      const { work, actions, openId, onNewItem } = latest.current;
      if (work === null) return;
      const { place, itemId } = placeOf(event.target, openId);
      const asked = itemKeyFrom(event, place, allowed);
      if (asked === null || asked.kind === 'status') return;
      if (asked.kind === 'new-item') {
        // Not from under the panel while it covers a phone's page: the add line would open where nobody sees it.
        if (onNewItem === undefined || (place === 'panel' && panelCovers())) return;
        event.preventDefault();
        onNewItem();
        return;
      }
      if (itemId === null) return;
      if (asked.kind === 'step') {
        const next = actions.stepItem?.current?.(itemId, asked.by) ?? null;
        event.preventDefault();
        if (next !== null) actions.open(next);
        return;
      }
      if (!work.rights.edit) return;
      const item: SnapshotItem | undefined = (work.allItems ?? work.items).find(
        (each) => each.id === itemId,
      );
      if (item === undefined) return;
      event.preventDefault();
      if (asked.kind === 'assign-me') latest.current.assignMe(item);
      else openIn(actions, item.id, asked.kind === 'due' ? 'due' : asked.field, work.noProject);
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [allowed]);
};
