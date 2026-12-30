/**
 * The formatted editor's code for a description (D-384): fetched once the page is idle, or as soon as the field is wanted, and
 * given at once where it is there already.
 */
import { useEffect, useState } from 'react';
import type { RichEditor as RichEditorComponent } from '../content/editing/rich-editor';
import type {
  editorWritesAsIs as EditorWritesAsIs,
  plainAsMarkdown as PlainAsMarkdown,
} from '../content/editing/plain-text';
import { fetchEditorChunks } from './description-editor-chunks';

/** The editor and the conversion of a plain text, one chunk asked for when the field is first needed. */
export interface EditorModule {
  readonly RichEditor: typeof RichEditorComponent;
  readonly plainAsMarkdown: typeof PlainAsMarkdown;
  readonly editorWritesAsIs: typeof EditorWritesAsIs;
}
let loaded: EditorModule | null = null;
const loadEditor = async (): Promise<EditorModule> => {
  if (loaded !== null) return loaded;
  const [editor, plain] = await fetchEditorChunks();
  loaded = {
    RichEditor: editor.RichEditor,
    plainAsMarkdown: plain.plainAsMarkdown,
    editorWritesAsIs: plain.editorWritesAsIs,
  };
  return loaded;
};

/** How long a page may stay busy before the field is made anyway, where the browser has no idle callback to say so. */
const IDLE_FALLBACK_MS = 600;
/** Runs `work` once the page is idle; gives back how to call it off. */
const whenIdle = (work: () => void): (() => void) => {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(work, { timeout: IDLE_FALLBACK_MS * 2 });
    return (): void => {
      window.cancelIdleCallback(handle);
    };
  }
  const handle = window.setTimeout(work, IDLE_FALLBACK_MS);
  return (): void => {
    window.clearTimeout(handle);
  };
};

export const useEditorCode = (
  wanted: boolean,
): {
  readonly module: EditorModule | null;
  /** The code could not be fetched (offline, a deploy between): the text is written in a field instead. */
  readonly unavailable: boolean;
  readonly fetch: () => void;
  /** Takes the code now where it is there; false where it is still to come. */
  readonly take: () => boolean;
} => {
  const [module, setModule] = useState<EditorModule | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(
    () =>
      whenIdle(() => {
        void loadEditor();
      }),
    [],
  );
  useEffect(() => {
    if (!wanted || module !== null) return;
    let live = true;
    loadEditor().then(
      (made) => {
        if (live) setModule(made);
      },
      () => {
        if (live) setUnavailable(true);
      },
    );
    return (): void => {
      live = false;
    };
  }, [wanted, module]);
  return {
    module,
    unavailable,
    fetch: (): void => {
      void loadEditor();
    },
    take: (): boolean => {
      setModule(loaded);
      return loaded !== null;
    },
  };
};
