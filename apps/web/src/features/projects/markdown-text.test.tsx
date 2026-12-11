/** A Markdown description while its renderer's chunk loads: the words as typed, a reference as its label, never its address. */
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { MarkdownText } from './markdown-text';

installDom();

describe('a description before its renderer has come', () => {
  test('shows a reference as the label its author typed', () => {
    const view = render(
      <MarkdownText text="Follow-up of [WEB-12](purlay:item/0199155c-8100-7b7f-8c11-2a4d3f9e1b70)." />,
    );
    expect(view.container.textContent).toBe('Follow-up of WEB-12.');
  });
});
