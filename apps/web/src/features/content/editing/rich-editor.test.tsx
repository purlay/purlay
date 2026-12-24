/** Real editor state/DOM adapter, with browser text insertion driven through its public props. */
import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { createRef, type ComponentProps, type RefObject } from 'react';
import * as views from 'prosemirror-view';
import { AllSelection, TextSelection } from 'prosemirror-state';
import { baseKeymap, macBaseKeymap } from 'prosemirror-commands';
import { DOMParser, DOMSerializer } from 'prosemirror-model';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { richSchema, readRichDocument, editorValue, writeRichDocument } from './rich-document';
import type { RichInput } from './rich-editor';
import type { MarkdownKind, Selection } from './editing-text';

const originalViews = { ...views };
const observedViews: views.EditorView[] = [];
// Observe the real view constructor rather than substituting editing, history or DOM behavior.
class ObservedView extends originalViews.EditorView {
  constructor(...args: ConstructorParameters<typeof views.EditorView>) {
    super(...args);
    observedViews.push(this);
  }
}
await mock.module('prosemirror-view', () => ({ ...originalViews, EditorView: ObservedView }));
const { RichEditor } = await import('./rich-editor');
afterAll(async () => {
  await mock.module('prosemirror-view', () => originalViews);
});
installDom();

let restoreSelectionEvents: (() => void) | undefined;
beforeEach(() => {
  // Happy DOM 21 dispatches selectionchange inside Selection.collapse(). Real browsers
  // queue one event per document, after ProseMirror finishes synchronizing the selection.
  // https://w3c.github.io/selection-api/#selectionchange-event
  const dispatch = document.dispatchEvent.bind(document);
  let pending: ReturnType<typeof setTimeout> | undefined;
  let delivering: Event | undefined;
  const intercepted = spyOn(document, 'dispatchEvent').mockImplementation((event) => {
    // Happy DOM calls dispatchEvent again with the same event during propagation.
    if (event.type !== 'selectionchange' || event === delivering) return dispatch(event);
    pending ??= setTimeout(() => {
      pending = undefined;
      delivering = event;
      try {
        dispatch(event);
      } finally {
        delivering = undefined;
      }
    }, 0);
    return true;
  });
  restoreSelectionEvents = (): void => {
    if (pending !== undefined) clearTimeout(pending);
    intercepted.mockRestore();
  };
});
afterEach(() => {
  restoreSelectionEvents?.();
  restoreSelectionEvents = undefined;
  observedViews.length = 0;
});

type Mounted = ReturnType<typeof render> & {
  readonly input: RefObject<RichInput | null>;
  readonly field: RichInput;
  readonly view: views.EditorView;
  readonly changed: string[];
  readonly selected: { selection: Selection; active: ReadonlySet<MarkdownKind> }[];
  readonly fallback: () => void;
  load(text: string, start?: number, end?: number): void;
  text(value: string): void;
  key(key: string, extra?: KeyboardEventInit): void;
  update(next: Partial<ComponentProps<typeof RichEditor>>): void;
};
const mount = (value = '', overrides: Partial<ComponentProps<typeof RichEditor>> = {}): Mounted => {
  const input = createRef<RichInput>();
  const changed: string[] = [];
  const selected: { selection: Selection; active: ReadonlySet<MarkdownKind> }[] = [];
  const fallback = mock((): void => undefined);
  const props: ComponentProps<typeof RichEditor> = {
    value,
    input,
    hidden: false,
    label: 'Write a message',
    description: 'hints',
    placeholder: 'Write here',
    taskLabel: 'Task',
    invalid: false,
    controls: undefined,
    activeDescendant: undefined,
    onChange: (text): void => {
      changed.push(text);
    },
    onSelect: (selection, active): void => {
      selected.push({ selection, active });
    },
    onKeyDown: (): void => undefined,
    onPaste: (): void => undefined,
    onUseSource: fallback,
    onReady: (): void => {
      input.current?.focus();
    },
    bounds: (line) => ({ minimum: line, maximum: line * 10 }),
    className: 'min-w-0 flex-1 overflow-y-auto',
    ...overrides,
  };
  const result = render(<RichEditor {...props} />);
  const field = editorValue(input.current);
  const view = editorValue(observedViews.at(-1));
  const load = (text: string, start = text.length, end = start): void => {
    act(() => {
      field.loadSource(text, { start, end });
    });
  };
  const text = (value: string): void => {
    act(() => {
      const { from, to } = view.state.selection;
      const handled = view.someProp('handleTextInput', (handler) =>
        handler(view, from, to, value, () => view.state.tr.insertText(value, from, to)),
      );
      if (!handled) view.dispatch(view.state.tr.insertText(value));
    });
  };
  const key = (key: string, extra: KeyboardEventInit = {}): void => {
    fireEvent.keyDown(view.dom, { key, ...extra });
  };
  const update = (next: Partial<ComponentProps<typeof RichEditor>>): void => {
    Object.assign(props, next);
    result.rerender(<RichEditor {...props} />);
  };
  return { ...result, input, field, view, changed, selected, fallback, load, text, key, update };
};
const all = ({ view }: Mounted): void => {
  act(() => {
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
  });
};
const mod = (): KeyboardEventInit =>
  baseKeymap === macBaseKeymap ? { metaKey: true } : { ctrlKey: true };

describe('the formatted editor adapter', () => {
  test('queues one selection notification for successive selection updates', async () => {
    const text = document.createTextNode('selection');
    document.body.append(text);
    const selection = editorValue(document.getSelection());
    const observed: number[] = [];
    const recordSelection = (): void => {
      observed.push(selection.anchorOffset);
    };
    document.addEventListener('selectionchange', recordSelection);
    try {
      selection.collapse(text, 0);
      selection.collapse(text, 3);
      expect(observed).toEqual([]);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(observed).toEqual([3]);
    } finally {
      document.removeEventListener('selectionchange', recordSelection);
      text.remove();
    }
  });

  test('keeps labels, selection, focus and external source updates separate from edits', () => {
    const editor = mount('__bold__ and words');
    const { field, view } = editor;
    expect(field.value).toBe('__bold__ and words');
    expect(field.empty).toBe(false);
    expectFocusOn(field.element);
    editor.load('__bold__ and words', 2, 6);
    expect(field.selectedText).toBe('bold');
    expect(field.selectionStart).toBe(2);
    expect(field.selectionEnd).toBe(6);
    expect(editor.selected.at(-1)?.active.has('bold')).toBe(true);
    editor.load('__bold__ and words', 6);
    field.insertText('!');
    expect(view.dom.querySelector('strong')?.textContent).toBe('bold!');
    field.blur();
    expect(document.activeElement === field.element).toBe(false);
    field.focus();
    expectFocusOn(field.element);
    const edits = editor.changed.length;
    editor.update({
      value: 'new **draft**',
      invalid: true,
      label: 'Reply',
      controls: 'names',
      activeDescendant: 'person',
    });
    expect(field.value).toBe('new **draft**');
    expect(editor.changed).toHaveLength(edits);
    expect(view.dom.getAttribute('aria-label')).toBe('Reply');
    expect(view.dom.getAttribute('aria-invalid')).toBe('true');
    expect(view.dom.getAttribute('aria-controls')).toBe('names');
    editor.update({ hidden: true, controls: undefined, activeDescendant: undefined });
    expect(view.dom.hasAttribute('data-composer')).toBe(false);
    editor.update({ hidden: false });
    expect(view.dom.hasAttribute('data-composer')).toBe(true);
    editor.load('');
    expect(field.empty).toBe(true);
    editor.unmount();
    expect(editor.input.current).toBeNull();
  });

  for (const kind of ['bold', 'italic', 'strike', 'inlineCode'] as const) {
    test(`toggles ${kind} over a selection and at an empty caret`, () => {
      const editor = mount('one two');
      editor.load('one two', 0, 3);
      expect(editor.field.format(kind)).toBe(true);
      expect(editor.selected.at(-1)?.active.has(kind)).toBe(true);
      editor.field.clearFormatting();
      expect(editor.field.value).toBe('one two');
      editor.load('one two');
      editor.field.format(kind);
      editor.field.insertText('!');
      expect(editor.view.state.doc.lastChild?.lastChild?.marks).toHaveLength(1);
    });
  }

  test('block commands preserve words, switch list kinds and lift existing wrappers', () => {
    const editor = mount('one\n\ntwo');
    for (const kind of ['bullets', 'numbers', 'tasks'] as const) {
      editor.load('one\n\ntwo');
      all(editor);
      expect(editor.field.format(kind)).toBe(true);
      expect(editor.view.state.doc.textContent).toBe('onetwo');
      expect(editor.selected.at(-1)?.active.has(kind)).toBe(true);
      const switched = kind === 'bullets' ? 'numbers' : 'bullets';
      editor.field.format(switched);
      expect(editor.view.state.doc.textContent).toBe('onetwo');
      editor.field.format(switched);
      expect(editor.view.state.doc.firstChild?.type.name).toBe('paragraph');
    }
    editor.load('a quote');
    editor.field.format('quote');
    expect(editor.view.state.doc.firstChild?.type.name).toBe('blockquote');
    editor.field.format('quote');
    expect(editor.view.state.doc.firstChild?.type.name).toBe('paragraph');
    editor.field.format('code');
    expect(editor.field.inCode).toBe(true);
    editor.field.leaveCode();
    expect(editor.field.inCode).toBe(false);
    expect(editor.view.state.doc.firstChild?.textContent).toBe('a quote');
    for (const kind of ['table', 'link', 'mention'] as const)
      expect(editor.field.format(kind)).toBe(false);
  });

  test('tasks expose their text label and accept click, Enter and Space', () => {
    const editor = mount('- [ ] do this');
    const checkbox = editorValue(editor.view.dom.querySelector<HTMLElement>('[data-task-box]'));
    expect(checkbox.getAttribute('aria-label')).toBe('Task: do this');
    fireEvent.click(checkbox);
    expect(editor.field.value).toContain('[x]');
    fireEvent.keyDown(editorValue(editor.view.dom.querySelector('[data-task-box]')), { key: ' ' });
    expect(editor.field.value).toContain('[ ]');
    fireEvent.keyDown(editorValue(editor.view.dom.querySelector('[data-task-box]')), {
      key: 'Enter',
    });
    expect(editor.field.value).toContain('[x]');
    fireEvent.click(editor.view.dom);
    expect(editor.view.state.doc.textContent).toBe('do this');
  });

  test('editing and removing a link keeps styled text and creates a single undo step', () => {
    const editor = mount('[**label**](https://old.example)');
    editor.load('[**label**](https://old.example)', 4);
    expect(editor.field.currentLink()?.label).toBe('label');
    editor.field.insertLink('label', 'https://new.example');
    expect(editor.view.dom.querySelector('a')?.getAttribute('href')).toBe('https://new.example/');
    expect(editor.view.dom.querySelector('strong')?.textContent).toBe('label');
    editor.field.removeLink();
    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.view.dom.querySelector('strong')?.textContent).toBe('label');
    editor.key('z', mod());
    expect(editor.field.currentLink()?.address).toBe('https://new.example/');
    editor.key('z', { ...mod(), shiftKey: true });
    expect(editor.field.currentLink()).toBeNull();
    editor.field.removeLink();
    editor.field.insertLink('', 'javascript:alert(1)');
    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  test('removing a web link survives sending and reopening the draft', () => {
    const url = 'https://example.com/channel';
    const source = `[${url}](${url})`;
    const editor = mount(source);
    editor.load(source, 5);
    editor.field.removeLink();
    const unlinked = editor.field.value;
    editor.load(unlinked, 5);
    expect(editor.field.currentLink()).toBeNull();
    expect(editor.field.forSend()).toBe(unlinked);
    expect(
      readRichDocument(unlinked).firstChild?.firstChild?.marks.map((mark) => mark.type.name),
    ).toEqual(['unlinked']);
  });

  test('a typed or pasted channel URL is sent as a link with punctuation outside it', () => {
    const url = 'https://purlay.app/w/mess/c/707f8a31-d58c-4d90-b9a2-b4223ae128af';
    const editor = mount('');
    const data = new DataTransfer();
    data.setData('text/plain', url);
    fireEvent.paste(editor.view.dom, { clipboardData: data });
    editor.field.insertText(', then https://example.com/path?q=1.');
    const doc = readRichDocument(editor.field.forSend());
    const links: string[] = [];
    doc.descendants((node) => {
      if (node.isText && richSchema.marks.link.isInSet(node.marks))
        links.push(
          String(node.marks.find((mark) => mark.type === richSchema.marks.link)?.attrs['href']),
        );
    });
    expect(links).toEqual([url, 'https://example.com/path?q=1']);
    expect(doc.textContent).toBe(`${url}, then https://example.com/path?q=1.`);
  });

  test('plain clipboard text never imports HTML and the composer may intercept a paste', () => {
    const paste = mock(
      (event: Parameters<ComponentProps<typeof RichEditor>['onPaste']>[0]): void => {
        expect(typeof event.currentTarget.value).toBe('string');
        if (event.clipboardData.getData('text/plain') === 'handled') event.preventDefault();
      },
    );
    const editor = mount('', { onPaste: paste });
    const data = new DataTransfer();
    data.setData('text/plain', 'one\r\ntwo');
    data.setData('text/html', '<script>alert(1)</script>');
    fireEvent.paste(editor.view.dom, { clipboardData: data });
    expect(editor.view.state.doc.textContent).toBe('one\ntwo');
    expect(editor.view.dom.querySelector('script')).toBeNull();
    data.setData('text/plain', 'handled');
    fireEvent.paste(editor.view.dom, { clipboardData: data });
    expect(editor.view.state.doc.textContent).toBe('one\ntwo');
    fireEvent.paste(editor.view.dom);
    expect(paste).toHaveBeenCalledTimes(2);
  });

  test('keyboard interception carries modifier flags and can prevent bubbling', () => {
    const key = mock(
      (event: Parameters<ComponentProps<typeof RichEditor>['onKeyDown']>[0]): void => {
        expect(event.currentTarget.value).toBe('words');
        expect(event.code).toBe('KeyQ');
        event.preventDefault();
        event.stopPropagation();
      },
    );
    const editor = mount('words', { onKeyDown: key });
    editor.key('q', { code: 'KeyQ', shiftKey: true, ctrlKey: true, altKey: true });
    expect(key).toHaveBeenCalledTimes(1);
  });

  for (const [before, next, tag] of [
    ['**word*', '*', 'strong'],
    ['*word', '*', 'em'],
    ['_word', '_', 'em'],
    ['~~word~', '~', 's'],
    ['`word', '`', 'code'],
  ] as const) {
    test(`native text input recognizes ${before + next}`, () => {
      const editor = mount();
      editor.view.dispatch(editor.view.state.tr.insertText(before));
      editor.text(next);
      expect(editor.view.dom.querySelector(tag)?.textContent).toBe('word');
      editor.key('Backspace');
      expect(editor.view.state.doc.textContent).toBe(before + next);
      expect(editor.view.dom.querySelector(tag)).toBeNull();
    });
  }

  for (const [prefix, expected] of [
    ['>', 'blockquote'],
    ['-', 'bullet_list'],
    ['3.', 'ordered_list'],
    ['```ts', 'code_block'],
    ['```', 'code_block'],
    ['##', 'heading'],
  ] as const) {
    test(`native space starts a ${expected} after ${prefix}`, () => {
      const editor = mount();
      editor.view.dispatch(editor.view.state.tr.insertText(prefix));
      editor.text(' ');
      expect(editor.view.state.doc.firstChild?.type.name).toBe(expected);
    });
  }

  for (const [prefix, language] of [
    ['```', null],
    ['```ts', 'ts'],
  ] as const) {
    test(`Enter after ${prefix} opens a code block and is not handed on to send`, () => {
      const onKeyDown = mock((): void => undefined);
      const editor = mount('', { onKeyDown });
      editor.view.dispatch(editor.view.state.tr.insertText(prefix));
      editor.key('Enter');
      expect(onKeyDown).not.toHaveBeenCalled();
      expect(editor.view.state.doc.firstChild?.type.name).toBe('code_block');
      expect(editor.view.state.doc.firstChild?.attrs['language']).toBe(language);
      expect(editor.view.state.doc.textContent).toBe('');
      expect(editor.field.inCode).toBe(true);
    });
  }

  test('Enter after backticks that are not a whole fence line is the composer’s to handle', () => {
    const onKeyDown = mock((): void => undefined);
    const editor = mount('', { onKeyDown });
    editor.view.dispatch(editor.view.state.tr.insertText('see ```'));
    editor.key('Enter');
    expect(editor.view.state.doc.firstChild?.type.name).toBe('paragraph');
    act(() => {
      const { tr } = editor.view.state;
      editor.view.dispatch(
        tr
          .delete(1, tr.doc.content.size - 1)
          .insertText('```', 1)
          .setSelection(TextSelection.create(tr.doc, 2)),
      );
    });
    editor.key('Enter');
    expect(editor.view.state.doc.firstChild?.type.name).toBe('paragraph');
    expect(onKeyDown).toHaveBeenCalledTimes(2);
  });

  test('emoticons convert on input or send, with immediate Backspace undo and code protection', () => {
    const editor = mount('hello :)');
    editor.text(' ');
    expect(editor.view.state.doc.textContent).toBe('hello 🙂 ');
    expect(editor.field.forSend()).toBe('hello 🙂');
    editor.load(':D');
    editor.field.finishFace();
    expect(editor.field.value).toBe('😄');
    editor.view.dispatch(editor.view.state.tr.setStoredMarks([]));
    editor.key('Backspace');
    expect(editor.field.value).toBe(':D');
    editor.field.finishFace();
    editor.load('different draft');
    editor.key('Backspace');
    expect(editor.field.value).toBe('different draft');
    editor.load('plain words');
    editor.field.finishFace();
    expect(editor.field.value).toBe('plain words');
    editor.load('```\n:D\n```');
    editor.field.finishFace();
    expect(editor.field.forSend()).toBe('```\n:D\n```');
    editor.load('`:D`', 2);
    editor.field.finishFace();
    expect(editor.view.state.doc.textContent).toBe(':D');
    editor.load('**hello**', 2, 7);
    editor.field.finishFace();
    expect(editor.view.state.doc.textContent).toBe('hello');
    editor.load('end :D');
    expect(editor.field.forSend()).toBe('end 😄');
    editor.load('hello');
    editor.text(' ');
    expect(editor.view.state.doc.textContent).toBe('hello ');
  });

  test('Shift+Enter preserves code, breaks paragraphs and continues after a table', () => {
    const editor = mount('line');
    editor.key('Enter', { shiftKey: true });
    expect(editor.view.state.doc.firstChild?.lastChild?.type.name).toBe('hard_break');
    editor.load('```\ncode\n```');
    editor.key('Enter', { shiftKey: true });
    expect(editor.view.state.doc.firstChild?.textContent).toBe('code\n');
    editor.load('| A | B |\n|---|---|\n| a | b |', 3);
    editor.key('Tab');
    editor.key('Tab', { shiftKey: true });
    editor.key('Enter', { shiftKey: true });
    expect(editor.view.state.doc.lastChild?.type.name).toBe('paragraph');
    editor.field.insertText('after');
    expect(editor.view.state.doc.lastChild?.textContent).toBe('after');
  });

  test('list Enter, indentation and empty-item exit keep the editing document valid', () => {
    const editor = mount('- one\n- two');
    editor.key('Tab');
    expect(editor.view.state.selection.$from.depth).toBeGreaterThan(3);
    editor.key('Tab', { shiftKey: true });
    expect(editor.view.state.selection.$from.depth).toBe(3);
    editor.key('Enter');
    expect(editor.view.state.doc.firstChild?.childCount).toBe(3);
    editor.key('Enter', { shiftKey: true });
    expect(editor.view.state.doc.lastChild?.type.name).toBe('paragraph');
    expect(readRichDocument(editor.field.value).textContent).toBe('onetwo');
  });

  test('DOM import rejects unsafe links and retains structured task/table/code content', () => {
    const editor = mount('');
    const html = document.createElement('div');
    html.innerHTML =
      '<h2>Title</h2><p><b>bold</b><i>italic</i><del>gone</del><code>code</code><br><a href="javascript:bad">unsafe</a><a href="https://example.com">safe</a><span data-empty-link="javascript:bad"></span><span data-empty-link="https://example.com"></span></p><hr><pre data-language="ts"><code>let a = 1;</code></pre><ul><li data-task><span data-task-box aria-checked="true">☑</span><div><p>done</p></div></li><li><p>normal</p></li></ul><table><tr><th style="text-align:center">A</th><td>B</td></tr></table>';
    const doc = DOMParser.fromSchema(richSchema).parse(html);
    const target = document.createElement('div');
    target.append(DOMSerializer.fromSchema(richSchema).serializeFragment(doc.content));
    expect(target.querySelector('h2')?.textContent).toBe('Title');
    expect(target.querySelectorAll('a')).toHaveLength(1);
    expect(target.querySelector('[data-empty-link]')?.getAttribute('data-empty-link')).toBe(
      'https://example.com/',
    );
    expect(target.querySelector('[data-task-box]')?.getAttribute('aria-checked')).toBe('true');
    expect(target.querySelector('pre')?.getAttribute('data-language')).toBe('ts');
    expect(writeRichDocument(doc).text).not.toContain('javascript:bad');
    editor.view.dispatch(
      editor.view.state.tr.replaceWith(0, editor.view.state.doc.content.size, doc.content),
    );
    expect(editor.view.dom.querySelector('table')).not.toBeNull();
    expect(() => editorValue(null)).toThrow('schema');
    expect(() => {
      editorValue(undefined);
    }).toThrow('schema');
  });
});

describe('a reference to a work item in the formatted editor (D-393)', () => {
  const ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const OTHER = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
  const stored = `[WEB-12](purlay:item/${ID})`;
  const references = (editor: Mounted): { id: unknown; label: unknown }[] => {
    const found: { id: unknown; label: unknown }[] = [];
    editor.view.state.doc.descendants((node) => {
      if (node.type === richSchema.nodes.item_reference)
        found.push({ id: node.attrs['id'], label: node.attrs['label'] });
    });
    return found;
  };

  test('says the words before the caret, whether they start the message, and nothing in code', () => {
    const editor = mount('first\n\nsee #che');
    expect(editor.field.referenceText()).toEqual({
      before: 'see #che',
      after: '',
      atMessageStart: false,
    });
    editor.load('#che and more', 4);
    expect(editor.field.referenceText()).toEqual({
      before: '#che',
      after: ' and more',
      atMessageStart: true,
    });
    editor.load('`code #che`', 9);
    expect(editor.field.referenceText()).toBeNull();
    editor.load('```\n#che\n```', 8);
    expect(editor.field.referenceText()).toBeNull();
    editor.load('one two', 0, 3);
    expect(editor.field.referenceText()).toBeNull();
  });

  test('a choice replaces the trigger with one chip and a space, stored as the id and the key alone', () => {
    const editor = mount('see #che');
    act(() => {
      editor.field.insertReference(4, ID, 'WEB-12');
    });
    // The space after it waits for the next word; kept in the draft as the editor keeps an edge's space, dropped at send.
    expect(editor.field.value).toBe(`see ${stored}[ ]()`);
    expect(editor.changed.at(-1)).toBe(`see ${stored}[ ]()`);
    expect(editor.field.forSend()).toBe(`see ${stored}`);
    expect(references(editor)).toEqual([{ id: ID, label: 'WEB-12' }]);
    // Drawn as the chip's stand-in where no workspace is: the label, one unit the caret cannot enter.
    const chip = editorValue(editor.view.dom.querySelector<HTMLElement>('[data-editor-reference]'));
    expect(chip.getAttribute('contenteditable')).toBe('false');
    expect(chip.textContent).toContain('WEB-12');
    // Before words that follow, no second space.
    editor.load('#che rest', 4);
    act(() => {
      editor.field.insertReference(0, ID, 'WEB-12');
    });
    expect(editor.field.value).toBe(`${stored} rest`);
  });

  test('Backspace after a chip and Delete before one take all of it; ⌘Z brings it back', () => {
    const editor = mount(`a ${stored} b`);
    editor.load(editor.field.value, `a ${stored}`.length);
    editor.key('Backspace');
    expect(references(editor)).toEqual([]);
    expect(editor.view.state.doc.textContent).toBe('a  b');
    editor.key('z', mod());
    expect(references(editor)).toHaveLength(1);
    editor.load(editor.field.value, 2);
    editor.key('Delete');
    expect(references(editor)).toEqual([]);
    expect(editor.view.state.doc.textContent).toBe('a  b');
  });

  test('a chip chosen and then taken by Backspace comes back with one ⌘Z, not the words it replaced', () => {
    const editor = mount('see #che');
    act(() => {
      editor.field.insertReference(4, ID, 'WEB-12');
    });
    // The caret after the space the choice wrote: Backspace takes the space, then the chip.
    act(() => {
      editor.view.dispatch(
        editor.view.state.tr.delete(
          editor.view.state.selection.from - 1,
          editor.view.state.selection.from,
        ),
      );
    });
    editor.key('Backspace');
    expect(references(editor)).toEqual([]);
    editor.key('z', mod());
    expect(references(editor)).toEqual([{ id: ID, label: 'WEB-12' }]);
    expect(editor.view.state.doc.textContent).not.toContain('#che');
  });

  test('the arrow keys step over a chip in one step', () => {
    const editor = mount(`a ${stored} b`);
    // The caret just after the chip: paragraph start (1) + "a " (2) + the chip (1).
    act(() => {
      editor.view.dispatch(
        editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 4)),
      );
    });
    editor.key('ArrowLeft');
    expect(editor.view.state.selection.from).toBe(3);
    expect(editor.view.state.selection.empty).toBe(true);
    editor.key('ArrowRight');
    expect(editor.view.state.selection.from).toBe(4);
  });

  test('a copy puts the stored reference in the words and the label alone in the HTML, never more', () => {
    const editor = mount(`see ${stored} now`);
    // The title the page resolved and drew into the chip is the page's: the copy is made from the document alone.
    const title = document.createElement('span');
    title.textContent = 'Fix login';
    editor.view.dom.querySelector('[data-editor-reference]')?.append(title);
    all(editor);
    const copied = editor.view.serializeForClipboard(editor.view.state.selection.content());
    expect(copied.text).toBe(`see ${stored} now`);
    expect(copied.dom.innerHTML).toContain('WEB-12');
    expect(copied.dom.innerHTML).toContain(ID);
    expect(copied.dom.innerHTML).not.toContain('Fix login');
    expect(copied.text).not.toContain('Fix login');
  });

  test('a paste of stored references makes chips, with each label made one safe line', () => {
    const editor = mount('');
    const data = new DataTransfer();
    data.setData(
      'text/plain',
      `see [WEB-12](purlay:item/${ID}) and [PAY\u0007‮-7](purlay:item/${OTHER})\nnext`,
    );
    fireEvent.paste(editor.view.dom, { clipboardData: data });
    expect(references(editor)).toEqual([
      { id: ID, label: 'WEB-12' },
      { id: OTHER, label: 'PAY-7' },
    ]);
    expect(editor.field.value).toBe(
      `see [WEB-12](purlay:item/${ID}) and [PAY-7](purlay:item/${OTHER})  \nnext`,
    );
  });

  test('a pasted address of an item the author may see becomes its chip; any other stays words', async () => {
    let answer: string | null = 'WEB-12';
    const editor = mount('', {
      itemLinks: {
        idOf: (text) =>
          text.trim() === `https://purlay.test/w/a/projects/none?item=${ID}` ? ID : null,
        labelOf: () => Promise.resolve(answer),
      },
    });
    const paste = (words: string): void => {
      const data = new DataTransfer();
      data.setData('text/plain', words);
      fireEvent.paste(editor.view.dom, { clipboardData: data });
    };
    paste(`https://purlay.test/w/a/projects/none?item=${ID}`);
    await act(async () => {
      await Promise.resolve();
    });
    expect(references(editor)).toEqual([{ id: ID, label: 'WEB-12' }]);
    answer = null;
    editor.load('');
    paste(`https://purlay.test/w/a/projects/none?item=${ID}`);
    await act(async () => {
      await Promise.resolve();
    });
    expect(references(editor)).toEqual([]);
    expect(editor.view.state.doc.textContent).toBe(
      `https://purlay.test/w/a/projects/none?item=${ID}`,
    );
  });

  test('a label read back from the editor’s own HTML is one safe line too', () => {
    const html = document.createElement('div');
    html.innerHTML = `<p><span data-item-reference="${ID}" data-label="WEB&#10;12&#8238;">x</span></p>`;
    const doc = DOMParser.fromSchema(richSchema).parse(html);
    const node = doc.firstChild?.firstChild;
    expect(node?.attrs['label']).toBe('WEB 12');
    expect(writeRichDocument(doc).text).toBe(`[WEB 12](purlay:item/${ID})`);
  });
});
