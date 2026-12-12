/**
 * The one line a "Mentioned in" row shows of a description or a comment that refers to an item (D-395): the stored words read
 * as plain text, every reference as the label its author typed (the body never holds a title, and none is looked up here), a
 * mentioned person by name, cut around the first reference to the target on whole characters.
 */
import { excerptAround, excerptOf, plainItemReferences } from '@purlay/markdown';
import { ITEM_MENTION_EXCERPT_MAX } from '@purlay/types';

const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;
/** Zero-width spaces and the bidirectional controls: in an excerpt they could hide or reorder words. The joiners stay: emoji and some scripts need them. */
const INVISIBLE = /[​‎‏‪-‮⁠⁦-⁩﻿]/g;

/** The people a text mentions, each once: what a list of excerpts must be told the names of. */
export const mentionedPeopleIn = (body: string): readonly string[] => [
  ...new Set([...body.matchAll(MENTION)].map((match) => match[1] ?? '')),
];

export interface ExcerptSource {
  readonly body: string;
  /** A description's stored format; a comment is `plain`. */
  readonly format: 'markdown' | 'plain';
  /** The item whose "Mentioned in" this is: where the line is cut around. */
  readonly targetId: string;
  /** The display names of the people the text mentions; one not here is read as the bare mark. */
  readonly names: ReadonlyMap<string, string>;
}

const plainWords = (body: string): string => {
  let words = '';
  let from = 0;
  for (const reference of plainItemReferences(body)) {
    words += body.slice(from, reference.start) + reference.label;
    from = reference.end;
  }
  return words + body.slice(from);
};

export const mentionExcerpt = ({ body, format, targetId, names }: ExcerptSource): string => {
  const label = plainItemReferences(body).find((reference) => reference.id === targetId)?.label;
  const words = (format === 'markdown' ? excerptOf(body) : plainWords(body))
    .replace(MENTION, (_whole, id: string) => `@${names.get(id) ?? ''}`)
    .replace(INVISIBLE, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return excerptAround(words, label, ITEM_MENTION_EXCERPT_MAX);
};
