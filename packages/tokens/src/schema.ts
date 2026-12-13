/**
 * The shape of `tokens.json`, and nothing else about it.
 *
 * This is the structure only: a name is a string of the right form, a family is a
 * list. What a value *means* — that a colour resolves, that a spacing step sits on
 * the 4px grid, that a pair of colours is readable — is `model.ts`'s to judge,
 * because a schema can say "a string" and cannot say "a string that is a colour in
 * every theme".
 *
 * **The file keeps the design system's layout.** Every family is
 * `{ tokens: [{ name, value, usage }] }` and `type` keeps its `groups`/`styles`
 * layout (`docs/DECISIONS.md` D-97). Since D-387 a plain token's value and a text
 * style's size may be an alias (`{radius-2}`), and the file has a `scale` block and
 * three type families; a design tool that reads it needs those keys, or the
 * resolved values. Strictness is ours: unknown keys are refused rather
 * than carried, because a family nobody generates anything from is a family that
 * silently does nothing.
 */
import { Type, type Static } from '@sinclair/typebox';

/** Lower-case kebab: it becomes a CSS custom property, a Tailwind class and a TypeScript literal. */
const TOKEN_NAME = '^[a-z][a-z0-9]*(-[a-z0-9]+)*$';

const Name = Type.String({ pattern: TOKEN_NAME, maxLength: 64 });
const Usage = Type.String({ minLength: 1, maxLength: 1000 });
const Note = Type.Optional(Type.String({ minLength: 1, maxLength: 400 }));

/** A value per theme, or one string that applies to every theme (an alias, or a shadow shared by both). */
const Themed = Type.Union([
  Type.String({ minLength: 1 }),
  Type.Record(Type.String(), Type.String()),
]);

const Token = Type.Object(
  { name: Name, value: Type.String({ minLength: 1 }), usage: Usage },
  { additionalProperties: false },
);

const ThemedToken = Type.Object(
  { name: Name, value: Themed, usage: Usage },
  { additionalProperties: false },
);

/**
 * A colour, which may say it is a **fill**: drawn behind something and never as words or a
 * line of its own. A fill builds `bg-` and `border-` and nothing else, so the text colour
 * that would be illegible in some theme is not a class anyone can write (D-110).
 */
const ColorToken = Type.Object(
  { name: Name, value: Themed, usage: Usage, role: Type.Optional(Type.Literal('fill')) },
  { additionalProperties: false },
);

const PlainFamily = Type.Object(
  { note: Note, tokens: Type.Array(Token, { minItems: 1 }) },
  { additionalProperties: false },
);

const ThemedFamily = Type.Object(
  { note: Note, tokens: Type.Array(ThemedToken, { minItems: 1 }) },
  { additionalProperties: false },
);

const TextStyle = Type.Object(
  {
    name: Name,
    fontSize: Type.String({ minLength: 1 }),
    lineHeight: Type.Number(),
    fontWeight: Type.Integer(),
    letterSpacing: Type.Optional(Type.String({ minLength: 1 })),
    usage: Usage,
    sample: Type.String({ minLength: 1, maxLength: 200 }),
  },
  { additionalProperties: false },
);

/** Token names, in order: a ladder is the primitives that make it, never a second copy of their values. */
const Ladder = Type.Array(Name, { minItems: 1 });
const Lengths = Type.Array(Type.String({ minLength: 1 }), { minItems: 1 });

/**
 * The proportional scales every value is judged against (D-387). Type, spacing and radius name the primitive tokens
 * that make each ladder, and the rule that made them (a base and a ratio); the families with no primitives yet (sizes,
 * strokes, durations) state their allowed values. `model.ts` checks the ladders keep their rule; `scale.ts` says which
 * tokens are off them.
 */
const Scale = Type.Object(
  {
    note: Note,
    type: Type.Object(
      {
        base: Type.String({ minLength: 1 }),
        ratio: Type.Number({ exclusiveMinimum: 1, maximum: 2 }),
        // The steps taken from the second strand, the base times a half power of the ratio; every other step is a
        // whole power.
        second: Type.Array(Name),
        steps: Type.Array(
          Type.Object(
            {
              size: Name,
              leading: Type.Array(Name, { minItems: 1, maxItems: 2 }),
              tracking: Name,
            },
            { additionalProperties: false },
          ),
          { minItems: 1 },
        ),
      },
      { additionalProperties: false },
    ),
    spacing: Type.Object(
      { base: Type.String({ minLength: 1 }), steps: Ladder, hairline: Name },
      { additionalProperties: false },
    ),
    radius: Type.Object({ steps: Ladder }, { additionalProperties: false }),
    size: Type.Object({ grid: Type.String({ minLength: 1 }) }, { additionalProperties: false }),
    stroke: Type.Object({ line: Lengths, icon: Lengths }, { additionalProperties: false }),
    duration: Type.Object({ steps: Lengths, stagger: Lengths }, { additionalProperties: false }),
  },
  { additionalProperties: false },
);

export const TokensFile = Type.Object(
  {
    name: Type.String({ minLength: 1 }),
    version: Type.Integer({ minimum: 1 }),
    meta: Type.Object({ source: Type.String({ minLength: 1 }) }, { additionalProperties: false }),
    scale: Scale,
    color: Type.Object(
      {
        themes: Type.Array(
          Type.Object(
            { id: Name, name: Type.String({ minLength: 1 }) },
            { additionalProperties: false },
          ),
          { minItems: 1, maxItems: 8 },
        ),
        tokens: Type.Array(ColorToken, { minItems: 1 }),
      },
      { additionalProperties: false },
    ),
    type: Type.Object(
      {
        // Self-hosted faces, one entry per file (D-100). No third party is ever asked for a font
        // (D-39): `file` is a path under the web app's own `public/`, never a URL, so the origin
        // that serves the page serves the face and the CSP needs no new source.
        fonts: Type.Array(
          Type.Object(
            {
              family: Type.String({ minLength: 1, maxLength: 64 }),
              weight: Type.Union([
                Type.Literal('400'),
                Type.Literal('500'),
                Type.Literal('600'),
                Type.Literal('700'),
              ]),
              file: Type.String({ pattern: '^fonts/[a-z0-9-]+\\.woff2$' }),
              range: Type.Union([Type.Literal('latin'), Type.Literal('latin-ext')]),
            },
            { additionalProperties: false },
          ),
          { maxItems: 24 },
        ),
        families: Type.Object(
          {
            sans: Type.String({ minLength: 1 }),
            mono: Type.String({ minLength: 1 }),
            // The Projects product's face (approved design, 2026-11-30): Inter's variable cut, whose optical size follows
            // the type size, so its 24px title is drawn as the design draws it. Chat keeps `sans`.
            work: Type.String({ minLength: 1 }),
          },
          { additionalProperties: false },
        ),
        groups: Type.Array(
          Type.Object(
            {
              name: Type.String({ minLength: 1 }),
              family: Type.Union([
                Type.Literal('sans'),
                Type.Literal('mono'),
                Type.Literal('work'),
              ]),
              styles: Type.Array(TextStyle, { minItems: 1 }),
            },
            { additionalProperties: false },
          ),
          { minItems: 1 },
        ),
      },
      { additionalProperties: false },
    ),
    // The type ladder's primitives, which a text style's size may alias, and the few lengths a stylesheet reads on its
    // own (a chart's figure): a size, a line height in px, a tracking in em (D-387).
    fontSize: PlainFamily,
    leading: PlainFamily,
    tracking: PlainFamily,
    spacing: PlainFamily,
    radius: PlainFamily,
    shadow: ThemedFamily,
    size: PlainFamily,
    zIndex: PlainFamily,
    // A share of a thing still drawn: what is left of a carried row in its place (D-387).
    opacity: PlainFamily,
    // A slope or a turn: a texture's diagonal, a chart's start, a spinner's revolution.
    angle: PlainFamily,
    borderWidth: PlainFamily,
    duration: PlainFamily,
    easing: PlainFamily,
  },
  { additionalProperties: false },
);

export type TokensFile = Static<typeof TokensFile>;
