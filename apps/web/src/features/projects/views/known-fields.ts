/**
 * A view's state read against the project's own fields as they are now (D-457, F6): a field named in a view (`f:` and its id in a
 * sort, the grouping, the hidden fields, the columns' order or widths, its id in a filter's clause) that the project no longer has is passed over, as a view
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
  settledFilter,
  type ItemFilter,
  type ProjectField,
} from '@purlay/types';
import { STANDARD_ORDER } from './list-columns';
import type { ShippedViewKind } from './shipped-views';
import { subgroupPart, type ViewState } from './view-state';

const sameList = <Value>(a: readonly Value[], b: readonly Value[]): boolean =>
  a.length === b.length && a.every((each, at) => each === b[at]);

/**
 * A filter's own clauses, or an "or" set's, with only those that fit the fields as they are now; the same object where all do.
 * None left, and it holds no `fields`, as the address leaves it.
 */
const fittedClauses = (clauses: ItemFilter, fields: readonly ProjectField[]): ItemFilter => {
  const { fields: asked = [], ...rest } = clauses;
  const fitted = asked.flatMap((clause) => {
    const fit = fittedClause(clause, fields);
    return fit === null ? [] : [fit];
  });
  if (sameList(fitted, asked)) return clauses;
  return fitted.length === 0 ? rest : { ...rest, fields: fitted };
};

/** The filter read so in its "or" sets too: a set with nothing left falls out of the "or" (`settledFilter`, D-542). */
const fittedFilter = (filter: ItemFilter, fields: readonly ProjectField[]): ItemFilter => {
  const own = fittedClauses(filter, fields);
  const { any } = filter;
  if (any === undefined) return own;
  const sets = any.map((set) => fittedClauses(set, fields));
  return own === filter && sameList(sets, any) ? filter : settledFilter({ ...own, any: sets });
};

/** The grouping, or none for one by a field the project no longer has or of a kind the List does not group by. */
const knownGrouping = (
  grouping: ViewState['grouping'],
  fields: readonly ProjectField[],
): ViewState['grouping'] => {
  if (grouping === null || !isFieldRef(grouping)) return grouping;
  const field = fieldOfRef(fields, grouping);
  return field !== undefined && groupsByKind(field.kind) ? grouping : null;
};

/** The columns' part of a state with the fields `holds` refuses left out, and with what is then the standard List's. */
const knownColumns = (
  { order, widths }: ViewState,
  holds: (key: string) => boolean,
): Pick<ViewState, 'order' | 'widths'> => {
  const kept = order?.filter(holds);
  const sized = widths?.filter(([key]) => holds(key));
  return {
    ...(kept === undefined || sameList(kept, STANDARD_ORDER) ? {} : { order: kept }),
    ...(sized === undefined || sized.length === 0 ? {} : { widths: sized }),
  };
};

/** The state with what names a field the project no longer has left out; the same object where nothing does. */
export const knownFields = (
  state: ViewState,
  fields: readonly ProjectField[],
  kind: ShippedViewKind = 'list',
): ViewState => {
  const holds = (key: string): boolean => !isFieldRef(key) || fieldOfRef(fields, key) !== undefined;
  const sort = state.sort.filter((link) => holds(link.key));
  const grouping = knownGrouping(state.grouping, fields);
  const { subgrouping } = subgroupPart(
    kind,
    grouping,
    knownGrouping(state.subgrouping ?? null, fields),
    fields,
  );
  const hidden = state.hidden?.filter(holds);
  const filter = fittedFilter(state.filter, fields);
  const sortKept = sort.length === state.sort.length;
  const hiddenKept = hidden === undefined || hidden.length === state.hidden?.length;
  const { order, widths, ...others } = state;
  const columnsKept = [...(order ?? []), ...(widths ?? []).map(([key]) => key)].every(holds);
  const filterKept = filter === state.filter;
  if (
    sortKept &&
    grouping === state.grouping &&
    subgrouping === state.subgrouping &&
    hiddenKept &&
    columnsKept &&
    filterKept
  )
    return state;
  return {
    ...others,
    ...knownColumns(state, holds),
    sort: sortKept ? state.sort : sort,
    grouping,
    subgrouping,
    ...(hidden === undefined ? {} : { hidden }),
    filter,
  };
};
