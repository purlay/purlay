/**
 * A description written in Markdown, drawn by the one renderer every written text goes through (D-101): no markup from the
 * text, a link only to http, https or mailto. Its renderer is a chunk of its own, asked for only when such a text is drawn,
 * so opening an item whose description is plain (every one written before the editor, D-384) does not load it; until it has
 * come, the words show as typed.
 */
import { lazy, Suspense } from 'react';

const Rendered = lazy(async () => {
  const { renderContent } = await import('../content/render-content');
  return {
    default: ({ text }: { readonly text: string }): React.JSX.Element => renderContent(text),
  };
});

export const MarkdownText = ({ text }: { readonly text: string }): React.JSX.Element => (
  <Suspense fallback={<span className="whitespace-pre-wrap">{text}</span>}>
    <Rendered text={text} />
  </Suspense>
);
