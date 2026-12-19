/** A Markdown description while its renderer's chunk loads: the words as typed, a reference as its label, never its address. */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { MarkdownAsTyped, MarkdownText } from './markdown-text';

installDom();

describe('a description before its renderer has come', () => {
  test('shows a reference as the label its author typed', () => {
    const view = render(
      <MarkdownText text="Follow-up of [WEB-12](purlay:item/0199155c-8100-7b7f-8c11-2a4d3f9e1b70)." />,
    );
    expect(view.container.textContent).toBe('Follow-up of WEB-12.');
  });

  test('stands its paragraphs as the renderer will, one block each and no empty line between, so nothing moves when it comes (D-441)', () => {
    // The words as they stand until the renderer comes; once it has come (the test before asked for it) it draws them itself.
    const view = render(
      <MarkdownAsTyped text={'\nFirst paragraph.\r\n\r\n\nSecond one,\nwith a break.\n\n'} />,
    );
    const blocks = [...view.container.querySelectorAll('p')];
    expect(blocks.map((block) => block.textContent)).toEqual([
      'First paragraph.',
      'Second one,\nwith a break.',
    ]);
    expect(blocks[0]?.parentElement?.className).toContain('gap-1');
  });
});
