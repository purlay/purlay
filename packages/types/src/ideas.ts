/**
 * Fikirler, a place of Projects (D-450): the ideas and bugs a workspace captures, the decisions made on them and the work they
 * became. This is the contract alone, ahead of its tables, its routes and its screens: the names, the shapes and the pure rules
 * (the key, the score, the stage, the day a Sonra returns, who decides) that the server and the web must read one way.
 *
 * What a person set is stored (`IdeaStatus`, the score, the decision); what is shown after a Yap (`IdeaStage`) is derived from
 * the linked work and never stored. The shapes are built so that what the database refuses is not spellable here: a Sonra has
 * its day of return, a Sonra and a Hayır have their reason, only a bug has a bug's fields, a message is named when and only when
 * the source is chat, a score is whole or absent, an idea is merged when and only when it names the one it went into.
 *
 * The endpoint table (`endpoints.ts`) gains a row for each route in the change that registers it: the table is held to the
 * routes the server has, and to `API.md`, by `endpoints.test.ts`. The notification kinds likewise join
 * `PROJECTS_NOTIFICATION_KINDS` with the web notices and the writers they need (`registry.test.tsx` holds the two lists equal).
 */
import { Type, type Static, type TObject, type TProperties } from '@sinclair/typebox';
import { PAGE_LIMIT } from './api';
import { FromClient, Timestamp, Uuid, type UserRole } from './models';
import { WorkItem, WorkItemState, type WorkItemPriority } from './projects';
import { dayInZone } from './time-zone';

/** The longest title, in characters (code points, as the table's `char_length` counts): one line in a row. */
export const IDEA_TITLE_MAX = 200;
/** The longest note, as an item's body and a note under an idea are, in characters. */
export const IDEA_NOTE_MAX = 10_000;
/** A bug's environment, one line. */
export const IDEA_ENVIRONMENT_MAX = 200;
/** The most steps of a bug: a list a person can follow. */
export const IDEA_STEPS_MAX = 20;
/** One step, in characters: the table bounds the list's length and this bounds each of its lines. */
export const IDEA_STEP_MAX = 500;
/** What a bug expected and what it did, each in characters. */
export const IDEA_OUTCOME_MAX = 1000;
/** The reason of a decision, in characters: a few sentences, as an override's is (`OVERRIDE_REASON_MAX`). */
export const IDEA_REASON_MAX = 500;
/** The ideas "similar" offers beside a title being typed: the closest three. */
export const IDEA_SIMILAR_MAX = 3;
/** The words of a title "similar" matches on: the first eight, so a long title is a bounded query. */
export const IDEA_SIMILAR_WORDS_MAX = 8;
/** The shortest word "similar" matches on, in characters: shorter ones ("ve", "bu", "de") are in every title. */
export const IDEA_SIMILAR_WORD_MIN = 3;
/** The most sub-items an epic made from an idea is given at once (D-450 §11): more are added in the project. */
export const IDEA_CONVERT_CHILDREN_MAX = 20;
/**
 * The most ideas a workspace holds (D-450 §3), as `WORK_ITEMS_PER_WORKSPACE_MAX` bounds its items: a capture past it is `409
 * IDEAS_LIMIT`, and room comes back by deleting an idea. Every list, the rail and "similar" read the workspace's ideas whole
 * (a sort over the view), so the count is what their cost is held to (`ideas-volume.integration.test.ts`).
 */
export const IDEAS_PER_WORKSPACE_MAX = 10_000;
/** The largest number an idea has: nine digits, as an item's (`WORK_ITEM_KEY_PATTERN`). */
const IDEA_NUMBER_MAX = 999_999_999;
/** The key the contract and the web read: `F-59`. Never `F-0`, never a leading zero, upper case only. */
export const IDEA_KEY_PATTERN = '^F-[1-9][0-9]{0,8}$';

/** An idea or a bug. */
export const IDEA_KINDS = ['idea', 'bug'] as const;
export const IdeaKind = /* @__PURE__ */ Type.Union(
  IDEA_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
);
export type IdeaKind = Static<typeof IdeaKind>;

/** A bug's severity, lowest first. Unset (the default, "Belirtilmedi") is `null`, not a value of its own. */
export const IDEA_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const IdeaSeverity = /* @__PURE__ */ Type.Union(
  IDEA_SEVERITIES.map((severity) => /* @__PURE__ */ Type.Literal(severity)),
);
export type IdeaSeverity = Static<typeof IdeaSeverity>;

/** Where an idea came from, as the table's `source` holds it. */
export const IDEA_SOURCES = ['web', 'phone', 'chat', 'share', 'cli', 'agent'] as const;
export const IdeaSource = /* @__PURE__ */ Type.Union(
  IDEA_SOURCES.map((source) => /* @__PURE__ */ Type.Literal(source)),
);
export type IdeaSource = Static<typeof IdeaSource>;

/** What a person set (stored). A returned Sonra is `evaluating` again. */
export const IDEA_STATUSES = ['new', 'evaluating', 'decided', 'merged'] as const;
export const IdeaStatus = /* @__PURE__ */ Type.Union(
  IDEA_STATUSES.map((status) => /* @__PURE__ */ Type.Literal(status)),
);
export type IdeaStatus = Static<typeof IdeaStatus>;

/**
 * What a row shows (derived, never stored): `new` and `evaluating` as stored; `decided` a Yap whose work is not made yet;
 * `planned`, `progress` and `shipped` read off the work; `stopped` a Sonra or a Hayır; `merged`. "Done, awaiting release" is a
 * state of `progress` (`ideaAwaitsRelease`), not a stage of its own. Nothing reads a work's close as `stopped` in the first
 * release: that comes from GitHub's `not planned`, in the next wave.
 */
export const IDEA_STAGES = [
  'new',
  'evaluating',
  'decided',
  'planned',
  'progress',
  'shipped',
  'stopped',
  'merged',
] as const;
export const IdeaStage = /* @__PURE__ */ Type.Union(
  IDEA_STAGES.map((stage) => /* @__PURE__ */ Type.Literal(stage)),
);
export type IdeaStage = Static<typeof IdeaStage>;

/** The three steps of each of Impact, Effort and Confidence. */
export const IdeaLevel = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Literal(1),
  /* @__PURE__ */ Type.Literal(2),
  /* @__PURE__ */ Type.Literal(3),
]);
export type IdeaLevel = Static<typeof IdeaLevel>;

/** When a Sonra comes back, counted from its day: two weeks, one month or three months. There is no undated Sonra (D-450). */
export const REVISIT_INS = ['2w', '1m', '3m'] as const;
export const RevisitIn = /* @__PURE__ */ Type.Union(
  REVISIT_INS.map((revisitIn) => /* @__PURE__ */ Type.Literal(revisitIn)),
);
export type RevisitIn = Static<typeof RevisitIn>;
/** What a Sonra is given when its person says nothing. */
export const REVISIT_IN_DEFAULT: RevisitIn = '1m';

const Day = /* @__PURE__ */ Type.String({ format: 'date' });
const Count = /* @__PURE__ */ Type.Integer({ minimum: 0 });
/**
 * One shape of a union the server answers with. It refuses a field it does not name: a plain `Type.Object` accepts extras, so
 * a Hayır carrying a day of return, or an idea carrying a bug's steps, would still match and the union would hold nothing.
 */
const Variant = <T extends TProperties>(properties: T): TObject<T> =>
  Type.Object(properties, { additionalProperties: false });

/** One line a person can read as it is, counted in characters as `char_length` counts (see `projects.ts`' `ItemTitle`). */
const IdeaTitle = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: IDEA_TITLE_MAX,
  format: 'name',
});
const IdeaNoteText = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: IDEA_NOTE_MAX,
  format: 'plain-text',
});
const Environment = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: IDEA_ENVIRONMENT_MAX,
  format: 'name',
});
const Steps = /* @__PURE__ */ Type.Array(
  /* @__PURE__ */ Type.String({ minLength: 1, maxLength: IDEA_STEP_MAX, format: 'name' }),
  { minItems: 1, maxItems: IDEA_STEPS_MAX },
);
const Outcome = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: IDEA_OUTCOME_MAX,
  format: 'plain-text',
});
/** A reason says something: only spaces or a zero-width space is no reason (D-450 §6). */
const Reason = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: IDEA_REASON_MAX,
  format: 'visible-text',
});

// ── Shapes as the server answers

/** An idea's bug fields, which only a bug has: every one may be unset. */
const BugFields = {
  severity: /* @__PURE__ */ Type.Union([IdeaSeverity, /* @__PURE__ */ Type.Null()]),
  environment: /* @__PURE__ */ Type.Union([Environment, /* @__PURE__ */ Type.Null()]),
  steps: /* @__PURE__ */ Type.Union([Steps, /* @__PURE__ */ Type.Null()]),
  expected: /* @__PURE__ */ Type.Union([Outcome, /* @__PURE__ */ Type.Null()]),
  actual: /* @__PURE__ */ Type.Union([Outcome, /* @__PURE__ */ Type.Null()]),
};

/** What an idea is: a plain idea, or a bug with its fields. A bug's fields cannot be on an idea. */
export const IdeaDetail = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Variant({ kind: /* @__PURE__ */ Type.Literal('idea') }),
  /* @__PURE__ */ Variant({ kind: /* @__PURE__ */ Type.Literal('bug'), ...BugFields }),
]);
export type IdeaDetail = Static<typeof IdeaDetail>;

/** The sources that have no message to name: every source but chat. */
const SOURCES_WITHOUT_MESSAGE = [
  'web',
  'phone',
  'share',
  'cli',
  'agent',
] as const satisfies readonly IdeaSource[];

/** Where an idea came from: chat names the message (the id alone, chat owns the message) and nothing else does. */
export const IdeaOrigin = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Variant({
    source: /* @__PURE__ */ Type.Union(
      SOURCES_WITHOUT_MESSAGE.map((source) => /* @__PURE__ */ Type.Literal(source)),
    ),
  }),
  /* @__PURE__ */ Variant({ source: /* @__PURE__ */ Type.Literal('chat'), messageId: Uuid }),
]);
export type IdeaOrigin = Static<typeof IdeaOrigin>;

/** The shared score of an idea: whole, or there is none (`IdeaState`'s sibling field is `null`). */
export const IdeaScore = /* @__PURE__ */ Type.Object({
  impact: IdeaLevel,
  effort: IdeaLevel,
  confidence: IdeaLevel,
  scoredBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  scoredAt: Timestamp,
});
export type IdeaScore = Static<typeof IdeaScore>;

/** Who decided and when, which every decision carries; the person may have been erased (`ON DELETE SET NULL`). */
const Decided = {
  eventId: Uuid,
  decidedBy: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  decidedAt: Timestamp,
};

/**
 * A decision as it is stored. Yap's reason is optional; Sonra and Hayır cannot be spelled without theirs, and a Sonra cannot
 * be spelled without the day it returns on (the workspace's day, `revisitDay`). `eventId` is the history line that wrote it,
 * which a later change names as `basedOn`.
 */
export const IdeaDecision = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Variant({
    value: /* @__PURE__ */ Type.Literal('do'),
    reason: /* @__PURE__ */ Type.Union([Reason, /* @__PURE__ */ Type.Null()]),
    ...Decided,
  }),
  /* @__PURE__ */ Variant({
    value: /* @__PURE__ */ Type.Literal('later'),
    reason: Reason,
    revisitOn: Day,
    ...Decided,
  }),
  /* @__PURE__ */ Variant({
    value: /* @__PURE__ */ Type.Literal('no'),
    reason: Reason,
    ...Decided,
  }),
]);
export type IdeaDecision = Static<typeof IdeaDecision>;

/** Where an idea stands as stored: a decision only when decided, the idea it went into only when merged. */
export const IdeaState = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Variant({
    status: /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Literal('new'),
      /* @__PURE__ */ Type.Literal('evaluating'),
    ]),
  }),
  /* @__PURE__ */ Variant({
    status: /* @__PURE__ */ Type.Literal('decided'),
    decision: IdeaDecision,
  }),
  /* @__PURE__ */ Variant({ status: /* @__PURE__ */ Type.Literal('merged'), mergedIntoId: Uuid }),
]);
export type IdeaState = Static<typeof IdeaState>;

/** The state of a work item an idea became, as `ideaStage` reads it: open or done, and whether it is past its first status. */
export const IdeaWork = /* @__PURE__ */ Type.Object({
  itemId: Uuid,
  state: WorkItemState,
  /** Its status is past the project's first open one: the item is under way (a done item always is). */
  started: /* @__PURE__ */ Type.Boolean(),
  /** When it was done, `null` while it is open: work under no milestone ships on the last of these. */
  finishedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
});
export type IdeaWork = Static<typeof IdeaWork>;

/**
 * The release an idea's work goes out with: a milestone above that work, as D-450 §8 reads "target version" (there is no
 * release entity). Of several, the one still open, which holds the idea back; when all are done, the last one finished, which
 * shipped it. Its title names the release ("v0.16.0") and its finish is the day the idea shipped.
 */
export const IdeaRelease = /* @__PURE__ */ Type.Object({
  itemId: Uuid,
  title: WorkItem.properties.title,
  finishedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
});
export type IdeaRelease = Static<typeof IdeaRelease>;

/** An idea, as a list holds it and the panel opens it. Its key is `ideaKey(number)`: sent once, as the number. */
export const Idea = /* @__PURE__ */ Type.Object({
  id: Uuid,
  number: /* @__PURE__ */ Type.Integer({ minimum: 1 }),
  title: IdeaTitle,
  note: /* @__PURE__ */ Type.Union([IdeaNoteText, /* @__PURE__ */ Type.Null()]),
  detail: IdeaDetail,
  origin: IdeaOrigin,
  state: IdeaState,
  score: /* @__PURE__ */ Type.Union([IdeaScore, /* @__PURE__ */ Type.Null()]),
  authorId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  /** When it last came back from Sonra, for the "returned" mark and the rail's count. */
  returnedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  voteCount: Count,
  noteCount: Count,
  /** The caller's own vote and follow. */
  voted: /* @__PURE__ */ Type.Boolean(),
  following: /* @__PURE__ */ Type.Boolean(),
  /**
   * The work it became, its own item first (the single item, or the epic) and then the epic's sub-items in their order, and the
   * states of the milestones above that work, the two `ideaStage` reads.
   */
  works: /* @__PURE__ */ Type.Array(IdeaWork),
  milestones: /* @__PURE__ */ Type.Array(WorkItemState),
  /** The milestone its work goes out with, or `null` when no milestone is above it (or it has no work). */
  release: /* @__PURE__ */ Type.Union([IdeaRelease, /* @__PURE__ */ Type.Null()]),
});
export type Idea = Static<typeof Idea>;

/** The kinds of line an idea's history is made of (the table's `kind`). */
export const IDEA_EVENT_KINDS = [
  'captured',
  'edited',
  'scored',
  'decided',
  'decision_changed',
  'returned',
  'reconsidered',
  'merged_into',
  'merged_from',
  'converted',
  'shipped',
  'github_opened',
  'undone',
] as const;
export const IdeaEventKind = /* @__PURE__ */ Type.Union(
  IDEA_EVENT_KINDS.map((kind) => /* @__PURE__ */ Type.Literal(kind)),
);
export type IdeaEventKind = Static<typeof IdeaEventKind>;

/** One line of an idea's history, newest last. The worker's return has no actor. */
export const IdeaEvent = /* @__PURE__ */ Type.Object({
  id: Uuid,
  kind: IdeaEventKind,
  occurredAt: Timestamp,
  actorId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  from: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String({ maxLength: 40 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  to: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.String({ maxLength: 40 }),
    /* @__PURE__ */ Type.Null(),
  ]),
  reason: /* @__PURE__ */ Type.Union([Reason, /* @__PURE__ */ Type.Null()]),
  otherIdeaId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  workItemId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
});
export type IdeaEvent = Static<typeof IdeaEvent>;

/** A note under an idea, as a comment is under an item. */
export const IdeaNote = /* @__PURE__ */ Type.Object({
  id: Uuid,
  ideaId: Uuid,
  authorId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  body: IdeaNoteText,
  createdAt: Timestamp,
  editedAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
});
export type IdeaNote = Static<typeof IdeaNote>;

/** `GET /api/workspaces/:workspaceId/ideas/:idOrKey` — the idea with its notes and its history. */
export const IdeaDetailAnswer = /* @__PURE__ */ Type.Object({
  idea: Idea,
  notes: /* @__PURE__ */ Type.Array(IdeaNote),
  events: /* @__PURE__ */ Type.Array(IdeaEvent),
});
export type IdeaDetailAnswer = Static<typeof IdeaDetailAnswer>;

/** The lists: what awaits a decision, what was decided, and the path from idea to product. */
export const IDEA_VIEWS = ['awaiting', 'decided', 'lifecycle'] as const;
export const IdeaView = /* @__PURE__ */ Type.Union(
  IDEA_VIEWS.map((view) => /* @__PURE__ */ Type.Literal(view)),
);
export type IdeaView = Static<typeof IdeaView>;

/**
 * The orders a list is read in (spec §4): by score (a tie by severity), by severity, by votes, or newest first. Every order ends
 * with the newest number, so no two ideas tie and a page never repeats or skips one. An idea with no score, or a bug of no
 * severity, comes after every one that has it.
 */
export const IDEA_SORTS = ['newest', 'score', 'severity', 'votes'] as const;
export const IdeaSort = /* @__PURE__ */ Type.Union(
  IDEA_SORTS.map((sort) => /* @__PURE__ */ Type.Literal(sort)),
);
export type IdeaSort = Static<typeof IdeaSort>;

/**
 * Where a page starts, as the previous page's `nextCursor` named it: the server's order key of the last idea read and its number
 * (`<key>:<number>`). It is the server's to make and the client's only to send back, with the same view, order and filters.
 *
 * The key is at most 8 digits: the largest the server makes is 454 (a score, 90 · 5 + 4) and a vote count stays far below 10^8, while
 * three of the four orders compare it as an `int4`, so a longer one would be the database's out-of-range error (a 500) for what is
 * only a forged request. The number is at most 9 digits, inside `int4` as well.
 */
export const IDEA_CURSOR_PATTERN = '^(0|[1-9][0-9]{0,7}):[1-9][0-9]{0,8}$';
const IdeaCursor = /* @__PURE__ */ Type.String({ pattern: IDEA_CURSOR_PATTERN });

/**
 * `GET /api/workspaces/:workspaceId/ideas` — a keyset page of a view, in an order (`newest` when none is named), narrowed by
 * kind and source when they are named. The stage is derived from the work (`ideaStage`) and is narrowed by the client. `messageId`
 * asks which idea a chat message became (the message menu's "open the idea"), and `workItemId` which idea a work item came from
 * (the item panel's link back to it); each is a lookup, not a list: it takes no view, no order and no cursor.
 */
export const IdeaQuery = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({
    view: IdeaView,
    sort: /* @__PURE__ */ Type.Optional(IdeaSort),
    kind: /* @__PURE__ */ Type.Optional(IdeaKind),
    source: /* @__PURE__ */ Type.Optional(IdeaSource),
    cursor: /* @__PURE__ */ Type.Optional(IdeaCursor),
    limit: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Integer({ minimum: 1, maximum: PAGE_LIMIT.max }),
    ),
  }),
  /* @__PURE__ */ FromClient({ messageId: Uuid }),
  /* @__PURE__ */ FromClient({ workItemId: Uuid }),
]);
export type IdeaQuery = Static<typeof IdeaQuery>;

export const IdeaPage = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(Idea),
  /** Where the next page starts, or `null` at the end. */
  nextCursor: /* @__PURE__ */ Type.Union([IdeaCursor, /* @__PURE__ */ Type.Null()]),
});
export type IdeaPage = Static<typeof IdeaPage>;

/** `GET /api/workspaces/:workspaceId/ideas/summary` — what the rail counts; `0` for whoever may not decide. */
export const IdeaSummary = /* @__PURE__ */ Type.Object({ unseen: Count });
export type IdeaSummary = Static<typeof IdeaSummary>;

/**
 * `GET /api/workspaces/:workspaceId/ideas/similar?title=&except=` — the ideas awaiting a decision whose titles share words with
 * `title` (D-450 §3: no AI, only an awaiting idea is merged), those sharing the most first, at most `IDEA_SIMILAR_MAX`. `except`
 * leaves out the idea being edited, which is never similar to itself (spec S3c).
 */
export const IdeaSimilarQuery = /* @__PURE__ */ FromClient({
  title: IdeaTitle,
  except: /* @__PURE__ */ Type.Optional(Uuid),
});
export type IdeaSimilarQuery = Static<typeof IdeaSimilarQuery>;
export const IdeaSimilarAnswer = /* @__PURE__ */ Type.Object({
  data: /* @__PURE__ */ Type.Array(Idea, { maxItems: IDEA_SIMILAR_MAX }),
});
export type IdeaSimilarAnswer = Static<typeof IdeaSimilarAnswer>;

// ── Shapes as a client sends them

/**
 * A bug's fields as a client gives them: any left out is unset. Updating takes the same, where `kind` may change, and the
 * fields of the kind left are the fields it keeps.
 */
const BugFieldsInput = {
  severity: /* @__PURE__ */ Type.Optional(IdeaSeverity),
  environment: /* @__PURE__ */ Type.Optional(Environment),
  steps: /* @__PURE__ */ Type.Optional(Steps),
  expected: /* @__PURE__ */ Type.Optional(Outcome),
  actual: /* @__PURE__ */ Type.Optional(Outcome),
};
const IdeaDetailInput = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ kind: /* @__PURE__ */ Type.Literal('idea') }),
  /* @__PURE__ */ FromClient({ kind: /* @__PURE__ */ Type.Literal('bug'), ...BugFieldsInput }),
]);

/**
 * `POST /api/workspaces/:workspaceId/ideas` — the client makes the id (UUIDv7), so a repeated capture names the same row:
 * `201` made it, `200` it had been made, the same id with other content `409 IDEA_ID_REUSED`. The number is the server's.
 * A phone or a desk says so. Chat's shape, which names a message, is refused here (`400` on `source`): only chat can say whether
 * the caller may read the message, so a message becomes an idea through chat's `POST /api/messages/:messageId/idea` (D-460).
 */
export const CaptureIdeaRequest = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({
    id: Uuid,
    title: IdeaTitle,
    note: /* @__PURE__ */ Type.Optional(IdeaNoteText),
    detail: IdeaDetailInput,
    source: /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Literal('web'),
      /* @__PURE__ */ Type.Literal('phone'),
    ]),
  }),
  /* @__PURE__ */ FromClient({
    id: Uuid,
    title: IdeaTitle,
    note: /* @__PURE__ */ Type.Optional(IdeaNoteText),
    detail: IdeaDetailInput,
    source: /* @__PURE__ */ Type.Literal('chat'),
    messageId: Uuid,
  }),
]);
export type CaptureIdeaRequest = Static<typeof CaptureIdeaRequest>;
/**
 * A capture from a desk or a phone alone: the union's first shape, which the server checks a body against when it does not say
 * chat, so a refusal names the field that broke it (`title`, `note`, `source`) rather than the body as a whole.
 */
export const CaptureIdeaFromDevice = /* @__PURE__ */ CaptureIdeaRequest.anyOf[0];
export type CaptureIdeaFromDevice = Static<typeof CaptureIdeaFromDevice>;

/** `PATCH /api/workspaces/:workspaceId/ideas/:ideaId` — the author while it is new, or whoever decides. */
export const UpdateIdeaRequest = /* @__PURE__ */ FromClient(
  {
    title: /* @__PURE__ */ Type.Optional(IdeaTitle),
    note: /* @__PURE__ */ Type.Optional(
      /* @__PURE__ */ Type.Union([IdeaNoteText, /* @__PURE__ */ Type.Null()]),
    ),
    detail: /* @__PURE__ */ Type.Optional(IdeaDetailInput),
  },
  { minProperties: 1 },
);
export type UpdateIdeaRequest = Static<typeof UpdateIdeaRequest>;

/**
 * `POST /api/messages/:messageId/idea` — chat's door to Fikirler (D-460): the message the caller may read becomes an idea, new,
 * from chat, under an id the client made and with the title it chose (the message's first sentence). One message is one idea:
 * `201` made it, `200` answers the idea the message already became, whoever made it, or the one this id made before.
 */
export const IdeaFromMessageRequest = /* @__PURE__ */ FromClient({
  id: Uuid,
  title: IdeaTitle,
});
export type IdeaFromMessageRequest = Static<typeof IdeaFromMessageRequest>;

/** `PUT /api/workspaces/:workspaceId/ideas/:ideaId/score` — Impact, Effort and Confidence together, or none of them. */
export const ScoreIdeaRequest = /* @__PURE__ */ FromClient({
  impact: IdeaLevel,
  effort: IdeaLevel,
  confidence: IdeaLevel,
});
export type ScoreIdeaRequest = Static<typeof ScoreIdeaRequest>;

/**
 * `POST /api/workspaces/:workspaceId/ideas/:ideaId/decision`. `basedOn` is the history line of the decision the client saw
 * (`null` when it saw none), the guard against deciding over somebody else's: `409` with the current decision when another
 * got in first. Sonra and Hayır cannot be sent without a reason, nor a Sonra without how long it waits.
 */
export const DecideIdeaRequest = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({
    value: /* @__PURE__ */ Type.Literal('do'),
    reason: /* @__PURE__ */ Type.Optional(Reason),
    basedOn: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  }),
  /* @__PURE__ */ FromClient({
    value: /* @__PURE__ */ Type.Literal('later'),
    reason: Reason,
    revisitIn: RevisitIn,
    basedOn: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  }),
  /* @__PURE__ */ FromClient({
    value: /* @__PURE__ */ Type.Literal('no'),
    reason: Reason,
    basedOn: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  }),
]);
export type DecideIdeaRequest = Static<typeof DecideIdeaRequest>;

/** `POST /api/workspaces/:workspaceId/ideas/:ideaId/merge` — this idea into another that is not itself merged. */
export const MergeIdeaRequest = /* @__PURE__ */ FromClient({ into: Uuid });
export type MergeIdeaRequest = Static<typeof MergeIdeaRequest>;

/**
 * `POST /api/workspaces/:workspaceId/ideas/:ideaId/undo` — the toast's Undo of the idea's latest history line. A merge is undone
 * on the idea kept, by its `merged_from` line: the `eventId` the merge answered.
 */
export const UndoIdeaRequest = /* @__PURE__ */ FromClient({ eventId: Uuid });
export type UndoIdeaRequest = Static<typeof UndoIdeaRequest>;

/**
 * How long after its line a decision, a change, a "reconsider now" or a merge can still be undone, by the server's clock. The
 * toast offering it lives 12 seconds; the server allows a minute, so an Undo pressed at the toast's last moment over a slow
 * network is not refused. After it, a decision is changed (with a reason), not undone (D-450 §6).
 */
export const IDEA_UNDO_WINDOW_MS = 60_000;

/**
 * What a decision, a change of one, a "reconsider now" and a merge answer: the idea as it is now (for a merge, the idea kept) and
 * the history line the change wrote, which the toast's Undo names (`UndoIdeaRequest`).
 */
export const IdeaChange = /* @__PURE__ */ Type.Object({ idea: Idea, eventId: Uuid });
export type IdeaChange = Static<typeof IdeaChange>;

/** A sub-item an epic made from an idea is given: its title, a line as an item's is. */
const IdeaChildTitle = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: IDEA_TITLE_MAX,
  format: 'name',
});

/** What every convert names: the request's id (UUIDv7), the project, and the open status the work starts in. */
const ConvertTo = {
  /** The client's id of this convert, the history line it writes: the same id again is the same convert (`200`). */
  id: Uuid,
  projectId: Uuid,
  /** An open status of the project; its first open one when none is named. */
  statusId: /* @__PURE__ */ Type.Optional(Uuid),
};

/**
 * `POST /api/workspaces/:workspaceId/ideas/:ideaId/convert` — an idea decided Yap with no work becomes one work item, or an epic
 * with its named sub-items, in a project of the workspace (D-450 §11), by an owner or an admin. `201` made it; `200` the same
 * `id` made it before; any other convert of a converted idea is `409 IDEA_ALREADY_CONVERTED`.
 */
export const ConvertIdeaRequest = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ FromClient({ ...ConvertTo, shape: /* @__PURE__ */ Type.Literal('single') }),
  /* @__PURE__ */ FromClient({
    ...ConvertTo,
    shape: /* @__PURE__ */ Type.Literal('epic'),
    children: /* @__PURE__ */ Type.Array(/* @__PURE__ */ FromClient({ title: IdeaChildTitle }), {
      minItems: 1,
      maxItems: IDEA_CONVERT_CHILDREN_MAX,
    }),
  }),
]);
export type ConvertIdeaRequest = Static<typeof ConvertIdeaRequest>;

/**
 * What a convert answers: the idea as it is now (planned), its `converted` line, and the work it became — the item, or the epic
 * first and then its sub-items in the order they were named.
 */
export const ConvertedIdea = /* @__PURE__ */ Type.Object({
  idea: Idea,
  eventId: Uuid,
  items: /* @__PURE__ */ Type.Array(WorkItem, { minItems: 1 }),
});
export type ConvertedIdea = Static<typeof ConvertedIdea>;

/** `POST /api/workspaces/:workspaceId/ideas/:ideaId/notes` — the client makes the id, as for an idea. */
export const AddIdeaNoteRequest = /* @__PURE__ */ FromClient({ id: Uuid, body: IdeaNoteText });
export type AddIdeaNoteRequest = Static<typeof AddIdeaNoteRequest>;

// ── Pure rules

/** The key of the idea with this number: `F-59`. A number is a whole one from 1, the most digits a key holds. */
export const ideaKey = (number: number): string => {
  if (!Number.isInteger(number) || number < 1 || number > IDEA_NUMBER_MAX)
    throw new RangeError(
      `An idea's number is a whole number from 1 to ${String(IDEA_NUMBER_MAX)}, not ${String(number)}`,
    );
  return `F-${String(number)}`;
};

const IDEA_KEY = new RegExp(IDEA_KEY_PATTERN);

/** The number of a key a person typed or an address held, or `null`: `F-0`, `F-01`, `f-9` and anything else are not keys. */
export const parseIdeaKey = (text: string): number | null =>
  IDEA_KEY.test(text) ? Number(text.slice(2)) : null;

/** The one decimal a score is drawn and sorted by. */
const SCORE_DECIMALS = 10;

/**
 * Impact x Confidence / Effort, to one decimal (D-450): 0.3 for a 1, a 1 and a 3, to 9 for a 3, a 3 and a 1. The one place
 * of the formula. Two scores that differ exactly still differ at one decimal, so rounding loses no order.
 */
export const ideaScore = (impact: IdeaLevel, effort: IdeaLevel, confidence: IdeaLevel): number =>
  Math.round(((impact * confidence) / effort) * SCORE_DECIMALS) / SCORE_DECIMALS;

/** Whether this role may decide, change a decision, reconsider, merge, convert and open GitHub issues for ideas (D-450). */
export const canDecideIdeas = (role: UserRole): boolean => role === 'owner' || role === 'admin';

/** The priority a bug's work is made with, from its severity (spec §4); an idea, or a bug of no severity, has none. */
export const IDEA_SEVERITY_PRIORITY: Readonly<Record<IdeaSeverity, WorkItemPriority>> = {
  critical: 'urgent',
  high: 'high',
  medium: 'medium',
  low: 'low',
};

const isDone = (state: WorkItemState): boolean => state === 'done';

/**
 * Whether the work an idea became is shipped (D-450 §8): there is some, all of it is done, and so is every milestone above it.
 * Work under no milestone ships when it is done. What `ideaStage` calls `shipped` of a Yap, and what tells its people.
 */
export const ideaWorkShipped = (
  works: readonly Pick<IdeaWork, 'state'>[],
  milestones: readonly WorkItemState[],
): boolean =>
  works.length > 0 && works.every((work) => isDone(work.state)) && milestones.every(isDone);

/** The work is made, all of it is done, and a milestone above it is not: the idea waits for its release. */
export const ideaAwaitsRelease = (
  works: readonly Pick<IdeaWork, 'state'>[],
  milestones: readonly WorkItemState[],
): boolean =>
  works.length > 0 && works.every((work) => isDone(work.state)) && !milestones.every(isDone);

/**
 * What an idea shows, from what is stored and the work it became (D-450). A decided idea shows its decision: Sonra and Hayır
 * are `stopped` (work made before is left as it was), and a Yap is `decided` until work exists, then `planned` until some is
 * under way, then `progress`, then `shipped` when all of it is done and every milestone above it is (work under no milestone
 * ships when done).
 */
export const ideaStage = (
  idea: Pick<Idea, 'state'>,
  works: readonly Pick<IdeaWork, 'state' | 'started'>[],
  milestones: readonly WorkItemState[],
): IdeaStage => {
  const { state } = idea;
  if (state.status === 'merged') return 'merged';
  if (state.status !== 'decided') return state.status;
  if (state.decision.value !== 'do') return 'stopped';
  if (works.length === 0) return 'decided';
  if (ideaWorkShipped(works, milestones)) return 'shipped';
  return works.some((work) => work.started || isDone(work.state)) ? 'progress' : 'planned';
};

const DAYS_IN_TWO_WEEKS = 14;
const MONTHS_OF: Readonly<Record<Exclude<RevisitIn, '2w'>, number>> = { '1m': 1, '3m': 3 };

/** The day a month `months` on falls on: the same day of the month, or the month's last when it has no such day (31 Jan, a month on, is 28 or 29 Feb). */
const monthsOn = (year: number, month: number, day: number, months: number): Date => {
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
};

/**
 * The day a Sonra returns on: the day it was decided on in the workspace's zone, `revisitIn` later by the calendar (two weeks
 * are fourteen days; a month is the same day next month, or its last day; three months likewise). Calendar arithmetic on days,
 * so a change of the clocks in between moves nothing; `zone` is a zone the runtime knows (`zoneOfDays`). `YYYY-MM-DD`.
 */
export const revisitDay = (
  decidedAt: Date | string | number,
  zone: string,
  revisitIn: RevisitIn,
): string => {
  const [year, month, day] = dayInZone(zone, decidedAt).split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const returns =
    revisitIn === '2w'
      ? new Date(Date.UTC(year, month - 1, day + DAYS_IN_TWO_WEEKS))
      : monthsOn(year, month, day, MONTHS_OF[revisitIn]);
  return returns.toISOString().slice(0, 10);
};
