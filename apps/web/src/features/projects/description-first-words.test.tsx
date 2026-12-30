/**
 * A description reached before its editor's code has come (D-384): written in a field for its text, left again, composed in.
 * What a browser does with the caret, a press and a real composition is `e2e/projects-description-first-words.e2e.ts`.
 */
import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { installDom } from '../../testing/dom';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { DescriptionEditor, type DescriptionText } from './description-editor';

installDom();

const chunks = await import('./description-editor-chunks');
const realChunks = { ...chunks };
const code = await chunks.fetchEditorChunks();
let come: () => void = () => undefined;
let fail: () => void = () => undefined;
await mock.module('./description-editor-chunks', () => ({
  fetchEditorChunks: (): Promise<typeof code> =>
    new Promise((resolve, reject) => {
      come = (): void => {
        resolve(code);
      };
      fail = (): void => {
        reject(new Error('Failed to fetch dynamically imported module'));
      };
    }),
}));
afterAll(async () => {
  await mock.module('./description-editor-chunks', () => realChunks);
});

const draw = async (
  source: DescriptionText,
  kept: DescriptionText | null = null,
): Promise<{
  readonly field: () => HTMLElement;
  readonly written: (DescriptionText | null)[];
  readonly elsewhere: HTMLElement;
}> => {
  const written: (DescriptionText | null)[] = [];
  const Harness = (): React.JSX.Element => {
    const [draft, setDraft] = useState(kept);
    return (
      <>
        <DescriptionEditor
          heading={<h3>Description</h3>}
          source={source}
          draft={draft}
          maxLength={10_000}
          label="Description"
          placeholder="Add a description"
          invalid={false}
          describedBy={undefined}
          onChange={(next) => {
            written.push(next);
            setDraft(next);
          }}
          onLeave={() => undefined}
          framed
        />
        <button type="button">Elsewhere</button>
      </>
    );
  };
  const view = await renderApp(<Harness />);
  return {
    field: () => view.getByRole('textbox', { name: 'Description' }),
    written,
    elsewhere: view.getByRole('button', { name: 'Elsewhere' }),
  };
};
const reach = (field: HTMLElement): void => {
  act(() => {
    field.focus();
  });
};
const settle = async (deed: () => void): Promise<void> => {
  await act(async () => {
    deed();
    await Promise.resolve();
  });
};

/** A press `letters` into the description's first words, where the page says so by `asked`: Safari before 18.4 has the older. */
const pressAt = async (
  field: () => HTMLElement,
  letters: number,
  asked: 'caretPositionFromPoint' | 'caretRangeFromPoint',
): Promise<void> => {
  const place = (): Range => {
    const words = document.createTreeWalker(field(), NodeFilter.SHOW_TEXT).nextNode();
    if (words === null) throw new Error('no words');
    const range = document.createRange();
    range.setStart(words, letters);
    return range;
  };
  Object.assign(document, {
    [asked]: () => {
      const range = place();
      return asked === 'caretRangeFromPoint'
        ? range
        : { offsetNode: range.startContainer, offset: range.startOffset };
    },
  });
  fireEvent.mouseDown(field(), { clientX: 5, clientY: 5 });
  await settle(() => {
    field().focus();
  });
  Reflect.deleteProperty(document, asked);
};

describe('before the editor’s code has come', () => {
  beforeEach(() => {
    document.body.focus();
  });

  test('left again, what was written stands as it reads, and the code that could not come leaves it a field', async () => {
    const { field, written, elsewhere } = await draw({ text: '', format: 'markdown' });
    reach(field());
    expect(document.activeElement === field()).toBe(true);
    await person().type(field(), 'iğne **kalın**');
    expect(written.at(-1)).toEqual({ text: 'iğne **kalın**', format: 'markdown' });
    // The window left, and come back to, is not the field left.
    const text = field();
    fireEvent.blur(text);
    expect(field() === text).toBe(true);
    act(() => {
      elsewhere.focus();
    });
    await waitFor(() => {
      expect(field().querySelector('strong')?.textContent).toBe('kalın');
    });
    await settle(() => {
      fail();
    });
    await waitFor(() => {
      expect(field().tagName).toBe('TEXTAREA');
    });
    expect(document.activeElement === elsewhere).toBe(true);
  });

  test('pressed in the middle, the field has its caret there', async () => {
    const { field } = await draw({ text: 'önce *sonra', format: 'plain' });
    await pressAt(field, 'önce '.length, 'caretRangeFromPoint');
    const text = field();
    if (!(text instanceof HTMLTextAreaElement)) throw new Error('no field for the text');
    expect(text.selectionStart).toBe('önce '.length);
  });

  test('pressed in words drawn otherwise than they are written, the field has its caret at the end', async () => {
    const { field } = await draw({ text: 'önce **kalın**', format: 'markdown' });
    await waitFor(() => {
      expect(field().querySelector('strong')).not.toBeNull();
    });
    await pressAt(field, 2, 'caretRangeFromPoint');
    const text = field();
    if (!(text instanceof HTMLTextAreaElement)) throw new Error('no field for the text');
    expect(text.selectionStart).toBe('önce **kalın**'.length);
  });

  // The last of these: from here on the code is there, as it is on a page that has fetched it once.
  test('a composition holds the editor back until it ends; then the words are in it as they were typed', async () => {
    const { field, written } = await draw({ text: '', format: 'markdown' });
    reach(field());
    const text = field();
    await person().type(text, 'a * b');
    fireEvent.compositionStart(text);
    await settle(() => {
      come();
    });
    expect(field() === text).toBe(true);
    fireEvent.compositionEnd(text);
    await waitFor(() => {
      expect(field().getAttribute('contenteditable')).toBe('true');
    });
    expect(document.activeElement === field()).toBe(true);
    expect(field().textContent).toBe('a * b');
    expect(written.at(-1)).toEqual({ text: 'a \\* b', format: 'markdown' });
  });
});

describe('once the code is there', () => {
  test('a press is in the editor at once, drawn one time, the caret where the press was', async () => {
    const { field } = await draw({ text: 'önce sonra', format: 'markdown' });
    const editors: Node[] = [];
    const watch = new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes)
          if (node instanceof HTMLElement && node.classList.contains('ProseMirror'))
            editors.push(node);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    await pressAt(field, 'önce '.length, 'caretPositionFromPoint');
    expect(document.activeElement === field()).toBe(true);
    expect(field().getAttribute('contenteditable')).toBe('true');
    expect(document.getSelection()?.anchorOffset).toBe('önce '.length);
    expect(editors).toHaveLength(1);
    watch.disconnect();
  });

  test('words kept plain from before open in it as the literal words', async () => {
    const { field, written } = await draw(
      { text: '', format: 'plain' },
      { text: '*yıldız*', format: 'plain' },
    );
    await waitFor(() => {
      expect(field().textContent).toBe('*yıldız*');
      expect(field().getAttribute('contenteditable')).toBe('true');
    });
    expect(written).toEqual([{ text: '\\*yıldız\\*', format: 'markdown' }]);
  });

  test('kept Markdown the editor cannot follow is written in the field for it', async () => {
    const text = '*'.repeat(9_000);
    const { field, written } = await draw(
      { text: '', format: 'markdown' },
      { text, format: 'markdown' },
    );
    await waitFor(() => {
      expect(field().tagName).toBe('TEXTAREA');
    });
    expect(written).toEqual([]);
  });
});
