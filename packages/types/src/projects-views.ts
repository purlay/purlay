/**
 * A project's views (D-377, plan G1.V, views spec v1 §4, §6): the standard views every project has, which are fixed and stored
 * nowhere, and the views people save — a base view type with its filters, grouping, sort and visible fields, under a name.
 *
 * - **Personal by default, shared by choice.** A personal view is its maker's working state: nobody else reads it, admins
 *   included, and another person's is as absent as one that never was (`404 SAVED_VIEW_NOT_FOUND`). A shared view is the
 *   project's: everyone who can open the project sees it, in the order its lead sets.
 * - **The definition is versioned** (`v`), held to this contract on every write and at most `SAVED_VIEW_DEFINITION_MAX_BYTES`
 *   of compact JSON, so a later version can be read beside this one.
 * - **The defaults:** a person's own on a project, and the project's (its lead's or an admin's choice); each a standard view
 *   or a saved one, and both unset is List.
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Timestamp, Uuid } from './models';
import {
  ESTIMATE_MAX_MINUTES,
  LABELS_PER_PROJECT_MAX,
  STATUSES_PER_PROJECT_MAX,
  TYPES_PER_PROJECT_MAX,
  WorkItemPriority,
} from './projects';
import {
  FIELD_ID_TEXT,
  FIELD_NUMBER_MAX,
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
} from './projects-fields';
import { CALC_COLUMNS, SavedCalcs, calcFitsColumn } from './projects-field-calcs';
import { savedViewNameKey } from './projects-names';

/**
 * A project's own field as a view names it (D-457 point 11): `f:` and the field's id, in a column, a hidden field, a sort key or a
 * grouping. Additive: the built-in keys stay as they were. The server does not check that the field exists; a view naming one
 * since deleted reads without it.
 */
export type FieldRef = `f:${string}`;
export const FIELD_REF_PATTERN = `^f:${FIELD_ID_TEXT}$`;
const FieldRefKey = /* @__PURE__ */ Type.Unsafe<FieldRef>(
  /* @__PURE__ */ Type.String({ pattern: FIELD_REF_PATTERN }),
);
const FIELD_REF = /* @__PURE__ */ new RegExp(FIELD_REF_PATTERN);
/** Whether a key a view keeps names a project's own field (`f:` and its id). */
export const isFieldRef = (key: string): key is FieldRef => FIELD_REF.test(key);

/** The shared views of one project: `409 SAVED_VIEWS_LIMIT` past it, as Asana's tabs are bounded. */
export const SHARED_VIEWS_PER_PROJECT_MAX = 50;
/** One person's personal views on one project: `409 SAVED_VIEWS_LIMIT` past it. */
export const PERSONAL_VIEWS_PER_PERSON_MAX = 50;
/** The longest name of a saved view: a tab's label. */
export const SAVED_VIEW_NAME_MAX = 60;
/** The largest definition, in octets of its compact JSON (`savedViewDefinitionBytes`): more is `400 VALIDATION_FAILED`. */
export const SAVED_VIEW_DEFINITION_MAX_BYTES = 4096;
/** The most fields one definition hides. */
export const SAVED_VIEW_HIDDEN_FIELDS_MAX = 32;
/** The most people one assignee clause names; the definition's size bounds it before this does. */
export const SAVED_VIEW_ASSIGNEES_MAX = 100;

/**
 * Every view type a project may ever show, in the bar's order: what a saved view's `kind` and a default may be stored as, so a
 * stage that ships one needs no migration (`projects/0023`).
 */
export const PROJECT_VIEW_KINDS = ['list', 'board', 'timeline', 'calendar', 'workload'] as const;
export type ProjectViewKindStored = (typeof PROJECT_VIEW_KINDS)[number];

/**
 * The view types the server accepts: the only ones a saved view or a default is made of. A stage that ships Workload adds it
 * here. Timeline and Calendar are accepted ahead of their screens (D-397): the web draws only `SHIPPED_VIEW_KINDS`
 * (`apps/web/.../shipped-views.ts`) until they land, so nothing says "soon" before it is true (spec §3).
 */
export const BUILT_PROJECT_VIEW_KINDS = [
  'list',
  'board',
  'timeline',
  'calendar',
] as const satisfies readonly ProjectViewKindStored[];
export const ProjectViewKind = /* @__PURE__ */ Type.Union(
  BUILT_PROJECT_VIEW_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
);
export type ProjectViewKind = Static<typeof ProjectViewKind>;

/** Who sees a saved view: its maker alone, or everyone who can open the project. */
export const SavedViewVisibility = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('personal'),
  /* @__PURE__ */ Type.Literal('shared'),
]);
export type SavedViewVisibility = Static<typeof SavedViewVisibility>;

/**
 * How a saved view groups a List; none is the stage tree. The stored contract, its own union rather than the tree's
 * (`TreeGrouping`): a view may keep a grouping the web draws only from a later build on, and the web maps what it cannot draw
 * yet to none (`saved-sort.ts`, D-431).
 */
// `label` (D-439) groups an item under its first label; the web offers it from the labels' screens on.
export const SAVED_VIEW_GROUPS = [
  'status',
  'assignee',
  'stage',
  'priority',
  'due',
  'label',
] as const;
export type SavedViewGroup = (typeof SAVED_VIEW_GROUPS)[number];
/**
 * What a saved view sorts by, its own union like the groups (D-431). `remaining` sorts by nothing the product sets yet and is
 * not offered (QC m3e M3): it stays out.
 */
export const SAVED_VIEW_SORTS = [
  'manual',
  'due',
  'priority',
  'start',
  'title',
  'created',
  'status',
  'assignee',
  'estimate',
  'edited',
  'createdBy',
] as const;
export type SavedViewSortKey = (typeof SAVED_VIEW_SORTS)[number];
/** The longest chain of sorts a view keeps: a key, then what breaks its ties, then what breaks theirs. */
export const SAVED_VIEW_SORTS_MAX = 3;
/** The most columns a view orders or sizes: as many as it may hide. */
export const SAVED_VIEW_COLUMNS_MAX = 32;
/** A column's width a view keeps, in pixels: from the narrowest a head can be to the widest, on the grid's 4 px step. */
export const SAVED_VIEW_COLUMN_WIDTH_MIN = 32;
export const SAVED_VIEW_COLUMN_WIDTH_MAX = 720;
export const SAVED_VIEW_COLUMN_WIDTH_STEP = 4;

/**
 * How much air a saved Board view gives its cards (D-394): compact (one line of title), comfortable (the default, two lines) or
 * spacious (two larger lines and what the card is in). Additive and optional, so a view saved before it reads as comfortable.
 */
export const SAVED_VIEW_DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export type SavedViewDensity = (typeof SAVED_VIEW_DENSITIES)[number];

const Day = /* @__PURE__ */ Type.String({ format: 'date' });

/**
 * The ranges of days a view filters by (D-457, D-542), named rather than resolved, so a saved view reads them on the day it is
 * opened: before today, today, this week and the next (Monday to Sunday, as the due groups), this calendar month.
 */
export const DATE_RANGES = ['past', 'today', 'this_week', 'next_week', 'this_month'] as const;
export type DateRange = (typeof DATE_RANGES)[number];

const DateRangeName = /* @__PURE__ */ Type.Union(
  DATE_RANGES.map((range) => /* @__PURE__ */ Type.Literal(range)),
);

/** A clause on an item's due or start day: before a day, between two (both kept), none, or a range by name (D-542). */
const SavedDay = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ kind: /* @__PURE__ */ Type.Literal('before'), day: Day }),
  /* @__PURE__ */ FromClient({
    kind: /* @__PURE__ */ Type.Literal('between'),
    from: Day,
    to: Day,
  }),
  /* @__PURE__ */ FromClient({ kind: /* @__PURE__ */ Type.Literal('none') }),
  /* @__PURE__ */ FromClient({
    kind: /* @__PURE__ */ Type.Literal('range'),
    range: DateRangeName,
  }),
]);
type SavedDay = Static<typeof SavedDay>;

const Minutes = /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: ESTIMATE_MAX_MINUTES });

/** A clause on an item's estimate, in minutes (D-542): at least, at most or both, or no estimate. */
const SavedEstimate = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({
    atLeast: Minutes,
    atMost: /* @__PURE__ */ Type.Optional(Minutes),
  }),
  /* @__PURE__ */ FromClient({ atMost: Minutes }),
  /* @__PURE__ */ FromClient({ none: /* @__PURE__ */ Type.Literal(true) }),
]);
type SavedEstimate = Static<typeof SavedEstimate>;

const FieldBound = /* @__PURE__ */ Type.Number({
  minimum: -FIELD_NUMBER_MAX,
  maximum: FIELD_NUMBER_MAX,
});

/**
 * A clause on one of the project's own fields (D-457): the items whose select or multi-select ticks any of `options`, whose person
 * is any of `people`, whose checkbox is ticked or not (`ticked`), that hold a value of it or none (`empty`, any kind), whose number
 * is within `atLeast` and `atMost` (either may be left out, never both), or whose day falls in any of `dates`. `null` among the
 * options, the people or the dates is an item holding no value, so "none" is one choice beside the others of the same field
 * (amended in F6: the options and the people took no `null`, and the number and the date clauses are new).
 */
const SavedFieldClause = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({
    field: Uuid,
    options: /* @__PURE__ */ Type.Array(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
      {
        minItems: 1,
        maxItems: FIELD_OPTIONS_MAX + 1,
        uniqueItems: true,
      },
    ),
  }),
  /* @__PURE__ */ FromClient({
    field: Uuid,
    people: /* @__PURE__ */ Type.Array(
      /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
      {
        minItems: 1,
        maxItems: SAVED_VIEW_ASSIGNEES_MAX,
        uniqueItems: true,
      },
    ),
  }),
  /* @__PURE__ */ FromClient({ field: Uuid, ticked: /* @__PURE__ */ Type.Boolean() }),
  /* @__PURE__ */ FromClient({ field: Uuid, empty: /* @__PURE__ */ Type.Boolean() }),
  /* @__PURE__ */ FromClient(
    {
      field: Uuid,
      atLeast: /* @__PURE__ */ Type.Optional(FieldBound),
      atMost: /* @__PURE__ */ Type.Optional(FieldBound),
    },
    // At least one bound; at least above at most is the fault's (`field-range-reversed`), 400 on `definition`.
    { minProperties: 2 },
  ),
  /* @__PURE__ */ FromClient({
    field: Uuid,
    dates: /* @__PURE__ */ Type.Array(
      /* @__PURE__ */ Type.Union([DateRangeName, /* @__PURE__ */ Type.Null()]),
      { minItems: 1, maxItems: DATE_RANGES.length + 1, uniqueItems: true },
    ),
  }),
]);
/** One clause on a project's own field, as More filters and a saved view keep it. */
export type FieldClause = Static<typeof SavedFieldClause>;

/** An id, or `null` for none: nobody, no label, an account deleted for good. */
const IdOrNone = /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]);

/**
 * The clauses that say which items are kept, every one at once, each any of its values. An empty list of before D-542 keeps every
 * item, so it may stand among the filter's own clauses, never in an "or" set (`set-clause-empty`); a newer clause is never empty.
 */
const FILTER_CLAUSES = {
  statuses: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(Uuid, { maxItems: STATUSES_PER_PROJECT_MAX, uniqueItems: true }),
  ),
  /** `null` is nobody. */
  assignees: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(IdOrNone, {
      maxItems: SAVED_VIEW_ASSIGNEES_MAX,
      uniqueItems: true,
    }),
  ),
  priorities: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(WorkItemPriority, { maxItems: 5, uniqueItems: true }),
  ),
  types: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(Uuid, { maxItems: TYPES_PER_PROJECT_MAX, uniqueItems: true }),
  ),
  due: /* @__PURE__ */ Type.Optional(SavedDay),
  /** The day the item starts (D-542). */
  start: /* @__PURE__ */ Type.Optional(SavedDay),
  /** The items that wear any of these labels of the project (D-439); `null` is an item that wears none (D-542). */
  labels: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(IdOrNone, {
      maxItems: LABELS_PER_PROJECT_MAX + 1,
      uniqueItems: true,
    }),
  ),
  /** Who made the item (D-542); `null` is an account deleted for good: an erased one keeps its id (D-256). */
  makers: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(IdOrNone, {
      minItems: 1,
      maxItems: SAVED_VIEW_ASSIGNEES_MAX,
      uniqueItems: true,
    }),
  ),
  estimate: /* @__PURE__ */ Type.Optional(SavedEstimate),
  /**
   * Clauses on the project's own fields (D-457), each narrowing the last, a field at most once. A clause naming a field since
   * deleted reads as no clause.
   */
  fields: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(SavedFieldClause, {
      minItems: 1,
      maxItems: FIELDS_PER_PROJECT_MAX,
      description: 'Each field at most once; a field twice is 400 VALIDATION_FAILED on definition.',
    }),
  ),
};

/** The fewest and the most "or" sets a filter holds (D-542): one alone is written as the filter's own clauses. */
export const SAVED_VIEW_SETS_MIN = 2;
export const SAVED_VIEW_SETS_MAX = 5;

/** One "or" set (D-542): clauses as the filter's own, at least one, each saying something. No set stands in a set. */
const SavedClauseSet = /* @__PURE__ */ FromClient(FILTER_CLAUSES, {
  minProperties: 1,
});
type SavedClauseSet = Static<typeof SavedClauseSet>;

/**
 * The filter a view keeps: an item passes when it passes every clause of the filter's own and, where there are "or" sets
 * (`any`, D-542), at least one of them. `hideFinished` and `blocked` (only the items that wait on open work, plan G2.6) are
 * the filter's own alone, so they hold for every set.
 */
const FILTER_SHAPE = /* @__PURE__ */ FromClient({
  ...FILTER_CLAUSES,
  hideFinished: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  blocked: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  any: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(SavedClauseSet, {
      minItems: SAVED_VIEW_SETS_MIN,
      maxItems: SAVED_VIEW_SETS_MAX,
      description:
        'No clause of a set is an empty list; one that is, is 400 VALIDATION_FAILED on definition.',
    }),
  ),
});
/**
 * An interface, and the schema typed by it: `ENDPOINTS` repeats the type of every request and answer that names a view, where an
 * interface stays a name and the clauses spelled out, twice in each of a definition's shapes, are past what the compiler writes
 * (TS7056).
 */
export interface SavedFilter extends Static<typeof FILTER_SHAPE> {
  any?: SavedClauseSet[];
}
const SavedFilter = /* @__PURE__ */ Type.Unsafe<SavedFilter>(FILTER_SHAPE);

/**
 * A field a view hides, orders or sizes, by the key the web gives its column or card field, or a project's own field by `f:` and
 * its id (D-457).
 */
const FieldKey = /* @__PURE__ */ Type.String({
  pattern: `^(?:[a-z][A-Za-z]{0,31}|f:${FIELD_ID_TEXT})$`,
});

/** A sort key: one of the List's own, or a project's own field (D-457). */
const SavedSortKey = /* @__PURE__ */ Type.Union([
  ...SAVED_VIEW_SORTS.map((sort) => /* @__PURE__ */ Type.Literal(sort)),
  FieldRefKey,
]);

/** One link of a chain of sorts: a key and its direction. */
const SavedSort = /* @__PURE__ */ FromClient({
  key: SavedSortKey,
  dir: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Literal('asc'),
    /* @__PURE__ */ Type.Literal('desc'),
  ]),
});
export type SavedSort = Static<typeof SavedSort>;

/**
 * The List table's columns (D-431): `order`, the columns in the order they stand, only when it differs from the standard one;
 * `widths`, a column's width only where it was changed. Each says something when present, so neither is ever empty.
 */
const SavedColumns = /* @__PURE__ */ FromClient(
  {
    order: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Array(FieldKey, {
        minItems: 1,
        maxItems: SAVED_VIEW_COLUMNS_MAX,
        uniqueItems: true,
      }),
    ),
    widths: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Record(
        FieldKey,
        /* @__PURE__ */ Type.Integer({
          minimum: SAVED_VIEW_COLUMN_WIDTH_MIN,
          maximum: SAVED_VIEW_COLUMN_WIDTH_MAX,
        }),
        // A record keyed by a pattern does not refuse other keys by itself. Its number and the step are the fault's
        // (`savedViewDefinitionFault`): the client generator's vocabulary has no `maxProperties` or `multipleOf`.
        {
          additionalProperties: false,
          minProperties: 1,
          description: `Each width is a multiple of ${String(SAVED_VIEW_COLUMN_WIDTH_STEP)} px, and at most ${String(SAVED_VIEW_COLUMNS_MAX)} columns are sized; more, or off the step, is 400 VALIDATION_FAILED on definition.`,
        },
      ),
    ),
  },
  { minProperties: 1 },
);

/** The most columns one Board view hides by name (D-464). */
export const SAVED_VIEW_HIDDEN_LANES_MAX = 32;
/** What a Board column's key may be (D-464): the web reads an address's keys by the same pattern. */
export const SAVED_VIEW_LANE_KEY_PATTERN = '^[0-9A-Za-z_-]{1,64}$';
/**
 * A Board column as a view names it (D-464): what its cards are grouped by, a status's or a person's id, `nobody`, or a later
 * grouping's own key (a priority, a field's option). Read against the grouping the view draws; a key it does not draw is kept
 * and does nothing.
 */
const LaneKey = /* @__PURE__ */ Type.String({ pattern: SAVED_VIEW_LANE_KEY_PATTERN });

/**
 * A Board view's columns (D-464): `hidden`, the columns it leaves out by name; `empty: 'hidden'`, every column with no card
 * after the filter left out too. Each says something when present, so the clause is never empty.
 */
const SavedLanes = /* @__PURE__ */ FromClient(
  {
    hidden: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Array(LaneKey, {
        minItems: 1,
        maxItems: SAVED_VIEW_HIDDEN_LANES_MAX,
        uniqueItems: true,
      }),
    ),
    empty: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Literal('hidden')),
  },
  { minProperties: 1 },
);

/** A grouping: one of the List's own, or a project's own field (D-457). */
const SavedGrouping = /* @__PURE__ */ Type.Union([
  ...SAVED_VIEW_GROUPS.map((group) => /* @__PURE__ */ Type.Literal(group)),
  FieldRefKey,
]);

/** The clauses every definition may hold, whichever way it sorts and groups. */
const DEFINITION_CLAUSES = {
  v: /* @__PURE__ */ Type.Literal(1),
  only: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Literal('mine'),
      /* @__PURE__ */ Type.Literal('overdue'),
    ]),
  ),
  filter: /* @__PURE__ */ Type.Optional(SavedFilter),
  fields: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ FromClient({
      hidden: /* @__PURE__ */ Type.Array(FieldKey, {
        maxItems: SAVED_VIEW_HIDDEN_FIELDS_MAX,
        uniqueItems: true,
      }),
    }),
  ),
  columns: /* @__PURE__ */ Type.Optional(SavedColumns),
  density: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union(
      SAVED_VIEW_DENSITIES.map((density) => /* @__PURE__ */ Type.Literal(density)),
    ),
  ),
  lanes: /* @__PURE__ */ Type.Optional(SavedLanes),
  /** The List's bottom row under its columns (F8, `projects-field-calcs.ts`): additive, as `lanes`. */
  calcs: /* @__PURE__ */ Type.Optional(SavedCalcs),
};

/** One level of grouping, or none. */
const ONE_LEVEL = { group: /* @__PURE__ */ Type.Optional(SavedGrouping) };
/** A second level under the first (D-542): the List's groups in groups, a Board's rows across its columns. */
const TWO_LEVELS = { group: SavedGrouping, subgroup: SavedGrouping };
/** One key in its natural direction, or manual order. */
const ONE_SORT = { sort: /* @__PURE__ */ Type.Optional(SavedSortKey) };
const SORT_CHAIN = {
  sorts: /* @__PURE__ */ Type.Array(SavedSort, {
    minItems: 1,
    maxItems: SAVED_VIEW_SORTS_MAX,
    uniqueItems: true,
    description: 'Each key at most once; a key twice is 400 VALIDATION_FAILED on definition.',
  }),
};

/**
 * What a saved view holds besides its name and type, version 1: the quick filter (`only`), More filters, the grouping, the sort,
 * the fields it hides, the List table's columns, its cards' density, a Board's hidden columns (`lanes`) and the List's
 * calculations under its columns (`calcs`). A clause left out is
 * the view type's default. Nothing else is taken (`additionalProperties: false`).
 *
 * It sorts one of two ways, never both (D-431): `sort`, one key in its natural direction, what a view kept before chains and
 * what an older tab reads; or `sorts`, a chain of one to `SAVED_VIEW_SORTS_MAX` keys with their directions. Both at once could
 * say two different orders, so the shape refuses it. It groups by one level or by two (`subgroup`, D-542), so a second level
 * without a first is no definition either. What the shapes cannot say is `savedViewDefinitionFault`'s.
 */
export const SavedViewDefinition = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ ...DEFINITION_CLAUSES, ...ONE_LEVEL, ...ONE_SORT }),
  /* @__PURE__ */ FromClient({ ...DEFINITION_CLAUSES, ...ONE_LEVEL, ...SORT_CHAIN }),
  /* @__PURE__ */ FromClient({ ...DEFINITION_CLAUSES, ...TWO_LEVELS, ...ONE_SORT }),
  /* @__PURE__ */ FromClient({ ...DEFINITION_CLAUSES, ...TWO_LEVELS, ...SORT_CHAIN }),
]);
export type SavedViewDefinition = Static<typeof SavedViewDefinition>;

/**
 * What a definition's shape cannot say, each refused `400` on `definition`: a chain of sorts that names a key twice (no order
 * follows both), a width off the 4 px step, more widths than `SAVED_VIEW_COLUMNS_MAX`, a range the wrong way round (nothing is
 * in it), a second level of grouping that is the first again, a sum of a column that holds no number. The shape is the contract a
 * native client is generated from, whose vocabulary has no `multipleOf` or `maxProperties` (`apps/api/src/contract/bundle.ts`),
 * and `uniqueItems` compares whole objects, so `due asc` beside `due desc` passes it. Asked of a write, never of a read: a view
 * stored before a rule reads as it did.
 */
export type SavedViewDefinitionFault =
  | 'sort-repeated'
  | 'width-off-step'
  | 'too-many-widths'
  | 'field-clause-repeated'
  | 'field-range-reversed'
  | 'day-range-reversed'
  | 'estimate-range-reversed'
  | 'set-clause-empty'
  | 'subgroup-repeats-group'
  | 'calc-unfit';

/** Whether a number clause asks for at least more than at most: no number is both. */
export const fieldRangeReversed = (clause: FieldClause): boolean =>
  'atLeast' in clause && 'atMost' in clause && clause.atLeast > clause.atMost;

const dayRangeReversed = (day: SavedDay | undefined): boolean =>
  day?.kind === 'between' && day.from > day.to;

const estimateRangeReversed = (estimate: SavedEstimate | undefined): boolean =>
  estimate !== undefined &&
  'atLeast' in estimate &&
  estimate.atMost !== undefined &&
  estimate.atLeast > estimate.atMost;

/** Whether an "or" set holds an empty list: a clause that keeps every item, so the sets beside it would say nothing. */
const holdsEmptyList = (set: SavedClauseSet): boolean =>
  Object.values(set).some((clause) => Array.isArray(clause) && clause.length === 0);

/** What the shape cannot say of the filter's own clauses, or of one "or" set. */
const clausesFault = (clauses: SavedClauseSet): SavedViewDefinitionFault | null => {
  // One clause a field (D-457): two would say two filters of one field, which the shape's `uniqueItems` (whole objects) passes.
  const fields = clauses.fields ?? [];
  if (new Set(fields.map((clause) => clause.field)).size !== fields.length)
    return 'field-clause-repeated';
  if (fields.some(fieldRangeReversed)) return 'field-range-reversed';
  if (dayRangeReversed(clauses.due) || dayRangeReversed(clauses.start)) return 'day-range-reversed';
  return estimateRangeReversed(clauses.estimate) ? 'estimate-range-reversed' : null;
};

export const savedViewDefinitionFault = (
  definition: SavedViewDefinition,
): SavedViewDefinitionFault | null => {
  if (
    'sorts' in definition &&
    new Set(definition.sorts.map((sort) => sort.key)).size !== definition.sorts.length
  )
    return 'sort-repeated';
  const widths = Object.values(definition.columns?.widths ?? {});
  if (widths.some((width) => width % SAVED_VIEW_COLUMN_WIDTH_STEP !== 0)) return 'width-off-step';
  if (widths.length > SAVED_VIEW_COLUMNS_MAX) return 'too-many-widths';
  if ('subgroup' in definition && definition.subgroup === definition.group)
    return 'subgroup-repeats-group';
  const calcs = definition.calcs ?? {};
  if (
    CALC_COLUMNS.some((column) => {
      const calc = calcs[column];
      return calc !== undefined && !calcFitsColumn(column, calc);
    })
  )
    return 'calc-unfit';
  const { filter } = definition;
  if (filter === undefined) return null;
  const sets = filter.any ?? [];
  if (sets.some(holdsEmptyList)) return 'set-clause-empty';
  for (const clauses of [filter, ...sets]) {
    const fault = clausesFault(clauses);
    if (fault !== null) return fault;
  }
  return null;
};

/** The size a definition is held to: the octets of its compact JSON. */
export const savedViewDefinitionBytes = (definition: SavedViewDefinition): number =>
  new TextEncoder().encode(JSON.stringify(definition)).length;

const SavedViewName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: SAVED_VIEW_NAME_MAX,
  format: 'name',
});

/**
 * The longest name key the table holds: NFKC spells some characters out (one ligature is eighteen letters), so a name of
 * `SAVED_VIEW_NAME_MAX` characters may fold to more; such a name is refused `400` on `name`.
 */
export const SAVED_VIEW_NAME_KEY_MAX = 240;

/**
 * The standard views' names, in every language the product speaks: a saved view may not take one, so a tab never reads as a
 * standard view it is not.
 */
const STANDARD_VIEW_NAMES = [
  'List',
  'Board',
  'Timeline',
  'Calendar',
  'Workload',
  'Liste',
  'Pano',
  'Zaman çizelgesi',
  'Takvim',
  'İş yükü',
] as const;
const STANDARD_VIEW_NAME_KEYS: ReadonlySet<string> = new Set(
  STANDARD_VIEW_NAMES.map(savedViewNameKey),
);

/** Whether a name is a standard view's, in any of the product's languages. */
export const isStandardViewName = (name: string): boolean =>
  STANDARD_VIEW_NAME_KEYS.has(savedViewNameKey(name));

/** A saved view as the API answers it. `createdBy` is who made it, `null` once nobody is known. */
export const SavedView = /* @__PURE__ */ Type.Object({
  id: Uuid,
  projectId: Uuid,
  name: /* @__PURE__ */ Type.String(),
  kind: ProjectViewKind,
  visibility: SavedViewVisibility,
  definition: SavedViewDefinition,
  createdBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  /** Its place in its part of the bar: the shared views', or the caller's own. */
  position: /* @__PURE__ */ Type.Integer({ minimum: 0 }),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type SavedView = Static<typeof SavedView>;

/** A default: a standard view by its kind, or a saved view by its id. */
export const ViewChoice = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({ kind: ProjectViewKind }),
  /* @__PURE__ */ Type.Object({ viewId: Uuid }),
]);
export type ViewChoice = Static<typeof ViewChoice>;

/** The project's default and the caller's own; `null` where none is set. A project opens on mine, else the project's, else List. */
export const ViewDefaults = /* @__PURE__ */ Type.Object({
  project: /* @__PURE__ */ Type.Union([ViewChoice, /* @__PURE__ */ Type.Null()]),
  mine: /* @__PURE__ */ Type.Union([ViewChoice, /* @__PURE__ */ Type.Null()]),
});
export type ViewDefaults = Static<typeof ViewDefaults>;

/**
 * `GET /api/workspaces/:workspaceId/projects/:projectId/views` — the project's shared views in the lead's order, then the
 * caller's personal views in their own, and the defaults.
 */
export const ProjectViews = /* @__PURE__ */ Type.Object({
  views: /* @__PURE__ */ Type.Array(SavedView),
  defaults: ViewDefaults,
});
export type ProjectViews = Static<typeof ProjectViews>;

/**
 * The views as a client receives them, before each view's kind and definition are read: the envelope is held to the contract, a
 * view is not, so a view a later build saved — a kind shipped since, a definition of a newer version — never refuses the whole
 * answer to a tab left open across a deploy. The client reads each one on its own (`SavedViewDefinition`, the built kinds) and
 * keeps what it cannot read out of its writes.
 */
const ViewChoiceReceived = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({ kind: /* @__PURE__ */ Type.String() }),
  /* @__PURE__ */ Type.Object({ viewId: Uuid }),
]);
export const SavedViewReceived = /* @__PURE__ */ Type.Object({
  ...SavedView.properties,
  kind: /* @__PURE__ */ Type.String(),
  definition: /* @__PURE__ */ Type.Unknown(),
});
export type SavedViewReceived = Static<typeof SavedViewReceived>;
export const ProjectViewsReceived = /* @__PURE__ */ Type.Object({
  views: /* @__PURE__ */ Type.Array(SavedViewReceived),
  defaults: /* @__PURE__ */ Type.Object({
    project: /* @__PURE__ */ Type.Union([ViewChoiceReceived, /* @__PURE__ */ Type.Null()]),
    mine: /* @__PURE__ */ Type.Union([ViewChoiceReceived, /* @__PURE__ */ Type.Null()]),
  }),
});
export type ProjectViewsReceived = Static<typeof ProjectViewsReceived>;

/**
 * `POST …/views` — a new view, last in its part. `id` is a UUIDv7 the client made: the same request again answers the view it
 * made (`200`), and an undone delete makes it again under that id.
 */
export const CreateSavedViewRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  name: SavedViewName,
  kind: ProjectViewKind,
  visibility: SavedViewVisibility,
  definition: SavedViewDefinition,
});
export type CreateSavedViewRequest = Static<typeof CreateSavedViewRequest>;

/**
 * `PATCH …/views/:viewId` — a rename, or the view saved again; at least one of `name`, `kind` and `definition`.
 * `expectedUpdatedAt` is the `updatedAt` the change was made against: another change since is `409 SAVED_VIEW_CHANGED`.
 */
export const UpdateSavedViewRequest = /* @__PURE__ */ FromClient(
  {
    name: /* @__PURE__ */ Type.Optional(SavedViewName),
    kind: /* @__PURE__ */ Type.Optional(ProjectViewKind),
    definition: /* @__PURE__ */ Type.Optional(SavedViewDefinition),
    expectedUpdatedAt: /* @__PURE__ */ Type.Optional(Timestamp),
  },
  { minProperties: 1 },
);
export type UpdateSavedViewRequest = Static<typeof UpdateSavedViewRequest>;

/** `POST …/views/:viewId/duplicate` — a personal copy under the name the client gives it, in the person's language. */
export const DuplicateSavedViewRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  name: SavedViewName,
});
export type DuplicateSavedViewRequest = Static<typeof DuplicateSavedViewRequest>;

/**
 * `PUT …/views/order` — every view of one part in its new order: the shared views (the lead's or an admin's), or the caller's
 * personal ones. A list that is not exactly the part as it stands is `409 SAVED_VIEW_CHANGED`.
 */
export const ReorderSavedViewsRequest = /* @__PURE__ */ FromClient({
  visibility: SavedViewVisibility,
  ids: /* @__PURE__ */ Type.Array(Uuid, {
    maxItems: Math.max(SHARED_VIEWS_PER_PROJECT_MAX, PERSONAL_VIEWS_PER_PERSON_MAX),
    uniqueItems: true,
  }),
});
export type ReorderSavedViewsRequest = Static<typeof ReorderSavedViewsRequest>;

/** Whose default a change sets: the caller's own, or the project's. */
export const ViewDefaultScope = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('me'),
  /* @__PURE__ */ Type.Literal('project'),
]);
export type ViewDefaultScope = Static<typeof ViewDefaultScope>;

/** `PUT …/views/default` — a standard view, a saved view, or neither (the default cleared). */
export const PutViewDefaultRequest = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ scope: ViewDefaultScope, kind: ProjectViewKind }),
  /* @__PURE__ */ FromClient({ scope: ViewDefaultScope, viewId: Uuid }),
  /* @__PURE__ */ FromClient({ scope: ViewDefaultScope }),
]);
export type PutViewDefaultRequest = Static<typeof PutViewDefaultRequest>;
