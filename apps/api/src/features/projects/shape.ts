/**
 * A change to a project's types or statuses, decided before anything is written (design §6.6): the client sends the whole
 * ordered list, a row with an `id` is that row kept, one without is new, one left out is removed. Pure: what the project
 * has, what is wanted and which rows items use are its arguments, and it answers what to write, or why not.
 *
 * - A row in use stays: an item names it, and nothing would be left for the item to be.
 * - What every rule reads of a row in use is fixed: a status's category (an item's `state` is it) and whether a type
 *   contains others (an item of it may be a parent already). Its name, glyph and place are a person's to change.
 * - A project keeps at least one open status and one done status, so an item can always be opened and finished.
 */
import {
  STATUSES_PER_PROJECT_MAX,
  TYPES_PER_PROJECT_MAX,
  type ProjectStatus,
  type ProjectType,
} from '@purlay/types';

/** A row as the project holds it, without its place: the place is where it stands in the list. */
type Held<Row extends { readonly position: number }> = Omit<Row, 'position'>;
/** A row as the client sends it: one of the project's by its id, or a new one without. */
export type Wanted<Row extends { readonly id: string }> = Omit<Row, 'id'> & {
  readonly id?: string;
};

export interface ShapeRules<Row extends { readonly id: string }> {
  /** The list's name on the wire, which a refusal names. */
  readonly field: 'types' | 'statuses';
  readonly singular: 'type' | 'status';
  readonly inUse: 'TYPE_IN_USE' | 'STATUS_IN_USE';
  readonly max: number;
  /** What a row in use keeps: the value every derived rule reads of it. */
  readonly fixedWhenUsed: (row: Wanted<Row>) => unknown;
  /** What the whole list must hold, or why it does not. */
  readonly lacks: (rows: readonly Wanted<Row>[]) => string | undefined;
}

export type HeldType = Held<ProjectType>;
export type HeldStatus = Held<ProjectStatus>;

export const TYPE_RULES: ShapeRules<HeldType> = {
  field: 'types',
  singular: 'type',
  inUse: 'TYPE_IN_USE',
  max: TYPES_PER_PROJECT_MAX,
  fixedWhenUsed: (row) => row.contains,
  // The contract asks for at least one; nothing more is asked of a project's types.
  lacks: () => undefined,
};

export const STATUS_RULES: ShapeRules<HeldStatus> = {
  field: 'statuses',
  singular: 'status',
  inUse: 'STATUS_IN_USE',
  max: STATUSES_PER_PROJECT_MAX,
  fixedWhenUsed: (row) => row.category,
  lacks: (rows) =>
    rows.some((row) => row.category === 'open') && rows.some((row) => row.category === 'done')
      ? undefined
      : 'Keep at least one open status and one done status.',
};

/** What to write: the ids to remove, then every row in its new place, kept rows by their id and new ones without. */
export interface ShapePlan<Row extends { readonly id: string }> {
  readonly removed: readonly string[];
  readonly rows: readonly (Wanted<Row> & { readonly position: number })[];
}

export type ShapeRefusal =
  | {
      readonly code: 'TYPE_IN_USE' | 'STATUS_IN_USE' | 'PROJECT_SHAPE_LIMIT';
      readonly message: string;
    }
  | { readonly code: 'VALIDATION_FAILED'; readonly field: string; readonly says: string };

export const shapeChange = <Row extends { readonly id: string }>(
  rules: ShapeRules<Row>,
  // Read from the rules alone: a row the project holds may carry more than the rules read of it.
  current: readonly NoInfer<Row>[],
  wanted: readonly NoInfer<Wanted<Row>>[],
  used: ReadonlySet<string>,
): ShapePlan<Row> | ShapeRefusal => {
  if (wanted.length > rules.max) {
    return {
      code: 'PROJECT_SHAPE_LIMIT',
      message: `A project has at most ${String(rules.max)} ${rules.field}.`,
    };
  }
  const held = new Map(current.map((row) => [row.id, row]));
  const named = new Set<string>();
  for (const [index, row] of wanted.entries()) {
    if (row.id === undefined) continue;
    if (!held.has(row.id) || named.has(row.id)) {
      return {
        code: 'VALIDATION_FAILED',
        field: `${rules.field}/${String(index)}/id`,
        says: `Name a ${rules.singular} of this project, once.`,
      };
    }
    named.add(row.id);
  }
  const lacking = rules.lacks(wanted);
  if (lacking !== undefined)
    return { code: 'VALIDATION_FAILED', field: rules.field, says: lacking };

  const removed = current.map((row) => row.id).filter((id) => !named.has(id));
  const changedInUse = wanted.some((row) => {
    if (row.id === undefined || !used.has(row.id)) return false;
    const before = held.get(row.id);
    return before !== undefined && rules.fixedWhenUsed(before) !== rules.fixedWhenUsed(row);
  });
  if (removed.some((id) => used.has(id)) || changedInUse) {
    return {
      code: rules.inUse,
      message: `An item, perhaps one in the trash, has this ${rules.singular}: it cannot be removed, nor what the item reads of it changed.`,
    };
  }
  return { removed, rows: wanted.map((row, position) => ({ ...row, position })) };
};
