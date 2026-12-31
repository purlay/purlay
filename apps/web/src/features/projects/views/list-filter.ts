/**
 * The filter of a list over every project (#2386): a project's clauses and, beside them, which projects the items are of. A
 * project's own screens never hold it; the card and the address codec take it where it is there.
 */
import type { ItemClauses, ItemFilter } from '@purlay/types';

export type ListClauses = ItemClauses & {
  /** The projects whose items are kept; `null` is an item in no project. */
  readonly projects?: readonly (string | null)[];
};

export type ListFilter = Omit<ItemFilter, 'any'> &
  ListClauses & { readonly any?: readonly ListClauses[] };
