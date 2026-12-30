/**
 * An item's description, written formatted (D-384): the editor Chat's composer writes with (`content/editing/rich-editor.tsx`),
 * so bold, lists, links and code look as they will be read, and the text kept is the Markdown the renderer reads.
 *
 * - **How it is written is the row's** (`bodyFormat`). A `markdown` description opens in the editor as it is. A `plain` one,
 *   written before the editor, opens as its literal words, converted by the editor's own writer where that is exact
 *   (`content/editing/plain-text.ts`); where it is not, or the converted text would be over the limit, it opens in the plain
 *   field and stays plain. Opened and left untouched, nothing changes.
 * - **Made when it is needed**: until the person reaches the field (a press, Tab) it is drawn as it reads; its module is
 *   fetched once the page is idle, and the editor made only then, so opening the panel or the New item dialog costs what it
 *   did. Reached before its code has come, it is written in a field for the text itself, and the editor takes over its words,
 *   its caret and the focus when it can (`description-opening.ts`); a press puts the caret where it was (`description-press.ts`).
 * - **A toolbar** on the heading's row while it is being written (bold, italic, strikethrough, code, lists, a checklist, a
 *   quote, a link), each with the key Chat uses (⌘B, ⌘I, ⌘⇧X, ⌘E, ⌘⇧8, ⌘⇧7, ⌘⇧9, ⌘⇧U). A press keeps the caret in the text.
 * - **Leaving it** is one event for the whole of it (text, toolbar, link dialog): the description's save on leaving
 *   (`item-description.tsx`) runs once, when the focus goes elsewhere.
 * - **Paste is plain words**: the editor inserts the clipboard's text, never its HTML.
 */
import { useId, useMemo, useState } from 'react';
import { itemReferencesOf, parseMarkdown } from '@purlay/markdown';
import type { WorkItemBodyFormat } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { formatKey, type MarkdownKind } from '../content/editing/editing-text';
import type { EditorLink } from '../content/editing/rich-editing';
import { useItemPicker } from '../content/references/item-picker';
import { referenceTrigger } from '../content/references/reference-trigger';
import { useItemLinks } from '../content/references/use-item-links';
import { DescriptionLink } from './description-link';
import { DescriptionToolbar, type ToolKind } from './description-toolbar';
import { DescriptionTextField, DescriptionWords, surfaceClasses } from './description-fields';
import { useDescriptionField } from './use-description-field';

/**
 * The fewest lines the field shows: in a form, room to write (an empty field is a place, not a line); in the panel, one line,
 * so an empty description does not push the sections under it down.
 */
const FORM_LINES = 3;
const PANEL_LINES = 1;
/** The share of the window it grows to before it scrolls inside itself. */
const VIEWPORT_SHARE = 0.6;
const boundsOf =
  (lines: number) =>
  (line: number, viewport: number): { readonly minimum: number; readonly maximum: number } => {
    const minimum = line * lines;
    return { minimum, maximum: Math.max(minimum, viewport * VIEWPORT_SHARE) };
  };
const FORM_BOUNDS = boundsOf(FORM_LINES);
const PANEL_BOUNDS = boundsOf(PANEL_LINES);

/** What a link asked for is put round: the words selected, and the link the caret was in. */
interface Linking {
  readonly selection: string;
  readonly existing: EditorLink | null;
}

/** A description as written, or as the person is writing it: its text, and how that text is written. */
export interface DescriptionText {
  readonly text: string;
  readonly format: WorkItemBodyFormat;
}

export const DescriptionEditor = ({
  heading,
  source,
  draft,
  onChange,
  onLeave,
  label,
  placeholder,
  invalid,
  describedBy,
  onEscape,
  framed = false,
  maxLength,
}: {
  /** The section's heading, which the toolbar sits beside. */
  readonly heading: React.ReactNode;
  /** The description as stored. */
  readonly source: DescriptionText;
  /** What the person has written, until it is saved; `null` while the description is as stored. */
  readonly draft: DescriptionText | null;
  /** What the person wrote; `null` when it is the description as stored again (written back to it, or never changed). */
  readonly onChange: (written: DescriptionText | null) => void;
  /** The focus left the description (not for its toolbar or its link dialog). */
  readonly onLeave: () => void;
  readonly label: string;
  readonly placeholder: string;
  readonly invalid: boolean;
  readonly describedBy: string | undefined;
  /**
   * Escape in the text: what holds the description closes (the item panel, as Escape anywhere in it does). The editor's own
   * Escape (select the block around the caret) would otherwise take it, and the panel stayed open under a description.
   */
  readonly onEscape?: () => void;
  /** Drawn as a form's field (the New item dialog), not as the panel's quiet text. */
  readonly framed?: boolean;
  /** The most characters the text may be: a plain text whose conversion would be longer stays plain. */
  readonly maxLength: number;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [active, setActive] = useState<ReadonlySet<MarkdownKind>>(new Set());
  const field = useDescriptionField({ source, draft, onChange, maxLength });
  const { input, value, drawn, writing } = field;
  const [linking, setLinking] = useState<Linking | null>(null);
  // Moved on every change of the text or the caret, so what is typed before the caret is read again (D-393).
  const [, setCaretMoves] = useState(0);
  const pickerId = useId();
  const itemLinks = useItemLinks();

  const run = (kind: ToolKind): void => {
    const editor = input.current;
    if (editor === null) return;
    if (kind === 'link') {
      setLinking({ selection: editor.selectedText, existing: editor.currentLink() });
      return;
    }
    editor.format(kind);
  };

  // The item picker (D-393), in the formatted editor only: a `#`, a key's start or `/item` before the caret. It opens below
  // the text, where a description has room; choosing keeps the focus in the description, so nothing is left.
  const editing = drawn === 'editor' && writing;
  const referenceWords = editing ? (input.current?.referenceText() ?? null) : null;
  const references = useMemo(
    () => (editing ? itemReferencesOf(parseMarkdown(value)).length : 0),
    [editing, value],
  );
  const picker = useItemPicker({
    listId: pickerId,
    // `/item` is chat's command; a description opens the picker with `#` and a key's start.
    trigger:
      referenceWords === null
        ? null
        : referenceTrigger({ ...referenceWords, atMessageStart: false }),
    references,
    placement: 'below',
    onChoose: (item, label, chosen) => {
      input.current?.insertReference(chosen.start, item.id, label);
    },
  });
  const said = { label, placeholder, invalid, describedBy };
  let editor: React.JSX.Element | null = null;
  if (field.RichEditor !== null) {
    const { RichEditor } = field;
    editor = (
      <RichEditor
        value={field.opensWith ?? value}
        input={input}
        hidden={false}
        label={label}
        description={describedBy ?? ''}
        placeholder={placeholder}
        taskLabel={t('composer.tasks')}
        invalid={invalid}
        controls={picker.controls}
        activeDescendant={picker.activeDescendant}
        itemLinks={itemLinks}
        onChange={(text) => {
          field.writtenInEditor(text);
        }}
        onSelect={(_selection, formats) => {
          setActive(formats);
          setCaretMoves((moves) => moves + 1);
        }}
        onKeyDown={(event) => {
          // The picker's keys first: its Esc closes it, not the panel.
          if (!event.nativeEvent.isComposing && picker.handleKey(event)) return;
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && onEscape !== undefined) {
            event.preventDefault();
            onEscape();
            return;
          }
          const asked = formatKey(event.nativeEvent);
          if (asked === null || asked === 'preview' || asked === 'table' || asked === 'code')
            return;
          event.preventDefault();
          run(asked);
        }}
        onPaste={() => undefined}
        onUseSource={field.showSource}
        onReady={() => undefined}
        bounds={framed ? FORM_BOUNDS : PANEL_BOUNDS}
        className={cn(surfaceClasses, 'min-w-0 overflow-y-auto py-2 scrollbar-thin')}
      />
    );
  }

  return (
    // The description is left when the focus goes outside all of it; moving between its text and its toolbar is not leaving.
    <div
      data-description=""
      onFocus={field.entered}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        // The link dialog took the focus to ask: the description is still being written.
        if (linking !== null) return;
        field.left(event.relatedTarget === null && document.activeElement === event.target);
        onLeave();
      }}
    >
      {/* On a phone the toolbar takes a row of its own under the heading while the text is written. */}
      <div
        className={cn(
          'flex items-center gap-2 max-phone:flex-wrap',
          framed ? 'mb-2' : 'mb-3 min-h-control',
        )}
      >
        {heading}
        {drawn === 'editor' && (
          <DescriptionToolbar
            shown={writing}
            keepRow={!framed}
            active={active}
            onRun={run}
            label={t('composer.format')}
          />
        )}
      </div>
      <div
        className={cn(
          'relative transition duration-hover ease-standard',
          framed
            ? // In a form, a field like its neighbours: their fill and edge, the accent edge while written in.
              'rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-field px-3 py-1 hover:border-field-edge-hover hover:border-b-field-edge-bottom focus-within:border-accent focus-within:bg-table-surface focus-within:shadow-input-focus'
            : // In the panel, the panel's quiet text, filled under the pointer as the title is.
              '-mx-1-5 rounded-md px-1-5 hover:bg-table-hover focus-within:bg-table-surface focus-within:shadow-title-focus',
          // Too long is said in red, and stays red while it is written in: never the focus's blue.
          invalid &&
            (framed
              ? 'border-pill-red-dot focus-within:border-pill-red-dot'
              : 'shadow-title-error-inset focus-within:shadow-title-error-inset'),
        )}
      >
        {drawn === 'words' && (
          <DescriptionWords
            ref={field.words}
            {...said}
            text={value}
            format={draft?.format ?? source.format}
            framed={framed}
            onFetch={field.fetch}
            onPress={field.pressed}
            onReach={field.reached}
          />
        )}
        {drawn === 'field' && (
          <DescriptionTextField
            framed={framed}
            ref={field.textArea}
            {...said}
            text={value}
            onChange={field.writtenInField}
            onComposing={field.compose}
            onEscape={onEscape}
          />
        )}
        {editor !== null && (
          // One place for the editor being made and made, so it is drawn once.
          <div
            className={cn(drawn !== 'editor' && 'pointer-events-none absolute inset-0 opacity-0')}
          >
            {editor}
          </div>
        )}
        {picker.popover}
        {/* There while the editor is written in, so a list's count is heard when it comes. */}
        {drawn === 'editor' && (
          <VisuallyHidden role="status" aria-live="polite">
            {editing ? picker.announcement : ''}
          </VisuallyHidden>
        )}
      </div>
      {field.unavailable && (
        <p role="status" className="m-0 mt-1 text-pill-small text-ink-tertiary">
          {t('projects.panel.description.editorUnavailable')}
        </p>
      )}
      {linking !== null && (
        <DescriptionLink
          selection={linking.selection}
          existing={linking.existing}
          onInsert={(words, address) => {
            setLinking(null);
            input.current?.insertLink(words, address);
          }}
          onRemove={() => {
            setLinking(null);
            input.current?.removeLink();
          }}
          onClose={() => {
            setLinking(null);
            input.current?.focus();
          }}
        />
      )}
    </div>
  );
};
