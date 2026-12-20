/**
 * The palette a project's words are coloured from: a status's pill (design §6.26), a label (D-439) and a field's option (D-457)
 * share its eight tones and their measured contrast. A module of its own so that a project's fields (`projects-fields.ts`) and
 * its items (`projects.ts`) both read it without reading each other.
 */
import { Type, type Static } from '@sinclair/typebox';

/**
 * What a status looks like (design §6.26): a tone of a small fixed palette, the pill's and the column heading's colour, and a
 * glyph, how far along the item is: a dashed ring not started, a half under way, three quarters nearly there, a check
 * finished. A project's own, as the status's name is; the database holds a status to both lists (`projects/0014`, teal and pink
 * since `projects/0028`).
 */
export const STATUS_TONES = [
  'neutral',
  'blue',
  'violet',
  'teal',
  'green',
  'amber',
  'red',
  'pink',
] as const;
export const StatusTone = /* @__PURE__ */ Type.Union(
  STATUS_TONES.map((tone) => /* @__PURE__ */ Type.Literal(tone)),
);
export type StatusTone = Static<typeof StatusTone>;
