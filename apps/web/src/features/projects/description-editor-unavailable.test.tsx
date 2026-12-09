/**
 * An item's description when the editor's code cannot be fetched (offline, a deploy between the page and its chunks): it is
 * still written, in a field for its text, and the field says why the formatting tools are missing (audit 2 L2).
 */
import { afterAll, describe, expect, mock, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { DescriptionEditor, type DescriptionText } from './description-editor';

installDom();

const realChunks = await import('./description-editor-chunks');
await mock.module('./description-editor-chunks', () => ({
  fetchEditorChunks: (): Promise<never> =>
    Promise.reject(new Error('Failed to fetch dynamically imported module')),
}));
afterAll(async () => {
  await mock.module('./description-editor-chunks', () => realChunks);
});

const reach = async (
  source: DescriptionText,
): Promise<{
  view: Awaited<ReturnType<typeof renderApp>>;
  written: (DescriptionText | null)[];
}> => {
  const written: (DescriptionText | null)[] = [];
  const view = await renderApp(
    <DescriptionEditor
      heading={<h3>Description</h3>}
      source={source}
      draft={null}
      maxLength={10_000}
      label="Description"
      placeholder="Add a description"
      invalid={false}
      describedBy={undefined}
      onChange={(next) => {
        written.push(next);
      }}
      onLeave={() => undefined}
    />,
  );
  const standIn = await view.findByRole('textbox', { name: 'Description' });
  act(() => {
    standIn.focus();
  });
  return { view, written };
};

describe('the editor’s code not fetched', () => {
  test('a Markdown description is written as its Markdown, with the focus there, and the field says why', async () => {
    const { view, written } = await reach({ text: 'Üç **teklif**', format: 'markdown' });
    const field = await waitFor(() => {
      const found = view.getByRole('textbox', { name: 'Description' });
      if (found.tagName !== 'TEXTAREA') throw new Error('still the stand-in');
      return found;
    });
    expect(document.activeElement === field).toBe(true);
    expect(view.getByRole('status').textContent).toContain('formatting tools didn’t load');
    await person().type(field, '!');
    expect(written.at(-1)).toEqual({ text: 'Üç **teklif**!', format: 'markdown' });
  });

  test('a plain description stays plain', async () => {
    const { view, written } = await reach({ text: 'Satır bir', format: 'plain' });
    const field = await waitFor(() => {
      const found = view.getByRole('textbox', { name: 'Description' });
      if (found.tagName !== 'TEXTAREA') throw new Error('still the stand-in');
      return found;
    });
    await person().type(field, '!');
    expect(written.at(-1)).toEqual({ text: 'Satır bir!', format: 'plain' });
  });
});
