/** What a person is told of an administrator's link that chose the password of their account (D-503 §12): the notice, its dismissal and what stays. */
import { Type, type Static } from '@sinclair/typebox';
import { FromClient, Timestamp } from './models';

const use = {
  usedAt: Timestamp,
  /** The name of the administrator who made the link; `null` where their account is gone or nothing says who it was. */
  madeBy: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
} as const;

/** A reset can be mailed to the person now: the way to a password of their own for one who does not know this one. */
const resetByMail = /* @__PURE__ */ Type.Boolean();

/** The use that chose the password the account has now, dismissed or not; with `GET /api/me/sign-in`. */
export const PasswordByLink = /* @__PURE__ */ Type.Object({ ...use, resetByMail });
export type PasswordByLink = Static<typeof PasswordByLink>;

/**
 * The last use, with `GET /api/me` until the person dismisses it. `earlier` are the uses before, the latest first and
 * dismissed ones among them, since whoever used a link could have dismissed its notice.
 */
export const PasswordLinkNotice = /* @__PURE__ */ Type.Object({
  ...use,
  resetByMail,
  earlier: /* @__PURE__ */ Type.Array(/* @__PURE__ */ Type.Object(use)),
});
export type PasswordLinkNotice = Static<typeof PasswordLinkNotice>;

/** Dismisses the notice of the use it names, and of none that came after it was drawn. */
export const DismissPasswordLinkNoticeRequest = /* @__PURE__ */ FromClient({ usedAt: Timestamp });
export type DismissPasswordLinkNoticeRequest = Static<typeof DismissPasswordLinkNoticeRequest>;
