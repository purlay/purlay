/**
 * A link a server administrator makes so that somebody chooses a password (D-503): for a person the server does not know
 * yet, whose account is made when the link is used, or for an account there is. The console makes, lists and withdraws
 * them; the page the link opens shows and spends one. The token is in the link's fragment and is answered once, to
 * whoever has to pass it on, and nowhere else.
 */
import { Type, type Static } from '@sinclair/typebox';
import { Page, SignInLocale } from './api';
import { EMAIL_MAX } from './mailbox';
import { DISPLAY_NAME_MAX, FromClient, Timestamp, Uuid } from './models';

/** How long such a link opens (D-503): the server's expiry and every sentence that names it. */
export const PASSWORD_LINK_TTL_HOURS = 24;

const personName = /* @__PURE__ */ Type.String({
  minLength: 1,
  maxLength: DISPLAY_NAME_MAX,
  format: 'name',
});

/** Adds a person: who the link is for, a name to begin with if the administrator has one, and the letter's language. */
export const ServerPersonRequest = /* @__PURE__ */ FromClient({
  email: /* @__PURE__ */ Type.String({ format: 'email', maxLength: EMAIL_MAX }),
  name: /* @__PURE__ */ Type.Optional(personName),
  locale: SignInLocale,
});
export type ServerPersonRequest = Static<typeof ServerPersonRequest>;

/** A link for an account there is, which the route names: the letter's language is all there is to say. */
export const ServerPasswordLinkRequest = /* @__PURE__ */ FromClient({ locale: SignInLocale });
export type ServerPasswordLinkRequest = Static<typeof ServerPasswordLinkRequest>;

/**
 * What became of the link. **The server decides which**: where it can send mail the link is mailed and never answered;
 * where it cannot, `url` is answered this once, for the administrator to pass on.
 */
export const PasswordLinkMade = /* @__PURE__ */ Type.Union([
  /* @__PURE__ */ Type.Object({
    delivery: /* @__PURE__ */ Type.Literal('mailed'),
    expiresAt: Timestamp,
  }),
  /* @__PURE__ */ Type.Object({
    delivery: /* @__PURE__ */ Type.Literal('copy'),
    url: /* @__PURE__ */ Type.String(),
    expiresAt: Timestamp,
  }),
]);
export type PasswordLinkMade = Static<typeof PasswordLinkMade>;

/** The open links, a page at a time. */
export const ServerPasswordLinksQuery = /* @__PURE__ */ FromClient({
  after: /* @__PURE__ */ Type.Optional(Uuid),
  limit: /* @__PURE__ */ Type.Optional(/* @__PURE__ */ Type.Integer({ minimum: 1, maximum: 100 })),
});
export type ServerPasswordLinksQuery = Static<typeof ServerPasswordLinksQuery>;

/** A link that still opens, as the console lists it. Never the link itself: only its digest is kept. */
export const ServerPasswordLink = /* @__PURE__ */ Type.Object({
  id: Uuid,
  email: /* @__PURE__ */ Type.String(),
  /** The account's name, or what the administrator typed for a new person; `null` where they typed none. */
  name: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  /** The account the link is for; `null` for a new person, who has none until the link is used. */
  userId: /* @__PURE__ */ Type.Union([Uuid, /* @__PURE__ */ Type.Null()]),
  madeBy: /* @__PURE__ */ Type.Object({
    id: Uuid,
    displayName: /* @__PURE__ */ Type.String(),
  }),
  expiresAt: Timestamp,
});
export type ServerPasswordLink = Static<typeof ServerPasswordLink>;
export const ServerPasswordLinkPage = /* @__PURE__ */ Page(ServerPasswordLink);
export type ServerPasswordLinkPage = Static<typeof ServerPasswordLinkPage>;

const token = /* @__PURE__ */ Type.String({ pattern: '^[0-9a-f]{64}$' });

/** The token the link carried in its fragment, posted by the page that read it; never in a path, so never in a log. */
export const PasswordLinkToken = /* @__PURE__ */ FromClient({ token });
export type PasswordLinkToken = Static<typeof PasswordLinkToken>;

/** What the page shows before a password is chosen: whose it will be, and whether the account is still to be made. */
export const PasswordLinkPreview = /* @__PURE__ */ Type.Object({
  email: /* @__PURE__ */ Type.String(),
  name: /* @__PURE__ */ Type.Union([/* @__PURE__ */ Type.String(), /* @__PURE__ */ Type.Null()]),
  account: /* @__PURE__ */ Type.Union([
    /* @__PURE__ */ Type.Literal('new'),
    /* @__PURE__ */ Type.Literal('existing'),
  ]),
});
export type PasswordLinkPreview = Static<typeof PasswordLinkPreview>;

/**
 * The token, spent with the password chosen; the password is held to the policy first (`passwordProblem`), which costs
 * the link nothing. `name` is what a new person calls themselves; an account there is keeps its own.
 */
export const PasswordLinkConsume = /* @__PURE__ */ FromClient({
  token,
  password: /* @__PURE__ */ Type.String({ maxLength: 1024 }),
  name: /* @__PURE__ */ Type.Optional(personName),
});
export type PasswordLinkConsume = Static<typeof PasswordLinkConsume>;
