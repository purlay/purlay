/**
 * A real Enter pressed close behind a composition, in Safari (a dead key's `â`, then send).
 *
 * WebKit ends an IME composition *before* it reports the Enter that ended it, so ProseMirror, where the browser
 * is Safari, hands no key handler any Enter within 200 ms of `compositionend`: ours is not asked, and the browser
 * adds a line. The two can be told apart: a key an input method took is reported as 229, never as Enter's 13
 * (WebKit, `EventHandler.cpp`, `CompositionEventKeyCode`). So a 13 the editor was not asked about is asked here.
 */
import { Plugin, type PluginView } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

const ENTER_KEY_CODE = 13;

/**
 * What is read of the key. `keyCode` is declared here because the DOM's types call it deprecated and offer nothing
 * in its place: `key` and `code` say Enter for both of these.
 */
interface EnterPress {
  readonly key: string;
  readonly keyCode: number;
  readonly isComposing: boolean;
}

const isRealEnter = (press: EnterPress): boolean =>
  press.key === 'Enter' && press.keyCode === ENTER_KEY_CODE && !press.isComposing;

/**
 * What ProseMirror does with an Enter it does hand on: the editor's own handler, then the keymaps where that leaves
 * it, and in either case no line from the browser (`capturekeys.ts` takes every Enter).
 */
const askAsUsual = (view: EditorView, event: KeyboardEvent): void => {
  view.someProp('handleDOMEvents', (handlers) => {
    handlers.keydown?.(view, event);
    return event.defaultPrevented;
  });
  if (!event.defaultPrevented) view.someProp('handleKeyDown', (handle) => handle(view, event));
  event.preventDefault();
};

/** The plugin that hands such an Enter on. */
export const enterAfterComposition = (): Plugin => {
  let asked: Event | null = null;
  return new Plugin({
    props: {
      handleDOMEvents: {
        keydown: (_view, event): boolean => {
          asked = event;
          return false;
        },
      },
    },
    view: (view): PluginView => {
      // One level above the editor, so this hears a key after ProseMirror has had it.
      const parent = view.dom.parentElement;
      const handOn = (event: KeyboardEvent): void => {
        if (event.target !== view.dom || event === asked || event.defaultPrevented) return;
        if (isRealEnter(event)) askAsUsual(view, event);
      };
      parent?.addEventListener('keydown', handOn);
      return {
        // Taken with the editor it was made for.
        destroy: (): void => {
          parent?.removeEventListener('keydown', handOn);
        },
      };
    },
  });
};
