/** Where the browser says it is Safari, a real Enter close behind a composition still reaches the editor's handlers. */
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { Schema, type DOMOutputSpec } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { installDom } from '../../../testing/dom';

installDom();
const vendor = Object.getOwnPropertyDescriptor(navigator, 'vendor');
Object.defineProperty(navigator, 'vendor', {
  configurable: true,
  get: () => 'Apple Computer, Inc.',
});
// ProseMirror reads the vendor as it is loaded.
const { EditorView } = await import('prosemirror-view');
const { enterAfterComposition } = await import('./enter-after-composition');

afterAll(() => {
  if (vendor === undefined) Reflect.deleteProperty(navigator, 'vendor');
  else Object.defineProperty(navigator, 'vendor', vendor);
});

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { toDOM: (): DOMOutputSpec => ['p', 0] },
    text: {},
  },
});

let mounted: InstanceType<typeof EditorView> | undefined;
afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.replaceChildren();
});

/** An editor that has just ended a composition, with what its handlers were asked. */
interface Composed {
  readonly view: InstanceType<typeof EditorView>;
  readonly handled: string[];
  readonly mapped: string[];
}

/** Who takes the key: the editor's own handler, a keymap, or neither. */
const justComposed = (takenBy: 'handler' | 'keymap' | 'nobody'): Composed => {
  const handled: string[] = [];
  const mapped: string[] = [];
  const host = document.body.appendChild(document.createElement('div'));
  const view = new EditorView(host, {
    state: EditorState.create({ schema, plugins: [enterAfterComposition()] }),
    handleDOMEvents: {
      keydown: (_view, event): boolean => {
        handled.push(event.key);
        if (takenBy === 'handler') event.preventDefault();
        return event.defaultPrevented;
      },
    },
    handleKeyDown: (_view, event): boolean => {
      mapped.push(event.key);
      return takenBy === 'keymap';
    },
  });
  mounted = view;
  view.dom.dispatchEvent(new CompositionEvent('compositionstart'));
  view.dom.dispatchEvent(new CompositionEvent('compositionend'));
  return { view, handled, mapped };
};

const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

const ENTER = { key: 'Enter', keyCode: 13 };
/** What WebKit reports for the Enter an input method took. */
const TAKEN_BY_THE_INPUT_METHOD = { key: 'Enter', keyCode: 229 };
const LETTER = { key: 'a', keyCode: 65 };

describe('an Enter close behind a composition', () => {
  test('a real one is asked of the editor’s handler, once', () => {
    const { view, handled, mapped } = justComposed('handler');
    expect(press(view.dom, ENTER).defaultPrevented).toBe(true);
    expect(handled).toEqual(['Enter']);
    expect(mapped).toEqual([]);
  });

  test('and of the keymaps where the handler leaves it', () => {
    const { view, handled, mapped } = justComposed('keymap');
    expect(press(view.dom, ENTER).defaultPrevented).toBe(true);
    expect(handled).toEqual(['Enter']);
    expect(mapped).toEqual(['Enter']);
  });

  test('one nobody takes adds no line either, as any Enter in the editor', () => {
    const { view, mapped } = justComposed('nobody');
    expect(press(view.dom, ENTER).defaultPrevented).toBe(true);
    expect(mapped).toEqual(['Enter']);
  });

  test('the one an input method took, or one still composing, is asked of nobody', () => {
    const { view, handled, mapped } = justComposed('handler');
    press(view.dom, TAKEN_BY_THE_INPUT_METHOD);
    press(view.dom, { ...ENTER, isComposing: true });
    expect(handled).toEqual([]);
    expect(mapped).toEqual([]);
  });

  test('a key from something inside the editor is left where it is', () => {
    const { view, handled } = justComposed('handler');
    const inside = view.dom.appendChild(document.createElement('button'));
    press(inside, ENTER);
    expect(handled).toEqual([]);
  });

  test('a key ProseMirror does hand on is not asked a second time', () => {
    const { view, handled } = justComposed('nobody');
    press(view.dom, LETTER);
    expect(handled).toEqual(['a']);
  });
});
