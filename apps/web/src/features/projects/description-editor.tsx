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
 *   did. The field reached keeps the focus, and hands it on to the editor when it has come.
 * - **A toolbar** on the heading's row while it is being written (bold, italic, strikethrough, code, lists, a checklist, a
 *   quote, a link), each with the key Chat uses (⌘B, ⌘I, ⌘⇧X, ⌘E, ⌘⇧8, ⌘⇧7, ⌘⇧9, ⌘⇧U). A press keeps the caret in the text.
 * - **Leaving it** is one event for the whole of it (text, toolbar, link dialog): the description's save on leaving
 *   (`item-description.tsx`) runs once, when the focus goes elsewhere.
 * - **Paste is plain words**: the editor inserts the clipboard's text, never its HTML.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { itemReferencesOf, parseMarkdown } from '@purlay/markdown';
import type { WorkItemBodyFormat } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { Icon, type GlyphName } from '../../components/icon';
import { Tooltip } from '../../ui/tooltip';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { currentPlatformIsMac, formatShortcut } from '../../ui/keys';
import { formatKey, type MarkdownKind } from '../content/editing/editing-text';
import type { RichEditor as RichEditorComponent, RichInput } from '../content/editing/rich-editor';
import type { EditorLink } from '../content/editing/rich-editing';
import type {
  editorWritesAsIs as EditorWritesAsIs,
  plainAsMarkdown as PlainAsMarkdown,
} from '../content/editing/plain-text';
import { MarkdownText } from './markdown-text';
import { useItemPicker } from '../content/references/item-picker';
import { referenceTrigger } from '../content/references/reference-trigger';
import { useItemLinks } from '../content/references/use-item-links';
import { DescriptionLink } from './description-link';
import { fetchEditorChunks } from './description-editor-chunks';
import { characters } from './work-item-text';

/** The editor and the conversion of a plain text, one chunk asked for when the field is first needed. */
interface EditorModule {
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

/** Whether an event began on a reference's chip in the words (D-391), which is a way to the item and not into the field. */
const onReference = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('[data-item-reference]') !== null;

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

/** A description as written, or as the person is writing it: its text, and how that text is written. */
export interface DescriptionText {
  readonly text: string;
  readonly format: WorkItemBodyFormat;
}

/**
 * Where the description is written: the editor (on Markdown, the row's own or a plain text converted exactly), the plain
 * field (a plain text that cannot be converted exactly), or the field for the Markdown itself (a Markdown text the editor
 * could not hold as written).
 */
type Surface =
  | { readonly kind: 'editor'; readonly clean: string }
  | { readonly kind: 'plain'; readonly clean: string }
  | { readonly kind: 'source'; readonly clean: string };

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
  const input = useRef<RichInput | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const standIn = useRef<HTMLDivElement>(null);
  const [module, setModule] = useState<EditorModule | null>(null);
  // Wanted once the field is reached, or there is a draft to show in it. The page being idle only fetches the module, so a
  // press then finds it ready: making the editor costs a long task on a slow machine, paid by whoever edits, not by opening.
  const [wanted, setWanted] = useState(draft !== null);
  // Whether the field the person reached had the focus when the editor came: then the editor takes it on.
  const handOn = useRef(false);
  // Whether the formatted editor has made its view: until then the stand-in stays, holding the focus, over it.
  const [ready, setReady] = useState(false);
  // Set when the editor's code could not be fetched (offline, a deploy between): the text is written in a field instead.
  const [unavailable, setUnavailable] = useState(false);
  // Set when the editor could not hold a Markdown text exactly as written: the field for the Markdown itself shows it.
  const [sourceOnly, setSourceOnly] = useState(false);
  const [active, setActive] = useState<ReadonlySet<MarkdownKind>>(new Set());
  const [writing, setWriting] = useState(false);
  const [linking, setLinking] = useState<Linking | null>(null);
  // Moved on every change of the text or the caret, so what is typed before the caret is read again (D-393).
  const [, setCaretMoves] = useState(0);
  const pickerId = useId();
  const itemLinks = useItemLinks();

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
    const reached = (): boolean =>
      standIn.current !== null && document.activeElement === standIn.current;
    loadEditor().then(
      (made) => {
        if (!live) return;
        handOn.current = reached();
        setModule(made);
      },
      () => {
        if (!live) return;
        handOn.current = reached();
        setUnavailable(true);
      },
    );
    return (): void => {
      live = false;
    };
  }, [wanted, module]);

  const surface = useMemo((): Surface | null => {
    if (unavailable)
      return { kind: source.format === 'plain' ? 'plain' : 'source', clean: source.text };
    if (module === null) return null;
    // Markdown opens in the editor only where the editor writes it back as it is; any other opens as itself, so a keystroke
    // never rewrites it (the text alone decides, with no time limit in it).
    if (source.format === 'markdown')
      return sourceOnly || !module.editorWritesAsIs(source.text)
        ? { kind: 'source', clean: source.text }
        : { kind: 'editor', clean: source.text };
    const converted = module.plainAsMarkdown(source.text);
    return converted === null || characters(converted) > maxLength
      ? { kind: 'plain', clean: source.text }
      : { kind: 'editor', clean: converted };
  }, [module, unavailable, source.text, source.format, sourceOnly, maxLength]);
  // The focus is never left with nothing to hold it while the field changes, where a key pressed then would land on the page.
  // The formatted editor takes it from the stand-in as its view is made (`onReady`), the stand-in still there; a text field
  // takes it in the commit that drew it. Neither takes it when the person has moved it on meanwhile.
  const standInShown = surface === null || (surface.kind === 'editor' && !ready);
  useLayoutEffect(() => {
    if (!handOn.current || standInShown) return;
    handOn.current = false;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    if (textArea.current === null) input.current?.focus();
    else textArea.current.focus();
  }, [standInShown, surface?.kind]);

  const run = (kind: ToolKind): void => {
    const editor = input.current;
    if (editor === null) return;
    if (kind === 'link') {
      setLinking({ selection: editor.selectedText, existing: editor.currentLink() });
      return;
    }
    editor.format(kind);
  };

  const value = draft?.text ?? surface?.clean ?? source.text;
  // The item picker (D-393), in the formatted editor only: a `#`, a key's start or `/item` before the caret. It opens below
  // the text, where a description has room; choosing keeps the focus in the description, so nothing is left.
  const editing = surface?.kind === 'editor' && ready && writing;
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
  // Written back to what it was, the description is as stored: nothing to save.
  const emit = (written: DescriptionText): void => {
    onChange(surface !== null && written.text === surface.clean ? null : written);
  };

  const textField = (format: WorkItemBodyFormat): React.JSX.Element => (
    <textarea
      aria-label={label}
      value={value}
      placeholder={placeholder}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      ref={textArea}
      onChange={(event) => {
        emit({ text: event.target.value, format });
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || onEscape === undefined)
          return;
        event.preventDefault();
        onEscape();
      }}
      className={cn(
        surfaceClasses,
        'field-sizing-content min-h-touch resize-none bg-transparent outline-none placeholder:text-ink-tertiary',
      )}
    />
  );

  // The description as it reads, until the editor is made: a press or the focus asks for it there.
  const standInField = (
    <div
      ref={standIn}
      role="textbox"
      aria-label={label}
      aria-multiline="true"
      aria-describedby={describedBy}
      aria-invalid={invalid ? true : undefined}
      tabIndex={0}
      data-description-stand-in=""
      // A reference's chip is the item's own way in (D-391): a press or the focus on it opens the item, not the editor.
      onFocus={(event) => {
        if (onReference(event.target)) return;
        setWanted(true);
      }}
      // A press only fetches: the field changes on the focus the press gives it. Changed as the press begins, the stand-in
      // would be gone before the press focuses it, and the focus would land on the page instead of the editor.
      onPointerDown={(event) => {
        if (onReference(event.target)) return;
        void loadEditor();
      }}
      className={cn(
        surfaceClasses,
        'cursor-text py-2 outline-none [&_a:not([data-item-reference])]:pointer-events-none',
        value === '' && 'text-ink-tertiary',
      )}
    >
      {/* As tall as the editor that takes its place (its line's height inside the same padding), so nothing moves. */}
      <div className={cn('min-h-touch', framed && 'min-h-16')}>
        {value === '' ? (
          placeholder
        ) : (draft?.format ?? source.format) === 'markdown' ? (
          <MarkdownText text={value} />
        ) : (
          <span className="whitespace-pre-wrap">{value}</span>
        )}
      </div>
    </div>
  );

  // The stand-in until the field it stands for is there.
  let field: React.JSX.Element = standInField;
  if (surface?.kind === 'plain') {
    field = textField('plain');
  } else if (surface?.kind === 'source') {
    field = textField('markdown');
  } else if (surface?.kind === 'editor' && module !== null) {
    const { RichEditor } = module;
    const editor = (
      <RichEditor
        value={value}
        input={input}
        hidden={false}
        autoFocus={false}
        label={label}
        description={describedBy ?? ''}
        placeholder={placeholder}
        taskLabel={t('composer.tasks')}
        invalid={invalid}
        controls={picker.controls}
        activeDescendant={picker.activeDescendant}
        itemLinks={itemLinks}
        onChange={(text) => {
          emit({ text, format: 'markdown' });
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
        onUseSource={() => {
          setSourceOnly(true);
        }}
        onReady={() => {
          if (standIn.current !== null && document.activeElement === standIn.current)
            input.current?.focus();
          setReady(true);
        }}
        bounds={framed ? FORM_BOUNDS : PANEL_BOUNDS}
        className={cn(surfaceClasses, 'min-w-0 overflow-y-auto py-2 scrollbar-thin')}
      />
    );
    // Being made, the editor lies unseen under the stand-in, which keeps the focus until the editor can take it.
    field = ready ? (
      editor
    ) : (
      <>
        {standInField}
        <div className="pointer-events-none absolute inset-0 opacity-0">{editor}</div>
      </>
    );
  }
  const formatted = surface?.kind === 'editor';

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
        // The stand-in giving its focus on to the editor that took its place is not leaving.
        if (event.target === standIn.current && event.relatedTarget === null) return;
        setWriting(false);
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
        {formatted && (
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
        {field}
        {picker.popover}
        {/* There while the editor is written in, so a list's count is heard when it comes. */}
        {formatted && (
          <VisuallyHidden role="status" aria-live="polite">
            {editing ? picker.announcement : ''}
          </VisuallyHidden>
        )}
      </div>
      {unavailable && (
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
                      ? // The accent edge makes pressed read by more than hue: the tint alone is 1.09–1.19:1 against the bar (audit 2 L6).
                        'border-hairline border-accent bg-accent-subtle text-accent-text'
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
