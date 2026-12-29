/**
 * A comment begun on a work item and not sent, kept until it is sent, through Escape, Close, another item and a reload (r2 M2,
 * F4), by person and item in the browser's storage (`begun-words.ts`). The words and the people picked for them are kept
 * together, so a reloaded `@name` is still sent as that person's mention.
 */
import { begunInBrowser } from '../../data/begun-words';

/** A person picked after `@`: who, and the name the text shows for them. */
export interface PickedPerson {
  readonly id: string;
  readonly name: string;
}

export interface CommentDraft {
  readonly text: string;
  readonly picked: readonly PickedPerson[];
}

const isPicked = (value: unknown): value is PickedPerson =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Record<string, unknown>)['id'] === 'string' &&
  typeof (value as Record<string, unknown>)['name'] === 'string';

export const commentDrafts = begunInBrowser<CommentDraft>({
  prefix: 'purlay.comment.',
  name: 'comment-draft',
  readAs: ({ text, picked }) =>
    typeof text === 'string' && text !== '' && Array.isArray(picked) && picked.every(isPicked)
      ? { text, picked }
      : undefined,
});
