/**
 * A project's own fields (D-457): typed fields a project defines, the options of its select and multi-select fields, and what a
 * value of each kind may be. The database holds the same bounds (`projects/0031`); this is where the API reads them at the
 * boundary and a client reads them to say why before it sends.
 *
 * - **A kind is fixed** when the field is made: a value of one kind means nothing in another.
 * - **A field and its options are the project's lead's**, or an owner's or an admin's; a value is set by whoever may change the
 *   item, given on the item's change.
 * - **No value is no row**: `null` clears a field, `false` a checkbox and `[]` a multi-select; an empty string is refused.
 */
import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { FORBIDDEN_IN_NAME } from './formats';
import { FromClient, Uuid } from './models';
import { StatusTone } from './projects-tones';

/**
 * A field's id as text a pattern holds, as the `uuid` format reads it (lower case, PostgreSQL's text form): what an item's values
 * are keyed by, and what a saved view's field reference (`f:` and the id) names. A pattern, not the format, as a record's keys and
 * a reference's text take one.
 */
export const FIELD_ID_TEXT = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** The kinds a field is of, fixed when it is made (D-457 point 2). */
export const FIELD_KINDS = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'person',
  'checkbox',
  'url',
  'email',
] as const;
export const FieldKind = /* @__PURE__ */ Type.Union(
  FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
);
export type FieldKind = Static<typeof FieldKind>;

/** The kinds whose value is options of the field's own: their ticks are rows of their own (`work_item_field_choices`). */
export const OPTION_FIELD_KINDS = ['select', 'multi_select'] as const;
export type OptionFieldKind = (typeof OPTION_FIELD_KINDS)[number];
/** The kinds with neither options nor a number's look. */
export const PLAIN_FIELD_KINDS = ['text', 'date', 'person', 'checkbox', 'url', 'email'] as const;

/** Whether a kind's value is options of its field. */
export const isOptionFieldKind = (kind: FieldKind): kind is OptionFieldKind =>
  kind === 'select' || kind === 'multi_select';

/**
 * The most fields a project holds (D-457 point 3): the snapshot carries every value of every item, and a full project whose
 * texts are of about forty characters stays within its gzipped ceiling at eight (every text at its longest does not); loading
 * only the fields a view shows comes later and raises it. Eight also fit a saved
 * view's `SAVED_VIEW_COLUMNS_MAX` (32) beside the List's eleven columns. `409 FIELDS_LIMIT` past it, counted under the
 * project's row.
 */
export const FIELDS_PER_PROJECT_MAX = 8;
/** The most options a select or multi-select field holds; a multi-select item may tick every one. */
export const FIELD_OPTIONS_MAX = 50;
/** The longest name of a field or an option, in characters: a column's head, a chip's words. */
export const FIELD_NAME_MAX = 40;
/**
 * The longest name key the tables hold: NFKC spells some characters out, so a name of `FIELD_NAME_MAX` characters may fold to more
 * (`savedViewNameKey`, the one folding of a project's names); such a name is refused `400` on `name`.
 */
export const FIELD_NAME_KEY_MAX = 160;
/**
 * The longest text value: one line, as long as an item's title may be (`WORK_ITEM_TITLE_MAX`); long writing is the description.
 * Its own number, which the table's CHECK holds (`projects/0031`): a title's bound changing does not change stored values.
 */
export const FIELD_TEXT_MAX = 200;
/** The longest address a URL field holds: every value of a project is in its snapshot. */
export const FIELD_URL_MAX = 500;
/** The longest e-mail address, RFC 5321's bound. */
export const FIELD_EMAIL_MAX = 254;
/**
 * The largest number a field holds, either way: eleven digits before the point and four after (`NUMERIC(15,4)`), fifteen
 * significant digits, which every JSON number carries back as it was sent.
 */
export const FIELD_NUMBER_MAX = 99_999_999_999.9999;
/** The most decimals a number holds, and a number field shows. */
export const FIELD_NUMBER_DECIMALS_MAX = 4;

/** How a number field shows its values: as they are, as a percentage (45 is 45 %), or as an amount of one currency. */
export const NUMBER_STYLES = ['plain', 'percent', 'currency'] as const;
export type NumberStyle = (typeof NUMBER_STYLES)[number];

const Decimals = /* @__PURE__ */ Type.Integer({ minimum: 0, maximum: FIELD_NUMBER_DECIMALS_MAX });
/** An ISO 4217 code, three capital letters (`TRY`, `EUR`, `USD`). */
const CurrencyCode = /* @__PURE__ */ Type.String({ pattern: '^[A-Z]{3}$' });

/** A number field's look, by its style: only a currency names one. */
export const FieldNumberFormat = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({ style: /* @__PURE__ */ Type.Literal('plain'), decimals: Decimals }),
  /* @__PURE__ */ Type.Object({
    style: /* @__PURE__ */ Type.Literal('percent'),
    decimals: Decimals,
  }),
  /* @__PURE__ */ Type.Object({
    style: /* @__PURE__ */ Type.Literal('currency'),
    currency: CurrencyCode,
    decimals: Decimals,
  }),
]);
export type FieldNumberFormat = Static<typeof FieldNumberFormat>;

/** A number field's look as a client gives it: nothing else is taken. */
const FieldNumberFormatInput = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ style: /* @__PURE__ */ Type.Literal('plain'), decimals: Decimals }),
  /* @__PURE__ */ FromClient({
    style: /* @__PURE__ */ Type.Literal('percent'),
    decimals: Decimals,
  }),
  /* @__PURE__ */ FromClient({
    style: /* @__PURE__ */ Type.Literal('currency'),
    currency: CurrencyCode,
    decimals: Decimals,
  }),
]);

/** A field's or an option's name: one line a person reads, as a label's is. */
export const FieldName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: FIELD_NAME_MAX,
  format: 'name',
});

/** One option of a select or multi-select field, in a tone of the eight a status has. */
export const ProjectFieldOption = /* @__PURE__ */ Type.Object({
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
  tone: StatusTone,
});
export type ProjectFieldOption = Static<typeof ProjectFieldOption>;

const FieldBase = {
  id: Uuid,
  name: /* @__PURE__ */ Type.String(),
} as const;

/**
 * One of a project's fields, in the project's order: a number carries its look, a select or multi-select its options in their
 * order; no other kind carries either.
 */
export const ProjectField = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({
    ...FieldBase,
    kind: /* @__PURE__ */ Type.Literal('number'),
    number: FieldNumberFormat,
  }),
  /* @__PURE__ */ Type.Object({
    ...FieldBase,
    kind: /* @__PURE__ */ Type.Union(
      OPTION_FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
    ),
    options: /* @__PURE__ */ Type.Array(ProjectFieldOption, { maxItems: FIELD_OPTIONS_MAX }),
  }),
  /* @__PURE__ */ Type.Object({
    ...FieldBase,
    kind: /* @__PURE__ */ Type.Union(
      PLAIN_FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
    ),
  }),
]);
export type ProjectField = Static<typeof ProjectField>;

/** An option as a field is made with it, or as one is added: `id` a UUIDv7 the client made; `tone` `neutral` when not given. */
export const CreateFieldOptionRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  name: FieldName,
  tone: /* @__PURE__ */ Type.Optional(StatusTone),
});
export type CreateFieldOptionRequest = Static<typeof CreateFieldOptionRequest>;

/**
 * `POST /api/workspaces/:workspaceId/projects/:projectId/fields` — a field, last in the project's order: `id` a UUIDv7 the client
 * made, so a repeated make answers the field it made. A number is made with its look; a select or multi-select may be made with
 * its first options. `201` with the `ProjectField`.
 */
export const CreateProjectFieldRequest = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({
    id: Uuid,
    name: FieldName,
    kind: /* @__PURE__ */ Type.Literal('number'),
    number: FieldNumberFormatInput,
  }),
  /* @__PURE__ */ FromClient({
    id: Uuid,
    name: FieldName,
    kind: /* @__PURE__ */ Type.Union(
      OPTION_FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
    ),
    options: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Array(CreateFieldOptionRequest, { maxItems: FIELD_OPTIONS_MAX }),
    ),
  }),
  /* @__PURE__ */ FromClient({
    id: Uuid,
    name: FieldName,
    kind: /* @__PURE__ */ Type.Union(
      PLAIN_FIELD_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
    ),
  }),
]);
export type CreateProjectFieldRequest = Static<typeof CreateProjectFieldRequest>;

/** `PATCH …/fields/:fieldId` — a rename, a number field's new look, or both. A kind never changes. */
export const UpdateProjectFieldRequest = /* @__PURE__ */ FromClient(
  {
    name: /* @__PURE__ */ Type.Optional(FieldName),
    number: /* @__PURE__ */ Type.Optional(FieldNumberFormatInput),
  },
  { minProperties: 1 },
);
export type UpdateProjectFieldRequest = Static<typeof UpdateProjectFieldRequest>;

/** `PUT …/fields/order` — every field of the project, each once, in its new order. */
export const ReorderProjectFieldsRequest = /* @__PURE__ */ FromClient({
  ids: /* @__PURE__ */ Type.Array(Uuid, { maxItems: FIELDS_PER_PROJECT_MAX, uniqueItems: true }),
});
export type ReorderProjectFieldsRequest = Static<typeof ReorderProjectFieldsRequest>;

/** A project's fields in its order: what a reorder answers. */
export const ProjectFields = /* @__PURE__ */ Type.Object({
  projectId: Uuid,
  fields: /* @__PURE__ */ Type.Array(ProjectField, { maxItems: FIELDS_PER_PROJECT_MAX }),
});
export type ProjectFields = Static<typeof ProjectFields>;

/** `PATCH …/fields/:fieldId/options/:optionId` — a rename, a new tone, or both. */
export const UpdateFieldOptionRequest = /* @__PURE__ */ FromClient(
  {
    name: /* @__PURE__ */ Type.Optional(FieldName),
    tone: /* @__PURE__ */ Type.Optional(StatusTone),
  },
  { minProperties: 1 },
);
export type UpdateFieldOptionRequest = Static<typeof UpdateFieldOptionRequest>;

/** `PUT …/fields/:fieldId/options/order` — every option of the field, each once, in its new order. */
export const ReorderFieldOptionsRequest = /* @__PURE__ */ FromClient({
  ids: /* @__PURE__ */ Type.Array(Uuid, { maxItems: FIELD_OPTIONS_MAX, uniqueItems: true }),
});
export type ReorderFieldOptionsRequest = Static<typeof ReorderFieldOptionsRequest>;

/**
 * A value as a client gives it, by its field's kind: a string for a text, a URL, an e-mail, a day (`YYYY-MM-DD`), a select's
 * option id or a person's id; a number; a checkbox's tick; a multi-select's option ids in order. `null` clears any field. Which of
 * these a field takes is its kind's (`fieldValueFits`), checked at the boundary against the field as it stands.
 */
export const FieldValueInput = /* @__PURE__ */ Type.Union([
  // The longest string of any kind, in the UTF-16 units a schema check counts: at most two to a character. Each kind's own
  // bound, in characters, is `fieldValueFits`'s.
  /* @__PURE__ */ Type.String({ maxLength: FIELD_URL_MAX * 2 }),
  /* @__PURE__ */ Type.Number(),
  /* @__PURE__ */ Type.Boolean(),
  /* @__PURE__ */ Type.Array(Uuid, { maxItems: FIELD_OPTIONS_MAX, uniqueItems: true }),
  /* @__PURE__ */ Type.Null(),
]);
export type FieldValueInput = Static<typeof FieldValueInput>;

/**
 * A value as the API answers it for one item, by its field's kind: a string (text, URL, e-mail, day, a select's option id, a
 * person's id), a number, `true` for a ticked checkbox, a multi-select's option ids in order. A field with no value is absent.
 */
export const FieldValue = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.String(),
  /* @__PURE__ */ Type.Number(),
  /* @__PURE__ */ Type.Literal(true),
  /* @__PURE__ */ Type.Array(Uuid, { maxItems: FIELD_OPTIONS_MAX }),
]);
export type FieldValue = Static<typeof FieldValue>;

/**
 * A value as a project's snapshot carries it (D-457 point 7), compact: a select's option by its place among its field's options
 * (a bare integer, so a reader decodes a value by its field's kind, never by its shape), a multi-select's by theirs; a person by
 * id, a day as text, a tick as `true`; text and numbers as they are.
 */
export const SnapshotFieldValue = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.String(),
  /* @__PURE__ */ Type.Number(),
  /* @__PURE__ */ Type.Literal(true),
  /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.Integer({ minimum: 0 }), {
    maxItems: FIELD_OPTIONS_MAX,
  }),
]);
export type SnapshotFieldValue = Static<typeof SnapshotFieldValue>;

/** An address a person will open from a URL field: `http` or `https`, with a host, and no white space. */
const WEB_ADDRESS = '^[Hh][Tt][Tt][Pp][Ss]?://[^\\s/?#]+\\S*$';

/** What a value of each kind is, its emptiness aside (`null`, `false`, `[]` clear and are not checked here). */
const VALUE_OF: Readonly<Record<FieldKind, TSchema>> = {
  text: /* @__PURE__ */ Type.String({ minLength: 1, format: 'name' }),
  number: /* @__PURE__ */ Type.Number({ minimum: -FIELD_NUMBER_MAX, maximum: FIELD_NUMBER_MAX }),
  date: /* @__PURE__ */ Type.String({ format: 'date' }),
  select: Uuid,
  multi_select: /* @__PURE__ */ Type.Array(Uuid, {
    minItems: 1,
    maxItems: FIELD_OPTIONS_MAX,
    uniqueItems: true,
  }),
  person: Uuid,
  checkbox: /* @__PURE__ */ Type.Literal(true),
  // Their `maxLength` is in UTF-16 units, at most two to a character, so it refuses no value within its bound: it stops a
  // long paste before the patterns are run over it.
  url: /* @__PURE__ */ Type.String({
    maxLength: FIELD_URL_MAX * 2,
    format: 'link',
    pattern: WEB_ADDRESS,
  }),
  email: /* @__PURE__ */ Type.String({ maxLength: FIELD_EMAIL_MAX * 2, format: 'email' }),
};

/**
 * The longest string of each kind that has a length, in characters (code points), as the table's `char_length` counts it: a
 * schema's `maxLength` would count UTF-16 units, two for an emoji.
 */
const LENGTH_OF: Readonly<Partial<Record<FieldKind, number>>> = {
  text: FIELD_TEXT_MAX,
  url: FIELD_URL_MAX,
  email: FIELD_EMAIL_MAX,
};

/** Whether a value clears its field: `null` any, `false` a checkbox, `[]` a multi-select. */
export const clearsField = (kind: FieldKind, value: FieldValueInput): boolean =>
  value === null ||
  (kind === 'checkbox' && value === false) ||
  (kind === 'multi_select' && Array.isArray(value) && value.length === 0);

/**
 * Whether a value that does not clear its field is one of its kind: a text one line of 1 to `FIELD_TEXT_MAX` characters; a number
 * within `FIELD_NUMBER_MAX` either way with at most four decimals; a day that exists; an option's or a person's id; a
 * multi-select's ids, each once; a tick; an `http` or `https` address; an e-mail address. Whether the option is the field's is
 * read against the field's options at the write, and the database's keys hold it too; whether the person may be given the item
 * is the API's alone to check (as for an assignee): the table holds an account, not a membership.
 */
export const fieldValueFits = (kind: FieldKind, value: FieldValueInput): boolean => {
  if (!Value.Check(VALUE_OF[kind], value)) return false;
  // The address rule asks for an @ and a dot and lets by a NUL, which PostgreSQL cannot store: an address is one line, as a name is.
  if (kind === 'email' && typeof value === 'string' && FORBIDDEN_IN_NAME.test(value)) return false;
  const max = LENGTH_OF[kind];
  // A text is kept with its edges trimmed, so it is counted so.
  if (max !== undefined && typeof value === 'string')
    return Array.from(kind === 'text' ? value.trim() : value).length <= max;
  // Four decimals at most: the column keeps four, and a fifth would come back changed.
  return typeof value !== 'number' || Number(value.toFixed(FIELD_NUMBER_DECIMALS_MAX)) === value;
};
