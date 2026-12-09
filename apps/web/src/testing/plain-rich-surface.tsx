/**
 * The formatted editor's contract over a plain field, for suites that type a description's text: the real surface needs a
 * browser's contenteditable input (Chat's composer suite says why), and has its own tests (`description-editor.test.tsx`).
 * It answers as the editor does: its handle in `input`, `onReady` once it is there, and every typed text through `onChange`.
 */
import { useEffect, useRef } from 'react';
import type { RichEditor, RichInput } from '../features/content/editing/rich-editor';

type Props = React.ComponentProps<typeof RichEditor>;

/** The editor's handle over a textarea: the text and the caret are the field's; formatting is the real editor's to test. */
const handleOver = (field: HTMLTextAreaElement): RichInput => ({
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
});

export const PlainRichSurface = (props: Props): React.JSX.Element => {
  const field = useRef<HTMLTextAreaElement>(null);
  // Made once, as the real editor's view is, with the props of the draw that made it.
  const made = useRef(props);
  useEffect(() => {
    const { input, onReady, autoFocus } = made.current;
    if (field.current === null) return;
    input.current = handleOver(field.current);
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
