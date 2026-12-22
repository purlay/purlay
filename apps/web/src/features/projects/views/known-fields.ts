/**
 * A view's state read against the project's own fields as they are now (D-457, F6): a field named in a view (`f:` and its id in a
 * sort, the grouping or the hidden fields, its id in a filter's clause) that the project no longer has is passed over, as a view
 * naming a deleted label reads without it (D-457 point 11). Silent: the field is gone for everyone, and nothing the person chose
 * is narrowed by it. The same pass takes a grouping by a field of a kind the List does not group by (`groupsByKind`) and a
 * filter's options the field no longer holds (`fittedClause`).
 *
 * The view's own state and the shown state are both read this way, so a dead reference is never a change (Modified), and Save
 * writes the view without it.
 */
import {
  fieldOfRef,
  fittedClause,
  groupsByKind,
  isFieldRef,
  type FieldClause,
  type ItemFilter,
  type ProjectField,
} from '@purlay/types';
import type { ViewState } from './view-state';

const sameList = <Value>(a: readonly Value[], b: readonly Value[]): boolean =>
  a.length === b.length && a.every((each, at) => each === b[at]);

/** The filter with its field clauses set anew; none left, and the filter holds no `fields`, as the address leaves it. */
const filterWith = (filter: ItemFilter, clauses: readonly FieldClause[]): ItemFilter => {
  if (clauses.length > 0) return { ...filter, fields: clauses };
  // Taken out, so the filter holds no `fields` key at all; the rest stays an `ItemFilter`, checked as one.
  const { fields, ...rest } = filter;
  return fields === undefined ? filter : rest;
};

/** The state with what names a field the project no longer has left out; the same object where nothing does. */
export const knownFields = (state: ViewState, fields: readonly ProjectField[]): ViewState => {
  const holds = (key: string): boolean => !isFieldRef(key) || fieldOfRef(fields, key) !== undefined;
  const sort = state.sort.filter((link) => holds(link.key));
  const grouped =
    state.grouping !== null && isFieldRef(state.grouping)
      ? fieldOfRef(fields, state.grouping)
      : undefined;
  const grouping =
    state.grouping !== null &&
    isFieldRef(state.grouping) &&
    (grouped === undefined || !groupsByKind(grouped.kind))
      ? null
      : state.grouping;
  const hidden = state.hidden?.filter(holds);
  const clauses = state.filter.fields ?? [];
  const fitted = clauses.flatMap((clause) => {
    const fit = fittedClause(clause, fields);
    return fit === null ? [] : [fit];
  });
  const sortKept = sort.length === state.sort.length;
  const hiddenKept = hidden === undefined || hidden.length === state.hidden?.length;
  const filterKept = sameList(fitted, clauses);
  if (sortKept && grouping === state.grouping && hiddenKept && filterKept) return state;
  return {
    ...state,
    sort: sortKept ? state.sort : sort,
    grouping,
    ...(hidden === undefined ? {} : { hidden }),
    filter: filterKept ? state.filter : filterWith(state.filter, fitted),
  };
};
