/**
 * A description written in Markdown, drawn by the one renderer every written text goes through (D-101): no markup from the
 * text, a link only to http, https or mailto. Its renderer is a chunk of its own, asked for only when such a text is drawn,
 * so opening an item whose description is plain (every one written before the editor, D-384) does not load it; until it has
 * come, the words show as typed, a reference to an item as its label.
 */
import { lazy, Suspense } from 'react';
import { plainItemReferences } from '@purlay/markdown';

const Rendered = lazy(async () => {
  const { renderContent } = await import('../content/render-content');
  return {
    default: ({ text }: { readonly text: string }): React.JSX.Element => renderContent(text),
  };
});

/** The words as typed, but each reference to an item as its label (D-391): its address is never a thing to read. */
const asTyped = (text: string): string => {
  let shown = '';
  let from = 0;
  for (const reference of plainItemReferences(text)) {
    shown += text.slice(from, reference.start) + reference.label;
    from = reference.end;
  }
  return shown + text.slice(from);
};

/** A blank line between two runs of words: where Markdown starts a new paragraph. */
const PARAGRAPH_BREAK = /\r?\n[ \t]*\r?\n\s*/;

/**
 * Until the renderer has come, each paragraph as the renderer stands it (a block, the next one a small gap under it, no empty
 * line between), so the text does not lose a line's height when it comes (D-441).
 */
export const MarkdownAsTyped = ({ text }: { readonly text: string }): React.JSX.Element => (
  <div className="flex min-w-0 flex-col gap-1">
    {asTyped(text)
      .trim()
      .split(PARAGRAPH_BREAK)
      .map((paragraph, at) => (
        // The paragraphs are the text's own, in its order: a changed text draws them all again.
        <p key={String(at)} className="m-0 whitespace-pre-wrap break-words">
          {paragraph}
        </p>
      ))}
  </div>
);

export const MarkdownText = ({ text }: { readonly text: string }): React.JSX.Element => (
  <Suspense fallback={<MarkdownAsTyped text={text} />}>
    <Rendered text={text} />
  </Suspense>
);
