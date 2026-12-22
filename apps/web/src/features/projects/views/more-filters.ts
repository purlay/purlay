/**
 * More filters in the address (design §6.34): a project's items narrowed by status, assignee, priority, type and due day, and
 * the finished ones hidden, each a parameter of its own so a view is shared as a link and kept on reload. The filter itself is
 * pure (`matchesFilter`, `packages/types/src/projects-tree.ts`); this reads it from the address, writes it back, and leaves out
 * what the project no longer holds — a status renamed away, a type removed, a person gone — which the screen then says.
 *
 *   status=<id>,<id>  assignee=<id>,none  priority=urgent,high  type=<id>  label=<id>,<id>
 *   due=before:YYYY-MM-DD | due=between:YYYY-MM-DD..YYYY-MM-DD | due=none  done=hide  blocked=1
 *
 * `label` keeps the items wearing any of the labels (D-439); there is no "no label", as a saved view's filter has none. `field`
 * holds every clause on the project's own fields (D-457, F6), written by `field-filters.ts`.
 */
import {
  WORK_ITEM_PRIORITIES,
  type DueClause,
  type ItemFilter,
  type ProjectField,
  type WorkItemPriority,
} from '@purlay/types';
import { isDay } from '../../../ui/calendar-month';
import { fieldFilterAddress, fieldFilterIn } from './field-filters';

/** The parameters More filters owns, each written or cleared as one. */
type FilterParam =
  'status' | 'assignee' | 'priority' | 'type' | 'label' | 'due' | 'done' | 'blocked' | 'field';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** An item given to nobody, as the address says it. */
const NOBODY = 'none';
const HIDE = 'hide';
/** Blocked only, as the address says it. */
const ON = '1';
const LIST = ',';

const listIn = (params: URLSearchParams, name: FilterParam): string[] =>
  (params.get(name) ?? '').split(LIST).filter((value) => value !== '');

const isPriority = (value: string): value is WorkItemPriority =>
  (WORK_ITEM_PRIORITIES as readonly string[]).includes(value);

const dueIn = (value: string | null): DueClause | undefined => {
  if (value === NOBODY) return { kind: 'none' };
  const [kind, days = ''] = (value ?? '').split(':');
  if (kind === 'before' && isDay(days)) return { kind: 'before', day: days };
  const [from = '', to = ''] = days.split('..');
  if (kind === 'between' && isDay(from) && isDay(to) && from <= to)
    return { kind: 'between', from, to };
  return undefined;
};

const dueWord = (due: DueClause): string =>
  due.kind === 'none'
    ? NOBODY
    : due.kind === 'before'
      ? `before:${due.day}`
      : `between:${due.from}..${due.to}`;

/** The filter an address asks for; a value that is not one of its clause's is not read. */
export const filterIn = (search: string): ItemFilter => {
  const params = new URLSearchParams(search);
  const statuses = listIn(params, 'status').filter((value) => ID.test(value));
  const assignees = listIn(params, 'assignee')
    .filter((value) => value === NOBODY || ID.test(value))
    .map((value) => (value === NOBODY ? null : value));
  const priorities = listIn(params, 'priority').filter(isPriority);
  const types = listIn(params, 'type').filter((value) => ID.test(value));
  const labels = listIn(params, 'label').filter((value) => ID.test(value));
  const due = dueIn(params.get('due'));
  const fields = fieldFilterIn(params.get('field'));
  return {
    ...(statuses.length > 0 ? { statuses } : {}),
    ...(assignees.length > 0 ? { assignees } : {}),
    ...(priorities.length > 0 ? { priorities } : {}),
    ...(types.length > 0 ? { types } : {}),
    ...(labels.length > 0 ? { labels } : {}),
    ...(due === undefined ? {} : { due }),
    ...(params.get('done') === HIDE ? { hideFinished: true } : {}),
    ...(params.get('blocked') === ON ? { blocked: true } : {}),
    ...(fields.length > 0 ? { fields } : {}),
  };
};

const joined = (values: readonly string[] | undefined): string | null =>
  values === undefined || values.length === 0 ? null : values.join(LIST);

/** The address's parameters for a filter: every one More filters owns, `null` for a clause it does not hold. */
export const filterAddress = (
  filter: ItemFilter,
): Readonly<Record<FilterParam, string | null>> => ({
  status: joined(filter.statuses),
  assignee: joined(filter.assignees?.map((person) => person ?? NOBODY)),
  priority: joined(filter.priorities),
  type: joined(filter.types),
  label: joined(filter.labels),
  due: filter.due === undefined ? null : dueWord(filter.due),
  done: filter.hideFinished === true ? HIDE : null,
  blocked: filter.blocked === true ? ON : null,
  field: fieldFilterAddress(filter.fields),
});

/** What the project holds now, which a filter's ids are read against; `people` is `null` until the members are read. */
export interface KnownValues {
  readonly statuses: ReadonlySet<string>;
  readonly types: ReadonlySet<string>;
  readonly people: ReadonlySet<string> | null;
  /** The project's labels (D-439), from its snapshot; `null` until it is read. */
  readonly labels: ReadonlySet<string> | null;
  /**
   * The project's own fields (D-457), from its snapshot; `null` until it is read. A view's references to them are read on their own
   * (`known-fields.ts`), as a field since deleted is passed over without a word.
   */
  readonly fields?: readonly ProjectField[] | null;
}

/**
 * The filter with only what the project still holds, and whether anything was left out: an address kept from before a status
 * was removed asks for nothing that can match, and the screen says so rather than showing an empty list.
 */
export const knownFilter = (
  filter: ItemFilter,
  known: KnownValues,
): { readonly filter: ItemFilter; readonly dropped: boolean } => {
  const statuses = filter.statuses?.filter((id) => known.statuses.has(id));
  const types = filter.types?.filter((id) => known.types.has(id));
  const people = known.people;
  const assignees =
    people === null
      ? filter.assignees
      : filter.assignees?.filter((id) => id === null || people.has(id));
  const knownLabels = known.labels;
  const labels =
    knownLabels === null ? filter.labels : filter.labels?.filter((id) => knownLabels.has(id));
  const dropped =
    statuses?.length !== filter.statuses?.length ||
    types?.length !== filter.types?.length ||
    assignees?.length !== filter.assignees?.length ||
    labels?.length !== filter.labels?.length;
  if (!dropped) return { filter, dropped };
  return {
    filter: {
      ...(filter.priorities === undefined ? {} : { priorities: filter.priorities }),
      ...(filter.due === undefined ? {} : { due: filter.due }),
      ...(filter.hideFinished === true ? { hideFinished: true } : {}),
      ...(filter.blocked === true ? { blocked: true } : {}),
      // Read against the project's fields on their own (`known-fields.ts`): a clause of a field since deleted is passed over.
      ...(filter.fields === undefined ? {} : { fields: filter.fields }),
      ...(statuses === undefined || statuses.length === 0 ? {} : { statuses }),
      ...(types === undefined || types.length === 0 ? {} : { types }),
      ...(assignees === undefined || assignees.length === 0 ? {} : { assignees }),
      ...(labels === undefined || labels.length === 0 ? {} : { labels }),
    },
    dropped,
  };
};
