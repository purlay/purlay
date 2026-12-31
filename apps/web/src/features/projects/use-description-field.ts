/**
 * Which field an item's description is written in, and how one gives way to the next (D-384): the words as they read until the
 * person reaches them, a field for the text while the editor's code is on its way or cannot hold it, and the formatted editor.
 * What is typed, the caret and the focus go from each to the next in one commit, so no key falls between them.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RichEditor as RichEditorComponent, RichInput } from '../content/editing/rich-editor';
import type { DescriptionText } from './description-editor';
import { carryInto, heldPlain, openingOf } from './description-opening';
import { caretUnder, pressOn, type Press } from './description-press';
import { useEditorCode, type EditorModule } from './use-editor-code';

/**
 * Where the description is written: the editor (on Markdown, the row's own or a plain text converted exactly), or a field for
 * the text itself (a plain text that cannot be converted exactly, or a Markdown text the editor could not hold as written).
 */
interface Surface {
  readonly kind: 'editor' | 'field';
  /** The description as stored, as this place writes it. */
  readonly clean: string;
}

interface DescriptionField {
  readonly input: React.RefObject<RichInput | null>;
  readonly textArea: React.RefObject<HTMLTextAreaElement | null>;
  readonly words: React.RefObject<HTMLDivElement | null>;
  /** What is shown: the words as they read, a field for their text, or the editor. */
  readonly drawn: 'words' | 'field' | 'editor';
  readonly value: string;
  /** Whether the focus is in the description. */
  readonly writing: boolean;
  /** Whether the editor's code could not be fetched. */
  readonly unavailable: boolean;
  /** The editor, once it is there: shown, or being made under what is shown. */
  readonly RichEditor: typeof RichEditorComponent | null;
  /** What the editor being made opens with; `null` once it is made. */
  readonly opensWith: string | null;
  readonly writtenInEditor: (text: string) => void;
  readonly writtenInField: (text: string) => void;
  /** The editor cannot hold the Markdown as it is written. */
  readonly showSource: () => void;
  readonly compose: (composing: boolean) => void;
  readonly entered: () => void;
  /** The focus went; `windowOnly` where it went with the window, and comes back to the same field with it. */
  readonly left: (windowOnly: boolean) => void;
  readonly fetch: () => void;
  readonly pressed: (x: number, y: number) => void;
  readonly reached: () => void;
}

const surfaceOf = (
  source: DescriptionText,
  module: EditorModule | null,
  sourceOnly: boolean,
  maxLength: number,
): Surface => {
  const field: Surface = { kind: 'field', clean: source.text };
  if (module === null) return field;
  if (source.format === 'plain') {
    const converted = heldPlain(module, source.text, maxLength);
    return converted === null ? field : { kind: 'editor', clean: converted };
  }
  // Markdown opens in the editor only where the editor writes it back as it is; any other opens as itself, so a keystroke
  // never rewrites it (the text alone decides, with no time limit in it).
  return sourceOnly || !module.editorWritesAsIs(source.text)
    ? field
    : { kind: 'editor', clean: source.text };
};

/** Gives the focus to the field drawn in the place of what had it, its caret where the press was or at the end. */
const enterField = (field: HTMLTextAreaElement, press: Press | null): void => {
  field.focus();
  const caret = press?.letters ?? field.value.length;
  field.setSelectionRange(caret, caret);
};

export const useDescriptionField = ({
  source,
  draft,
  onChange,
  maxLength,
}: {
  readonly source: DescriptionText;
  readonly draft: DescriptionText | null;
  readonly onChange: (written: DescriptionText | null) => void;
  readonly maxLength: number;
}): DescriptionField => {
  const input = useRef<RichInput | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const words = useRef<HTMLDivElement>(null);
  // Wanted once the field is reached, or there is a draft to show in it. The page being idle only fetches the module, so a
  // press then finds it ready: making the editor costs a long task on a slow machine, paid by whoever edits, not by opening.
  const [wanted, setWanted] = useState(draft !== null);
  const { module, unavailable, fetch, take } = useEditorCode(wanted);
  // The text the person began to write in before the editor's code came; `null` while nobody does.
  const [begun, setBegun] = useState<string | null>(null);
  // Whether a composition is under way in that field: the editor waits for its end, which it would otherwise be.
  const [composing, setComposing] = useState(false);
  // Where the press that reached the field was, until the field that takes the words' place has its caret.
  const press = useRef<Press | null>(null);
  // Whether the formatted editor has taken over: until then what is there before it stays, holding the focus, over it.
  const [ready, setReady] = useState(false);
  // Set when the editor could not hold a Markdown text exactly as written: the field for the Markdown itself shows it.
  const [sourceOnly, setSourceOnly] = useState(false);
  const [writing, setWriting] = useState(false);

  // Written back to what it was, the description is as stored: nothing to save.
  const emit = (next: DescriptionText, clean: string): void => {
    onChange(next.text === clean ? null : next);
  };

  const surface = useMemo(
    () => surfaceOf(source, module, sourceOnly, maxLength),
    [module, source.text, source.format, sourceOnly, maxLength],
  );
  // Reached before its code has come, the description is written in the field it would have without it.
  const waiting = module === null && !unavailable && begun === null;

  // What the editor is made with: what is written by then, in the format of the field it was written in.
  const written = draft?.text ?? source.text;
  const writtenFormat = begun === null ? (draft?.format ?? source.format) : source.format;
  const opening = useMemo(
    () =>
      ready || composing || module === null || surface.kind !== 'editor'
        ? null
        : openingOf(module, { text: written, format: writtenFormat }, begun, maxLength),
    [ready, composing, module, surface.kind, written, writtenFormat, begun, maxLength],
  );
  const making = opening !== null;
  const drawn = ((): DescriptionField['drawn'] => {
    if (waiting || (making && begun === null)) return 'words';
    return surface.kind === 'editor' && ready ? 'editor' : 'field';
  })();

  // The editor is made under what is there before it, and takes over from it in the same commit, before anything is painted or
  // a key can come: the words as typed, the caret, and the focus, unless the person has moved it on meanwhile.
  useLayoutEffect(() => {
    const editor = input.current;
    if (opening === null || editor === null) return;
    const field = textArea.current;
    const focused = document.activeElement;
    if (field !== null && begun !== null) carryInto(editor, opening, field, writtenFormat);
    if (focused !== null && (focused === field || focused === words.current)) editor.focus();
    if (opening.added === null && draft !== null && opening.text !== draft.text)
      emit({ text: opening.text, format: 'markdown' }, surface.clean);
    setReady(true);
    // Once, as the editor is made: `opening` is null from then on.
  }, [opening]);
  // The field drawn in the place of what had the focus takes it, and has its caret where the press was.
  useLayoutEffect(() => {
    if (!writing || drawn === 'words') return;
    const field = textArea.current;
    const at = press.current;
    press.current = null;
    const left = document.activeElement === null || document.activeElement === document.body;
    if (left && field !== null) enterField(field, at);
    else if (left) input.current?.focus();
    if (drawn === 'editor' && at !== null && input.current !== null)
      caretUnder(at, input.current.element);
  }, [drawn, surface.kind]);

  return {
    input,
    textArea,
    words,
    drawn,
    value: draft?.text ?? (drawn === 'editor' ? surface.clean : source.text),
    writing,
    unavailable,
    RichEditor: making || drawn === 'editor' ? (module?.RichEditor ?? null) : null,
    opensWith: opening?.text ?? null,
    writtenInEditor: (text): void => {
      emit({ text, format: 'markdown' }, surface.clean);
    },
    writtenInField: (text): void => {
      emit({ text, format: draft?.format ?? source.format }, source.text);
    },
    showSource: (): void => {
      setSourceOnly(true);
    },
    compose: setComposing,
    entered: (): void => {
      setWriting(true);
    },
    left: (windowOnly): void => {
      setWriting(false);
      // Left before the editor came: the words are drawn as they read again.
      if (!windowOnly) setBegun(null);
    },
    pressed: (x, y): void => {
      if (words.current !== null) press.current = pressOn(words.current, written, x, y);
    },
    fetch,
    reached: (): void => {
      setWanted(true);
      // Its code there, the editor is made at once; else the text is written in a field until it comes.
      if (!take()) setBegun(written);
    },
  };
};
