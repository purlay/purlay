/** The toolbar on the description's heading while it is being written (D-384). */
import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { Icon, type GlyphName } from '../../components/icon';
import { Tooltip } from '../../ui/tooltip';
import { currentPlatformIsMac, formatShortcut } from '../../ui/keys';
import type { MarkdownKind } from '../content/editing/editing-text';

export type ToolKind = Exclude<MarkdownKind, 'table' | 'mention' | 'code'>;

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

/**
 * The description's toolbar: one Tab stop (arrows move along it), each tool's name and key in its tip, pressed while the
 * caret's text has it. Shown while the description is being written; a press never takes the caret out of the text.
 */
export const DescriptionToolbar = ({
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
