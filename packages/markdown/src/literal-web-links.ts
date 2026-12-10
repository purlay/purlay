import type { Paragraph, Root } from 'mdast';
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal';
import { SafeHref } from './href';
import { MARKDOWN_RUN_MAX, measureOutside } from './scan';

const autolinks = gfmAutolinkLiteralFromMarkdown().transforms ?? [];

/** Web addresses in literal editor text, with the same punctuation rules as a Markdown autolink. */
export const literalWebLinks = (text: string): { start: number; end: number; href: SafeHref }[] => {
  if (!/https?:\/\//i.test(text) || measureOutside(text, []).longestRun > MARKDOWN_RUN_MAX)
    return [];
  const paragraph: Paragraph = { type: 'paragraph', children: [{ type: 'text', value: text }] };
  const root: Root = { type: 'root', children: [paragraph] };
  for (const transform of autolinks) transform(root);
  const found: { start: number; end: number; href: SafeHref }[] = [];
  let offset = 0;
  for (const child of paragraph.children) {
    if (child.type === 'text') offset += child.value.length;
    else if (child.type === 'link') {
      const label = child.children[0];
      if (label?.type !== 'text') continue;
      const end = offset + label.value.length;
      const href = /^https?:\/\//i.test(label.value) ? SafeHref.of(child.url) : null;
      if (href !== null) found.push({ start: offset, end, href });
      offset = end;
    }
  }
  return found;
};
