/**
 * The formatted editor's contract over a plain field, for suites that type a description's text: the real surface needs a
 * browser's contenteditable input (Chat's composer suite says why), and has its own tests (`description-editor.test.tsx`).
 * It answers as the editor does: its handle in `input`, `onReady` once it is there, and every typed text through `onChange`.
 */
import { itemReferenceMarkdown } from '@purlay/markdown';
import { useEffect, useRef } from 'react';
import type { RichEditor, RichInput } from '../features/content/editing/rich-editor';

type Props = React.ComponentProps<typeof RichEditor>;

/** The editor's handle over a textarea: the text and the caret are the field's; formatting is the real editor's to test. */
const handleOver = (
  field: HTMLTextAreaElement,
  change: (text: string, caret: number) => void,
): RichInput => ({
  element: field,
  get value(): string {
    return field.value;
  },
  get selectionStart(): number {
    return field.selectionStart;
  },
  get selectionEnd(): number {
    return field.selectionEnd;
  },
  get selectedText(): string {
    return field.value.slice(field.selectionStart, field.selectionEnd);
  },
  get empty(): boolean {
    return field.value === '';
  },
  inCode: false,
  focus: (): void => {
    field.focus();
  },
  blur: (): void => {
    field.blur();
  },
  setSelectionRange: (start, end): void => {
    field.setSelectionRange(start, end);
  },
  format: () => false,
  insertText: () => undefined,
  insertLink: () => undefined,
  forSend: () => field.value,
  finishFace: () => undefined,
  loadSource: () => undefined,
  clearFormatting: () => undefined,
  currentLink: () => null,
  removeLink: () => undefined,
  leaveCode: () => undefined,
  // The words before the caret as one block, and a reference written as its stored grammar, as the editor stores it.
  referenceText: (): ReturnType<RichInput['referenceText']> =>
    field.selectionStart === field.selectionEnd
      ? {
          before: field.value.slice(0, field.selectionStart),
          after: field.value.slice(field.selectionStart).split('\n')[0] ?? '',
          atMessageStart: true,
        }
      : null,
  insertReference: (start, id, label): void => {
    const written = `${itemReferenceMarkdown(id, label)} `;
    change(
      field.value.slice(0, start) + written + field.value.slice(field.selectionStart),
      start + written.length,
    );
  },
});

export const PlainRichSurface = (props: Props): React.JSX.Element => {
  const field = useRef<HTMLTextAreaElement>(null);
  // Made once, as the real editor's view is, with the props of the draw that made it.
  const made = useRef(props);
  made.current = props;
  useEffect(() => {
    const { input, onReady, autoFocus } = made.current;
    if (field.current === null) return;
    input.current = handleOver(field.current, (text, caret) => {
      made.current.onChange(text, { start: caret, end: caret });
    });
    if (autoFocus) field.current.focus();
    onReady();
    return (): void => {
      input.current = null;
    };
  }, []);
  return (
    <textarea
      ref={field}
      aria-label={props.label}
      value={props.value}
      onChange={(event) => {
        props.onChange(event.target.value, {
          start: event.target.selectionStart,
          end: event.target.selectionEnd,
        });
      }}
    />
  );
};
