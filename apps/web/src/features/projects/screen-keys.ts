/**
 * The single keys a project's screen answers (`keys.ts`, G1.3): one listener on the document while the screen is drawn. It finds
 * the target — the focused row or card, or the open panel — and does what the key asks: I assigns the item to the viewer, D
 * opens its due date in the panel, W, P, A, L and G another of its fields there (D-531), C opens the add line of the current stage, J and K open the next or the previous item in the
 * view's order. A number sets the status of a Timeline row or a Calendar chip; the List's rows and the Board's cards take it
 * themselves, for all the chosen too.
 */
import { useEffect, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { ownRowOf } from '../../ui/grid-focus';
import { useSingleKeys } from '../shortcuts/single-keys-context';
import { useAssignMe } from './assign-me';
import { itemKeyFrom, typingAt, type KeyPlace } from './keys';
import { isContainer } from './project-work';
import { useStatusMove, type StatusMove } from './status-moves';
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

/** Opens the item before (-1) or after (1) this one in the view's order; none at its ends. */
const openNext = (actions: WorkActions, itemId: string, by: -1 | 1): void => {
  const next = actions.view.current?.stepItem(itemId, by) ?? null;
  if (next !== null) actions.open(next);
};

/** The item a key is to change, where the viewer may change it. */
const changeable = (work: ProjectWork, itemId: string): SnapshotItem | undefined =>
  work.rights.edit ? (work.allItems ?? work.items).find((each) => each.id === itemId) : undefined;

/**
 * A number on a row the view gives no keys of its own: its status, by the List's rule. A stage takes none, as its heading there,
 * and the status it has already is not sent. Says whether the key was for a status.
 */
const setStatus = (
  work: ProjectWork,
  item: SnapshotItem,
  index: number,
  moveStatus: StatusMove,
): boolean => {
  const to = work.project.statuses[index];
  if (to === undefined || isContainer(work.project, item)) return false;
  if (item.statusId !== to.id) moveStatus(item, to);
  return true;
};

export const useScreenKeys = (keys: ScreenKeys): void => {
  const assignMe = useAssignMe(keys.work, keys.actions, keys.me);
  const moveStatus = useStatusMove(keys.work, keys.actions);
  // Stable for the provider's life, and current at every key: the listener is bound once.
  const { allowed } = useSingleKeys();
  const latest = useRef({ ...keys, assignMe, moveStatus });
  latest.current = { ...keys, assignMe, moveStatus };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (typingAt(event.target)) return;
      const { work, actions, openId, onNewItem } = latest.current;
      if (work === null) return;
      const { place, itemId } = placeOf(event.target, openId);
      const asked = itemKeyFrom(event, place, allowed);
      // A card's number is the Board's own, which leaves one that moves nothing (a column the card is in) unanswered.
      if (asked === null || (asked.kind === 'status' && place === 'card')) return;
      if (asked.kind === 'new-item') {
        // Not from under the panel while it covers a phone's page: the add line would open where nobody sees it.
        if (onNewItem === undefined || (place === 'panel' && panelCovers())) return;
        event.preventDefault();
        onNewItem();
        return;
      }
      // A card's own (`use-card-events.ts`): one the Board did not pick up is carried nowhere.
      if (itemId === null || asked.kind === 'carry') return;
      if (asked.kind === 'step') {
        event.preventDefault();
        openNext(actions, itemId, asked.by);
        return;
      }
      const item = changeable(work, itemId);
      if (item === undefined) return;
      if (asked.kind === 'status') {
        if (setStatus(work, item, asked.index, latest.current.moveStatus)) event.preventDefault();
        return;
      }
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
