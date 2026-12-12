/**
 * References to work items and their backlinks (D-391). A chat message, an item's description or a comment names an item by its
 * id (`[WEB-12](purlay:item/<id>)`, `@purlay/markdown`'s `item-references.ts`); a reader's client asks projects what each id
 * is for that reader (`GET …/work-item-references`), and an item's "Mentioned in" asks projects for its descriptions and
 * comments and chat for its messages, each answering only what the reader may see.
 */
import { Type, type Static } from '@sinclair/typebox';
import { PAGE_LIMIT } from './api';
import { FromClient, Timestamp, User, Uuid } from './models';
import { StatusGlyph, StatusTone, WorkItemState } from './projects';

const Day = /* @__PURE__ */ Type.String({ format: 'date' });

/** The most items one text may refer to (a message, a description or a comment): past it the write is `400` on its words. */
export const ITEM_REFERENCES_PER_TEXT_MAX = 20;

/** The most ids one resolve may ask: a page of messages holds at most fifty references a screen draws at once. */
export const ITEM_REFERENCES_RESOLVE_MAX = 100;

/** The most items a picker's search answers. */
export const ITEM_REFERENCE_CANDIDATES_MAX = 8;

/** The longest search a picker sends. */
export const ITEM_REFERENCE_QUERY_MAX = 100;

/**
 * The fewest characters a picker's words are searched in titles by: fewer have no trigram to find them by, so a title search
 * would read every item of the workspace on each keystroke; shorter words find an item by its key alone.
 */
export const ITEM_REFERENCE_TITLE_QUERY_MIN = 3;

const UUID_TEXT = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * `GET /api/workspaces/:workspaceId/work-item-references?ids=a,b` — the items of these ids, comma separated, at most
 * `ITEM_REFERENCES_RESOLVE_MAX`.
 */
export const ReferencedItemsQuery = /* @__PURE__ */ FromClient({
  ids: /* @__PURE__ */ Type.String({
    pattern: `^${UUID_TEXT}(,${UUID_TEXT}){0,${String(ITEM_REFERENCES_RESOLVE_MAX - 1)}}$`,
  }),
});
export type ReferencedItemsQuery = Static<typeof ReferencedItemsQuery>;

/**
 * An item as a reference chip and its hover card draw it, for one reader: its key (`null` in no project), title, state, its
 * status's name, tone and glyph (the Board's mark: dashed, half, three quarters, check; `null` with no status, when `state`
 * alone says open or done), its assignee, due day, and its project, with whether that is archived.
 */
export const ReferencedItem = /* @__PURE__ */ Type.Object({
  id: Uuid,
  key: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  title: /* @__PURE__ */ Type.String(),
  state: WorkItemState,
  statusName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  statusTone: /* @__PURE__ */ Type.Union([StatusTone, /* @__PURE__ */ Type.Null()]),
  statusGlyph: /* @__PURE__ */ Type.Union([StatusGlyph, /* @__PURE__ */ Type.Null()]),
  assigneeId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  dueOn: /* @__PURE__ */ Type.Union([Day, /* @__PURE__ */ Type.Null()]),
  projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  projectName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  archived: /* @__PURE__ */ Type.Boolean(),
});
export type ReferencedItem = Static<typeof ReferencedItem>;

/**
 * The items of the ids asked that the reader may see now. An id that is absent is one the reader may not see, of another
 * workspace, deleted or never an item: one answer for all, so the reader cannot tell them apart.
 */
export const ReferencedItems = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(ReferencedItem),
});
export type ReferencedItems = Static<typeof ReferencedItems>;

/** `GET /api/workspaces/:workspaceId/work-item-reference-candidates?q=` — what a picker offers for the words typed. */
export const ReferenceCandidatesQuery = /* @__PURE__ */ FromClient({
  q: /* @__PURE__ */ Type.String({ maxLength: ITEM_REFERENCE_QUERY_MAX }),
});
export type ReferenceCandidatesQuery = Static<typeof ReferenceCandidatesQuery>;

/** Where in projects an item is referred to: another item's description, or a comment on an item. */
export const ItemMentionSource = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal('description'),
  /* @__PURE__ */ Type.Literal('comment'),
]);
export type ItemMentionSource = Static<typeof ItemMentionSource>;

/** The longest excerpt of a "Mentioned in" row, in characters, before the ellipses of a cut. */
export const ITEM_MENTION_EXCERPT_MAX = 160;

/**
 * One line of an item's "Mentioned in" from projects: the item whose description or comment refers, who wrote it and when, and
 * `excerpt`, one line of plain text around the reference: the stored words with every reference shown as the label its author
 * typed, never an item's title (D-395).
 */
export const ItemMention = /* @__PURE__ */ Type.Object({
  source: ItemMentionSource,
  item: /* @__PURE__ */ Type.Object({
    id: Uuid,
    key: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
    title: /* @__PURE__ */ Type.String(),
  }),
  commentId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  referencedBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  referencedAt: Timestamp,
  excerpt: /* @__PURE__ */ Type.String(),
});
export type ItemMention = Static<typeof ItemMention>;

export const ItemMentionPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(ItemMention),
  nextCursor: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
});
export type ItemMentionPage = Static<typeof ItemMentionPage>;

const PageLimit = /* @__PURE__ */ Type.Optional(
  /* @__PURE__ */ Type.Integer({
    minimum: 1,
    maximum: PAGE_LIMIT.max,
    default: PAGE_LIMIT.default,
  }),
);

/** `GET /api/workspaces/:workspaceId/work-items/:itemId/mentions` — newest first; `cursor` is the last page's `nextCursor`. */
export const ItemMentionQuery = /* @__PURE__ */ FromClient({
  cursor: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.String({ minLength: 1, maxLength: 200 }),
  ),
  limit: PageLimit,
});
export type ItemMentionQuery = Static<typeof ItemMentionQuery>;

/**
 * `GET /api/workspaces/:workspaceId/record-mentions?module=projects&type=work_item&id=` — the messages that refer to a record of
 * another module, newest first; `before` is the last page's `nextCursor`.
 */
export const MessageMentionQuery = /* @__PURE__ */ FromClient({
  module: /* @__PURE__ */ Type.String({ pattern: '^[a-z][a-z0-9-]{0,31}$' }),
  type: /* @__PURE__ */ Type.String({ pattern: '^[a-z][a-z0-9_]{0,31}$' }),
  id: Uuid,
  before: /* @__PURE__ */ Type.Optional(Uuid),
  limit: PageLimit,
});
export type MessageMentionQuery = Static<typeof MessageMentionQuery>;

/**
 * One message that refers to the record, as the reader may see it: where, who, when, and its words as stored, which a client
 * reads into a line as it does every list of messages (D-101: one reading of a body, the client's).
 */
export const MessageMention = /* @__PURE__ */ Type.Object({
  messageId: Uuid,
  parentId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  channelId: Uuid,
  channelName: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String(),
    /* @__PURE__ */ Type.Null(),
  ]),
  sender: /* @__PURE__ */ Type.Union([User, /* @__PURE__ */ Type.Null()]),
  sentAt: Timestamp,
  content: /* @__PURE__ */ Type.String(),
});
export type MessageMention = Static<typeof MessageMention>;

export const MessageMentionPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(MessageMention),
  nextCursor: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
});
export type MessageMentionPage = Static<typeof MessageMentionPage>;
