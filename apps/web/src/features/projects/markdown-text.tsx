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

export const MarkdownText = ({ text }: { readonly text: string }): React.JSX.Element => (
  <Suspense fallback={<span className="whitespace-pre-wrap">{asTyped(text)}</span>}>
    <Rendered text={text} />
  </Suspense>
);
