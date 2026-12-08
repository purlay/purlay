/**
 * An item's description, written formatted (D-384): the editor Chat's composer writes with (`content/editing/rich-editor.tsx`),
 * so bold, lists, links and code look as they will be read, and the text kept is the Markdown the renderer reads. Nothing new
 * is stored: the description stays one text, its limit the same.
 *
 * - **A toolbar** on the heading's row while it is being written (bold, italic, strikethrough, code, lists, a checklist, a
 *   quote, a link), each with the key Chat uses (⌘B, ⌘I, ⌘⇧X, ⌘E, ⌘⇧8, ⌘⇧7, ⌘⇧9, ⌘⇧U). A press keeps the caret in the text,
 *   and nothing below moves as it appears.
 * - **Leaving it** is one event for the whole of it (text, toolbar, link dialog): the description's own save on leaving
 *   (`item-description.tsx`) runs once, when the focus goes elsewhere, not when it moves to the toolbar.
 * - **A text the editor cannot hold exactly as it is written** is shown in the plain field instead, never rewritten unasked.
 * - **Paste is plain words**: the editor inserts the clipboard's text, never its HTML.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { Icon, type GlyphName } from '../../components/icon';
import { Tooltip } from '../../ui/tooltip';
import { currentPlatformIsMac, formatShortcut } from '../../ui/keys';
import { formatKey, type MarkdownKind } from '../content/editing/editing-text';
import type { RichEditor as RichEditorComponent, RichInput } from '../content/editing/rich-editor';
import type { EditorLink } from '../content/editing/rich-editing';
import { DescriptionLink } from './description-link';

// The editor's chunk, asked for once: as the description first draws, and again (from the module cache) by `lazy`.
const loadEditor = (): Promise<{ readonly RichEditor: typeof RichEditorComponent }> =>
  import('../content/editing/rich-editor');
const RichEditor = lazy(() => loadEditor().then((module) => ({ default: module.RichEditor })));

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

/** The surface's look, the plain field's and the formatted one's alike: the panel's quiet text that fills under the pointer. */
const surfaceClasses = 'block w-full text-prose text-ink-secondary';

type ToolKind = Exclude<MarkdownKind, 'table' | 'mention' | 'code'>;

/** The toolbar's tools in their groups: how text looks, how it is laid out, and a link. */
const TOOLS: readonly (readonly {
  readonly kind: ToolKind;
  readonly glyph: GlyphName;
  readonly label:
    | 'composer.bold'
    | 'composer.italic'
    | 'composer.strike'
    | 'composer.inlineCode'
    | 'composer.bullets'
    | 'composer.numbers'
    | 'composer.tasks'
    | 'composer.quote'
    | 'composer.link';
  /** The key that does the same in the text, as Chat's composer reads it (`formatKey`); none for a checklist. */
  readonly keys: string | null;
}[])[] = [
  [
    { kind: 'bold', glyph: 'bold', label: 'composer.bold', keys: 'Mod+B' },
    { kind: 'italic', glyph: 'italic', label: 'composer.italic', keys: 'Mod+I' },
    { kind: 'strike', glyph: 'strike', label: 'composer.strike', keys: 'Mod+Shift+X' },
    { kind: 'inlineCode', glyph: 'inline-code', label: 'composer.inlineCode', keys: 'Mod+E' },
  ],
  [
    { kind: 'bullets', glyph: 'bullet-list', label: 'composer.bullets', keys: 'Mod+Shift+8' },
    { kind: 'numbers', glyph: 'numbered-list', label: 'composer.numbers', keys: 'Mod+Shift+7' },
    { kind: 'tasks', glyph: 'task-list', label: 'composer.tasks', keys: null },
    { kind: 'quote', glyph: 'quote', label: 'composer.quote', keys: 'Mod+Shift+9' },
  ],
  [{ kind: 'link', glyph: 'link', label: 'composer.link', keys: 'Mod+Shift+U' }],
];

/** What a link asked for is put round: the words selected, and the link the caret was in. */
interface Linking {
  readonly selection: string;
  readonly existing: EditorLink | null;
}

export const DescriptionEditor = ({
  heading,
  value,
  onChange,
  onLeave,
  label,
  placeholder,
  invalid,
  describedBy,
  onEscape,
  framed = false,
}: {
  /** The section's heading, which the toolbar sits beside. */
  readonly heading: React.ReactNode;
  readonly value: string;
  readonly onChange: (text: string) => void;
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
}): React.JSX.Element => {
  const { t } = useI18n();
  const input = useRef<RichInput | null>(null);
  // Set when the editor could not hold the text exactly as written: the plain field shows it instead.
  const [plain, setPlain] = useState(false);
  const [active, setActive] = useState<ReadonlySet<MarkdownKind>>(new Set());
  const [writing, setWriting] = useState(false);
  // In a form the editor is made when the person first reaches the field, not as the dialog opens: making it is the costliest
  // part of the dialog's first frames on a slow machine (measured on 5 000 items at 4× CPU). In the panel it is made at once.
  const [awake, setAwake] = useState(!framed);
  const [wokenByPerson, setWokenByPerson] = useState(false);
  const wake = (): void => {
    if (awake) return;
    setWokenByPerson(true);
    setAwake(true);
  };
  const [linking, setLinking] = useState<Linking | null>(null);
  // Asked for as the panel opens, so the editor is there by the time a click reaches the description.
  useEffect(() => {
    void loadEditor();
  }, []);

  const run = (kind: ToolKind): void => {
    const editor = input.current;
    if (editor === null) return;
    if (kind === 'link') {
      setLinking({ selection: editor.selectedText, existing: editor.currentLink() });
      return;
    }
    editor.format(kind);
  };

  const plainField = (
    <textarea
      aria-label={label}
      value={value}
      placeholder={placeholder}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      className={cn(
        surfaceClasses,
        'field-sizing-content min-h-touch resize-none bg-transparent outline-none placeholder:text-ink-tertiary',
      )}
    />
  );

  return (
    // The description is left when the focus goes outside all of it; moving between its text and its toolbar is not leaving.
    <div
      data-description=""
      onFocus={() => {
        setWriting(true);
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        // The link dialog took the focus to ask: the description is still being written.
        if (linking !== null) return;
        setWriting(false);
        onLeave();
      }}
    >
      {/* On a phone the toolbar takes a row of its own under the heading while the text is written. */}
      <div
        className={cn(
          'flex items-center gap-2 max-phone:flex-wrap',
          framed ? 'mb-1-5' : 'mb-2-5 min-h-control',
        )}
      >
        {heading}
        {!plain && (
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
          'transition duration-hover ease-standard',
          framed
            ? // In a form, a field like its neighbours: their fill and edge, the accent edge while written in.
              'rounded-md border-hairline border-table-border bg-field px-2-5 py-1-5 hover:border-edge-strong focus-within:border-accent focus-within:bg-table-surface focus-within:shadow-input-focus'
            : // In the panel, the panel's quiet text, filled under the pointer as the title is.
              '-mx-1-5 rounded-md px-1-5 hover:bg-table-hover focus-within:bg-table-surface focus-within:shadow-title-focus',
          // Too long is said in red, and stays red while it is written in: never the focus's blue.
          invalid &&
            (framed
              ? 'border-pill-red-dot focus-within:border-pill-red-dot'
              : 'shadow-title-error-inset focus-within:shadow-title-error-inset'),
        )}
      >
        {plain ? (
          plainField
        ) : !awake ? (
          // The field as it will be, until it is reached: a focus or a press makes the editor there and gives it the caret.
          <div
            role="textbox"
            aria-label={label}
            aria-multiline="true"
            aria-describedby={describedBy}
            aria-invalid={invalid ? true : undefined}
            tabIndex={0}
            onFocus={wake}
            onPointerDown={wake}
            className={cn(
              surfaceClasses,
              'min-h-16 cursor-text py-1-5 whitespace-pre-wrap outline-none',
              value === '' && 'text-ink-tertiary',
            )}
          >
            {value === '' ? placeholder : value}
          </div>
        ) : (
          <Suspense
            fallback={
              <p className={cn(surfaceClasses, 'm-0 min-h-touch whitespace-pre-wrap')}>{value}</p>
            }
          >
            <RichEditor
              value={value}
              input={input}
              hidden={false}
              autoFocus={wokenByPerson}
              label={label}
              description={describedBy ?? ''}
              placeholder={placeholder}
              taskLabel={t('composer.tasks')}
              invalid={invalid}
              controls={undefined}
              activeDescendant={undefined}
              onChange={(text) => {
                onChange(text);
              }}
              onSelect={(_selection, formats) => {
                setActive(formats);
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' &&
                  !event.nativeEvent.isComposing &&
                  onEscape !== undefined
                ) {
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
              onUseSource={() => {
                setPlain(true);
              }}
              onReady={() => undefined}
              bounds={framed ? FORM_BOUNDS : PANEL_BOUNDS}
              className={cn(surfaceClasses, 'min-w-0 overflow-y-auto py-1-5 scrollbar-thin')}
            />
          </Suspense>
        )}
      </div>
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

/**
 * The description's toolbar: one Tab stop (arrows move along it), each tool's name and key in its tip, pressed while the
 * caret's text has it. Shown while the description is being written; a press never takes the caret out of the text.
 */
const DescriptionToolbar = ({
  shown,
  keepRow,
  active,
  onRun,
  label,
}: {
  readonly shown: boolean;
  /** On a phone, whether its row is kept while it is out of sight: in the panel, so the text does not move; not in a form. */
  readonly keepRow: boolean;
  readonly active: ReadonlySet<MarkdownKind>;
  readonly onRun: (kind: ToolKind) => void;
  readonly label: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const mac = currentPlatformIsMac();
  const [stop, setStop] = useState<ToolKind>('bold');
  return (
    <div
      role="toolbar"
      aria-label={label}
      aria-orientation="horizontal"
      aria-hidden={shown ? undefined : true}
      // Out of sight while nobody writes, so the panel reads calm; it fades in beside the heading as the text takes the focus.
      className={cn(
        'ml-auto flex items-center gap-0-5 transition-opacity duration-hover ease-standard motion-reduce:transition-none max-phone:order-last max-phone:ml-0 max-phone:w-full max-phone:flex-wrap',
        // On a phone its row is kept (out of sight and out of reach), so the text does not move as the keyboard opens.
        shown
          ? 'opacity-100'
          : cn(
              'pointer-events-none opacity-0',
              keepRow ? 'max-phone:invisible' : 'max-phone:hidden',
            ),
      )}
      onKeyDown={(event) => {
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
        const at = buttons.findIndex((button) => button === document.activeElement);
        const to: Record<string, number> = {
          ArrowRight: (at + 1) % buttons.length,
          ArrowLeft: (at - 1 + buttons.length) % buttons.length,
          Home: 0,
          End: buttons.length - 1,
        };
        const index = to[event.key];
        if (index === undefined) return;
        event.preventDefault();
        buttons[index]?.focus();
      }}
    >
      {TOOLS.map((group, at) => (
        <div key={group[0]?.kind} className="flex items-center gap-0-5">
          {at > 0 && (
            <span
              aria-hidden="true"
              className="mx-1 h-4 border-l-hairline border-table-divider max-phone:hidden"
            />
          )}
          {group.map((tool) => {
            const pressed = active.has(tool.kind);
            return (
              <Tooltip
                key={tool.kind}
                look="slip"
                side="top"
                content={t(tool.label)}
                {...(tool.keys === null
                  ? {}
                  : { shortcut: formatShortcut(tool.keys, mac).join(mac ? '' : '+') })}
              >
                <button
                  type="button"
                  aria-label={t(tool.label)}
                  aria-pressed={tool.kind === 'link' ? undefined : pressed}
                  tabIndex={shown && tool.kind === stop ? 0 : -1}
                  onFocus={() => {
                    setStop(tool.kind);
                  }}
                  // The caret stays in the text: the press formats where it is, and the text is not left.
                  onMouseDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    onRun(tool.kind);
                  }}
                  className={cn(
                    'press-icon inline-grid size-control shrink-0 place-items-center rounded-md transition-colors duration-hover ease-standard max-phone:size-touch',
                    pressed
                      ? 'bg-accent-subtle text-accent-text'
                      : 'text-ink-secondary hover:bg-button-hover hover:text-ink active:bg-button-press',
                  )}
                >
                  <Icon name={tool.glyph} size="md" />
                </button>
              </Tooltip>
            );
          })}
        </div>
      ))}
    </div>
  );
};
