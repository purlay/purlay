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
import { STATUSES_PER_PROJECT_MAX, TYPES_PER_PROJECT_MAX, WorkItemPriority } from './projects';
import type { TreeGrouping, TreeSort } from './projects-tree';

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

/** How a saved view groups a List; none is the stage tree. */
export const SAVED_VIEW_GROUPS = [
  'status',
  'assignee',
  'stage',
] as const satisfies readonly TreeGrouping[];
/** How a saved view sorts; `remaining` sorts by nothing the product sets yet and is not offered (QC m3e M3). */
export const SAVED_VIEW_SORTS = [
  'manual',
  'due',
  'priority',
  'start',
  'title',
  'created',
] as const satisfies readonly TreeSort[];

/**
 * How much air a saved Board view gives its cards (D-394): compact (one line of title), comfortable (the default, two lines) or
 * spacious (two larger lines and what the card is in). Additive and optional, so a view saved before it reads as comfortable.
 */
export const SAVED_VIEW_DENSITIES = ['compact', 'comfortable', 'spacious'] as const;
export type SavedViewDensity = (typeof SAVED_VIEW_DENSITIES)[number];

const Day = /* @__PURE__ */ Type.String({ format: 'date' });

/** A due-day clause, as More filters keeps it (`DueClause`). */
const SavedDue = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ kind: /* @__PURE__ */ Type.Literal('before'), day: Day }),
  /* @__PURE__ */ FromClient({
    kind: /* @__PURE__ */ Type.Literal('between'),
    from: Day,
    to: Day,
  }),
  /* @__PURE__ */ FromClient({ kind: /* @__PURE__ */ Type.Literal('none') }),
]);

/** The filter a view keeps, clause for clause More filters' (`ItemFilter`); `null` among the assignees is nobody. */
const SavedFilter = /* @__PURE__ */ FromClient({
  statuses: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(Uuid, { maxItems: STATUSES_PER_PROJECT_MAX, uniqueItems: true }),
  ),
  assignees: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]), {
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
  due: /* @__PURE__ */ Type.Optional(SavedDue),
  hideFinished: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
  /** Only the items that wait on open work (plan G2.6): additive, so a view saved before it reads as it did. */
  blocked: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Boolean()),
});

/** A field a view hides, by the key the web gives its column or card field. */
const FieldKey = /* @__PURE__ */ Type.String({ pattern: '^[a-z][A-Za-z]{0,31}$' });

/**
 * What a saved view holds besides its name and type, version 1: the quick filter (`only`), More filters, the grouping, the sort,
 * the fields it hides and its cards' density. A clause left out is the view type's default. Nothing else is taken (`additionalProperties: false`).
 */
export const SavedViewDefinition = /* @__PURE__ */ FromClient({
  v: /* @__PURE__ */ Type.Literal(1),
  only: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Literal('mine'),
      /* @__PURE__ */ Type.Literal('overdue'),
    ]),
  ),
  filter: /* @__PURE__ */ Type.Optional(SavedFilter),
  group: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union(
      SAVED_VIEW_GROUPS.map((group) => /* @__PURE__ */ Type.Literal(group)),
    ),
  ),
  sort: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union(SAVED_VIEW_SORTS.map((sort) => /* @__PURE__ */ Type.Literal(sort))),
  ),
  fields: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ FromClient({
      hidden: /* @__PURE__ */ Type.Array(FieldKey, {
        maxItems: SAVED_VIEW_HIDDEN_FIELDS_MAX,
        uniqueItems: true,
      }),
    }),
  ),
  density: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union(
      SAVED_VIEW_DENSITIES.map((density) => /* @__PURE__ */ Type.Literal(density)),
    ),
  ),
});
export type SavedViewDefinition = Static<typeof SavedViewDefinition>;

/** The size a definition is held to: the octets of its compact JSON. */
export const savedViewDefinitionBytes = (definition: SavedViewDefinition): number =>
  new TextEncoder().encode(JSON.stringify(definition)).length;

const SavedViewName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: SAVED_VIEW_NAME_MAX,
  format: 'name',
});

/** A space or an invisible format character (a zero-width space, a soft hyphen, a joiner, a byte order mark): one character. */
const NAME_EDGE = /^[\s\p{Cf}]$/u;

/**
 * A saved view's name as it is kept: its edges trimmed of space and of the invisible format characters a name may hold
 * inside, so "List" with a trailing zero-width space is kept as "List". What is inside stays as written, an emoji's joiner too.
 * Walked from each end by code point rather than matched by `[…]+$`, which retries from every space of an inner run and so
 * takes time in the square of a name's length before the length is checked.
 */
export const savedViewName = (name: string): string => {
  let start = 0;
  while (start < name.length) {
    const character = String.fromCodePoint(name.codePointAt(start) ?? 0);
    if (!NAME_EDGE.test(character)) break;
    start += character.length;
  }
  let end = name.length;
  while (end > start) {
    // The character that ends at `end`: a surrogate pair's two code units, or one.
    const width =
      end - 2 >= start && name.codePointAt(end - 2) !== name.charCodeAt(end - 2) ? 2 : 1;
    if (!NAME_EDGE.test(name.slice(end - width, end))) break;
    end -= width;
  }
  return name.slice(start, end);
};

/**
 * The one folding names are compared by, the same in every language, so the database's unique index and the API agree and
 * "Istanbul" never meets "istanbul" as a 500: the invisible format characters dropped wherever they are (so "Ek\u200Bip" is
 * "Ekip" and "List\u200B" a standard view's name), the edges trimmed and inner runs of space made one, the Turkish dotted and
 * dotless i and the capital I made `i` after NFKC (so a decomposed İ is caught too) and before lower case, which a locale's own
 * folding would do differently.
 */
export const savedViewNameKey = (name: string): string =>
  name
    .replace(/\p{Cf}/gu, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .normalize('NFKC')
    .replace(/[İIı]/gu, 'i')
    .toLowerCase();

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
