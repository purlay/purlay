/**
 * The formatted editor's code, fetched apart from the page (D-384): the editor and the plain-text conversion it opens old
 * descriptions with. A fetch can fail (offline, a deploy between the page and its chunks); the description field says so.
 */
import type * as RichEditorChunk from '../content/editing/rich-editor';
import type * as PlainTextChunk from '../content/editing/plain-text';

export const fetchEditorChunks = (): Promise<[typeof RichEditorChunk, typeof PlainTextChunk]> =>
  Promise.all([import('../content/editing/rich-editor'), import('../content/editing/plain-text')]);
