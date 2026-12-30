/**
 * Reminders on a work item (D-522): a person asks to be reminded of an item at a moment, or some days before its due date. One is
 * the person's alone: every route here answers the caller's own, and none says that somebody else has one.
 *
 * A reminder before the due date keeps the days and no moment: what they come to is worked out from the due date as it stands
 * (`momentBeforeDue`), so it follows the date wherever that is written. The moment is 09:00 in the workspace's zone, in which the due
 * date is a day (D-375).
 */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Timestamp, Uuid } from './models';
import { addDays } from './projects-dashboard';
import { instantInZone } from './time-zone';

/** The most reminders a person has on one item. */
export const ITEM_REMINDERS_PER_ITEM_MAX = 5;
/** The most a person has in a workspace, on the items that are open: a list somebody reads. */
export const ITEM_REMINDERS_PER_WORKSPACE_MAX = 200;
/** The most a person keeps in a workspace in all, those of finished items too, which wait for the item to be opened again. */
export const ITEM_REMINDERS_KEPT_MAX = 1_000;
/** How soon the soonest moment is, from now. The latest is `SCHEDULE_AHEAD_MAX_DAYS`, as for a message. */
export const ITEM_REMINDER_AHEAD_MIN_MS = 60_000;
/** The most days before the due date. */
export const ITEM_REMINDER_DAYS_BEFORE_MAX = 30;
/** The hour of the day, in the workspace's zone, a reminder before the due date is told at. */
export const ITEM_REMINDER_HOUR = 9;

/** The moment a reminder `daysBefore` the due date is told, for the workspace's zone (`zoneOfDays`). */
export const momentBeforeDue = (zone: string, dueOn: string, daysBefore: number): Date =>
  instantInZone(zone, addDays(dueOn, -daysBefore), ITEM_REMINDER_HOUR);

const DaysBefore = /* @__PURE__ */ Type.Integer({
  minimum: 0,
  maximum: ITEM_REMINDER_DAYS_BEFORE_MAX,
});

/** One of the caller's reminders: exactly one of `remindAt` and `daysBefore` is not `null`. */
export const ItemReminder = /* @__PURE__ */ Type.Object({
  id: Uuid,
  itemId: Uuid,
  remindAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  daysBefore: /* @__PURE__ */ Type.Union([DaysBefore, /* @__PURE__ */ Type.Null()]),
  /**
   * When it is told, as the item stands now: `null` while it sleeps, for the item is finished or its project archived, has no due
   * date, or the reminder was told for the date it has. In the past for a moment: it is told as soon as the server gets to it.
   */
  tellsAt: /* @__PURE__ */ Type.Union([Timestamp, /* @__PURE__ */ Type.Null()]),
  createdAt: Timestamp,
});
export type ItemReminder = Static<typeof ItemReminder>;

/** `GET …/work-items/:itemId/reminders` — the caller's own on the item, the soonest first, those that sleep last. */
export const ItemReminders = /* @__PURE__ */ Type.Object({
  itemId: Uuid,
  reminders: /* @__PURE__ */ Type.Array(ItemReminder),
});
export type ItemReminders = Static<typeof ItemReminders>;

/** One of the caller's reminders with the item it is of, for a list over the workspace. */
export const MyItemReminder = /* @__PURE__ */ Type.Object({
  ...ItemReminder.properties,
  /** `null` for an item in the trash, of which nothing is said. */
  item: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Object({
      title: /* @__PURE__ */ Type.String(),
      projectId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
      /** Its number in its project, which with the project's key names it; `null` in no project. */
      number: /* @__PURE__ */ Type.Union([
        /* @__PURE__ */ Type.Integer({ minimum: 1 }),
        /* @__PURE__ */ Type.Null(),
      ]),
      dueOn: /* @__PURE__ */ Type.Union([
        /* @__PURE__ */ Type.String({ format: 'date' }),
        /* @__PURE__ */ Type.Null(),
      ]),
    }),
    /* @__PURE__ */ Type.Null(),
  ]),
});
export type MyItemReminder = Static<typeof MyItemReminder>;

/**
 * Which items' reminders are listed: of those that are open outside archived projects, as when it is absent, or of the others, which
 * are finished, in an archived project or in the trash. The others count towards `ITEM_REMINDERS_KEPT_MAX`, so a person finds them to remove them.
 */
export const MyItemRemindersQuery = /* @__PURE__ */ FromClient({
  items: /* @__PURE__ */ Type.Optional(
    /* @__PURE__ */ Type.Union([
      /* @__PURE__ */ Type.Literal('open'),
      /* @__PURE__ */ Type.Literal('finished'),
    ]),
  ),
});
export type MyItemRemindersQuery = Static<typeof MyItemRemindersQuery>;

/**
 * `GET /api/workspaces/:workspaceId/item-reminders` — the caller's own over the workspace: the soonest first, those that sleep last in
 * the order they were set, at most `ITEM_REMINDERS_PER_WORKSPACE_MAX`.
 */
export const MyItemReminders = /* @__PURE__ */ Type.Object({
  reminders: /* @__PURE__ */ Type.Array(MyItemReminder),
});
export type MyItemReminders = Static<typeof MyItemReminders>;

/** When to be reminded: exactly one of the two, both or neither being `400` on `daysBefore` or `remindAt`. */
const When = {
  /** At least a minute and at most `SCHEDULE_AHEAD_MAX_DAYS` days from now. */
  remindAt: /* @__PURE__ */ Type.Optional(Timestamp),
  /** Days before the item's due date; 0 is the day itself. The moment it comes to is still ahead. */
  daysBefore: /* @__PURE__ */ Type.Optional(DaysBefore),
};

/**
 * `POST …/work-items/:itemId/reminders` — a reminder of the caller's. `id` is a UUIDv7 the client made, so a request sent again finds
 * what it made; one for the same moment or the same days as one they have on the item answers that one, under the id it has.
 */
export const SetItemReminderRequest = /* @__PURE__ */ FromClient({ id: Uuid, ...When });
export type SetItemReminderRequest = Static<typeof SetItemReminderRequest>;

/** `PATCH …/work-items/:itemId/reminders/:reminderId` — another moment, or other days, in the place of what it has. */
export const ChangeItemReminderRequest = /* @__PURE__ */ FromClient(When);
export type ChangeItemReminderRequest = Static<typeof ChangeItemReminderRequest>;
