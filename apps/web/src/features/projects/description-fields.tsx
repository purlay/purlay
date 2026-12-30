/**
 * What a description is drawn as beside its formatted editor (D-384): the words as they read, which make a field of themselves
 * when they are reached, and the field for the text itself.
 */
import { cn } from '../../ui/cn';
import type { DescriptionText as Written } from './description-editor';
import { MarkdownText } from './markdown-text';

/** Whether an event began on a reference's chip in the words (D-391), which is a way to the item and not into the field. */
const onReference = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('[data-item-reference]') !== null;

/** The surface's look, the plain field's and the formatted one's alike: the panel's quiet text that fills under the pointer. */
export const surfaceClasses = 'block w-full text-prose text-ink-secondary';

interface Said {
  readonly text: string;
  readonly label: string;
  readonly placeholder: string;
  readonly invalid: boolean;
  readonly describedBy: string | undefined;
}

/** The description as it reads, until it is reached: a press or the focus asks for a field there. */
export const DescriptionWords = ({
  ref,
  text,
  format,
  label,
  placeholder,
  invalid,
  describedBy,
  framed,
  onFetch,
  onPress,
  onReach,
}: Said & {
  readonly ref: React.Ref<HTMLDivElement>;
  readonly format: Written['format'];
  readonly framed: boolean;
  /** A press began: a field will be wanted. */
  readonly onFetch: () => void;
  /** Pressed at a point of the window, just before the focus the press gives. */
  readonly onPress: (x: number, y: number) => void;
  readonly onReach: () => void;
}): React.JSX.Element => (
  <div
    ref={ref}
    role="textbox"
    aria-label={label}
    aria-multiline="true"
    aria-describedby={describedBy}
    aria-invalid={invalid ? true : undefined}
    tabIndex={0}
    data-description-stand-in=""
    // A reference's chip is the item's own way in (D-391): a press or the focus on it opens the item, not the editor.
    onFocus={(event) => {
      if (!onReference(event.target)) onReach();
    }}
    onMouseDown={(event) => {
      if (!onReference(event.target)) onPress(event.clientX, event.clientY);
    }}
    // A press only fetches: the field changes on the focus the press gives it. Changed as the press begins, the words
    // would be gone before the press focuses them, and the focus would land on the page instead of the field.
    onPointerDown={(event) => {
      if (!onReference(event.target)) onFetch();
    }}
    className={cn(
      surfaceClasses,
      'cursor-text py-2 outline-none [&_a:not([data-item-reference])]:pointer-events-none',
      text === '' && 'text-ink-tertiary',
    )}
  >
    {/* As tall as the editor that takes its place (its line's height inside the same padding), so nothing moves. */}
    <div className={cn('min-h-touch', framed && 'min-h-16')}>
      {text === '' ? (
        placeholder
      ) : format === 'markdown' ? (
        <MarkdownText text={text} />
      ) : (
        <span className="whitespace-pre-wrap">{text}</span>
      )}
    </div>
  </div>
);

/** The field for the text itself: a plain text, or Markdown as it is written. */
export const DescriptionTextField = ({
  ref,
  text,
  label,
  placeholder,
  invalid,
  describedBy,
  framed,
  onChange,
  onComposing,
  onEscape,
}: Said & {
  readonly ref: React.Ref<HTMLTextAreaElement>;
  readonly framed: boolean;
  readonly onChange: (text: string) => void;
  /** A composition began or ended. */
  readonly onComposing: (composing: boolean) => void;
  readonly onEscape: (() => void) | undefined;
}): React.JSX.Element => (
  <textarea
    ref={ref}
    aria-label={label}
    value={text}
    placeholder={placeholder}
    aria-invalid={invalid ? true : undefined}
    aria-describedby={describedBy}
    onChange={(event) => {
      onChange(event.target.value);
    }}
    onCompositionStart={() => {
      onComposing(true);
    }}
    onCompositionEnd={() => {
      onComposing(false);
    }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || onEscape === undefined) return;
      event.preventDefault();
      onEscape();
    }}
    className={cn(
      surfaceClasses,
      // As tall as the words it takes the place of, and the text where theirs is.
      'box-content field-sizing-content min-h-touch resize-none bg-transparent py-2 outline-none placeholder:text-ink-tertiary',
      framed && 'min-h-16',
    )}
  />
);
