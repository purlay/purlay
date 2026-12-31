/**
 * The state read from the address: the view's own with the address's parameters over it (`view-state.ts`), its clauses read
 * against what the project holds; and the writing of another state back to the address.
 */
import { useCallback, useRef } from 'react';
import { addressWith } from '../screen-address';
import { knownFields } from './known-fields';
import { knownFilter, type KnownValues } from './more-filters';
import type { BarView } from './saved-views';
import type { ShippedViewKind } from './shipped-views';
import {
  PLAIN_STATE,
  addressOf,
  isModified,
  sharingParts,
  stateIn,
  stateOfDefinition,
  type ViewState,
} from './view-state';

export interface AddressStateInputs {
  readonly current: BarView | undefined;
  readonly kind: ShippedViewKind;
  readonly pending: boolean;
  readonly search: string;
  readonly pathname: string;
  readonly navigate: (to: string, options?: { readonly replace?: boolean }) => void;
  /** What the project holds now, which a filter's ids are read against; null until the project is read. */
  readonly known: KnownValues | null;
}

export interface AddressState {
  /** The kind of the view on screen, whose way its state is read and written (`view-state.ts`). */
  readonly kind: ShippedViewKind;
  /** The view's own state, which a change is measured from. */
  readonly base: ViewState;
  /** What is on screen. */
  readonly state: ViewState;
  readonly modified: boolean;
  /** The address names something the project no longer holds. */
  readonly dropped: boolean;
  readonly go: (changes: Readonly<Record<string, string | null>>, replace?: boolean) => void;
  readonly change: (next: ViewState) => void;
}

export const useAddressState = ({
  current,
  kind,
  pending,
  search,
  pathname,
  navigate,
  known,
}: AddressStateInputs): AddressState => {
  // A clause dropped is never a change. A List view saved before the column model keeps its new columns hidden.
  const baseRaw =
    current?.definition == null ? PLAIN_STATE : stateOfDefinition(current.definition, kind);
  const shownRaw = stateIn(search, baseRaw, kind);
  const knownOf = useCallback(
    (state: ViewState): { readonly state: ViewState; readonly dropped: boolean } => {
      if (known === null) return { state, dropped: false };
      // A field since deleted is passed over without a word (D-457 point 11); a status or a label gone is said.
      const fielded =
        known.fields === undefined || known.fields === null
          ? state
          : knownFields(state, known.fields, kind);
      const kept = knownFilter(fielded.filter, known);
      return {
        state: kept.dropped ? { ...fielded, filter: kept.filter } : fielded,
        dropped: kept.dropped,
      };
    },
    [known, kind],
  );
  const base = useStable(knownOf(baseRaw).state);
  const shownKnown = knownOf(shownRaw);
  const state = useStable(shownKnown.state);
  const modified = !pending && isModified(base, state, kind);

  const go = useCallback(
    (changes: Readonly<Record<string, string | null>>, replace = false): void => {
      navigate(addressWith(pathname, search, changes), { replace });
    },
    [navigate, pathname, search],
  );
  const change = useCallback(
    (next: ViewState): void => {
      go(addressOf(base, next, kind), true);
    },
    [go, base, kind],
  );

  return { kind, base, state, modified, dropped: shownKnown.dropped, go, change };
};

/**
 * The same object while its value is the same: what the screen memoises its toolbar on. A new value keeps each part that did
 * not change, so a new grouping leaves the sort, the columns and the filter the same objects, and the List sorts nothing again
 * for it (D-445).
 */
const useStable = <T extends object>(value: T): T => {
  const held = useRef(value);
  const key = JSON.stringify(value);
  const heldKey = useRef(key);
  if (heldKey.current !== key) {
    heldKey.current = key;
    held.current = sharingParts(held.current, value);
  }
  return held.current;
};
