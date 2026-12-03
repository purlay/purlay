/** The item panel's property fields (`item-panel.tsx`): a property's row, the title, a day, an estimate. */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { estimateParts, readEstimate } from './estimate';
import { Face } from './parts/face';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import { shortDay } from './health-words';
import { titleProblem } from './work-item-text';

/** Focus fell to the page: nothing in it holds it. */
export const focusFell = (): boolean => {
  const held = document.activeElement;
  return held === null || held === document.body || !held.isConnected;
};

/** Minutes as the design writes them: 6h, 1h 30m, 45m. */
export const timeWords = (t: ReturnType<typeof useI18n>['t'], total: number): string => {
  const { hours, minutes: rest } = estimateParts(total);
  if (hours === 0) return t('projects.panel.minutes', { minutes: rest });
  return rest === 0
    ? t('projects.panel.hours', { hours })
    : t('projects.panel.hoursMinutes', { hours, minutes: rest });
};

/** A property's row: its name with its glyph in the 112px column, its value beside it. */
export const Prop = ({
  glyph,
  label,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="flex">
    <dt className="flex h-8 w-props-label shrink-0 items-center gap-2 text-control font-normal text-ink-secondary max-phone:w-props-label-narrow">
      <WorkGlyph name={glyph} size="sm" />
      {label}
    </dt>
    <dd className="m-0 flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-2">{children}</dd>
  </div>
);

/** A property's value that opens its choices: the design's quiet button, its fill only under the pointer. */
// On a phone each takes a finger's 40, over the row's own height (polish v5.2).
export const propButtonClasses =
  'max-phone:relative max-phone:after:absolute max-phone:after:-inset-1-5 -ml-2 inline-flex min-h-7 items-center gap-2 rounded-segment px-2 py-0-5 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover data-[state=open]:bg-table-hover';

/** The amber note beside a field another person changed. */
export const ChangedChip = ({
  name,
  username,
}: {
  readonly name: string;
  readonly username: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="inline-flex h-5-5 animate-fade-in items-center gap-1-5 rounded-pill bg-pill-amber-bg pr-2 pl-1 text-pill text-pill-amber-ink">
      <Face name={name} username={username} size="xs" />
      {t('projects.panel.changedBy', { name })}
    </span>
  );
};

/** The title, changed in place: Enter or leaving the field saves it, Escape puts it back. */
export const TitleField = ({
  item,
  onChange,
}: {
  readonly item: SnapshotItem;
  readonly onChange: (title: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  useEffect(() => {
    setTitle(item.title);
  }, [item.title]);
  const problem = titleProblem(title);
  const save = (): void => {
    if (problem !== null || title.trim() === item.title) {
      if (problem !== null) setTitle(item.title);
      return;
    }
    onChange(title.trim());
  };
  return (
    <label className="block">
      <VisuallyHidden>{t('projects.items.editTitle')}</VisuallyHidden>
      <textarea
        rows={1}
        value={title}
        spellCheck={false}
        onChange={(event) => {
          setTitle(event.target.value.replace(/[\r\n]+/g, ' '));
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape' && title !== item.title) {
            event.stopPropagation();
            setTitle(item.title);
          }
        }}
        className="-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 py-0-5 text-panel-title text-ink outline-none transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus"
      />
    </label>
  );
};

/** The design's quiet value button that opens a field in its place, and gives focus back when the field closes. */
const usePropEditor = (): {
  readonly editing: boolean;
  readonly open: () => void;
  readonly close: () => void;
  readonly button: React.RefObject<HTMLButtonElement | null>;
} => {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const open = useCallback((): void => {
    setEditing(true);
  }, []);
  useEffect(() => {
    if (editing || !returning.current) return;
    returning.current = false;
    // The field took focus away with it: the value it was opened from takes it back, unless the person went elsewhere.
    if (focusFell()) button.current?.focus();
  }, [editing]);
  return {
    editing,
    open,
    close: (): void => {
      returning.current = true;
      setEditing(false);
    },
    button,
  };
};

/** A day of the item, changed in place: a click opens the date field; Enter or leaving it saves, Escape puts it back. */
export const DayField = ({
  label,
  day,
  readOnly,
  late,
  after,
  onChange,
  asked,
}: {
  readonly label: string;
  readonly day: string | null;
  readonly readOnly: boolean;
  readonly late: boolean;
  readonly after: React.ReactNode;
  readonly onChange: (day: string | null) => void;
  /** When the field was asked for from elsewhere (the item menu's Change due date, D): it opens then, once each time. */
  readonly asked?: number;
}): React.JSX.Element => {
  const { locale } = useI18n();
  const editor = usePropEditor();
  const { open } = editor;
  useEffect(() => {
    if (asked !== undefined && !readOnly) open();
  }, [asked, readOnly, open]);
  const words = day === null ? '—' : shortDay(locale, day);
  if (readOnly)
    return (
      <span
        className={cn('inline-flex items-center gap-2', late && 'font-medium text-pill-red-ink')}
      >
        <span className="tabular-nums">{words}</span>
        {after}
      </span>
    );
  if (editor.editing)
    return (
      <label className="-ml-2 inline-flex">
        <VisuallyHidden>{label}</VisuallyHidden>
        <input
          type="date"
          // The field is what a click on the date asked for: it takes focus when it appears.
          autoFocus
          defaultValue={day ?? ''}
          onBlur={(event) => {
            const next = event.currentTarget.value === '' ? null : event.currentTarget.value;
            editor.close();
            if (next !== day) onChange(next);
          }}
          onKeyDown={(event) => {
            // Its key goes no further: the value button that takes the focus back must not read it as a press.
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === 'Escape') {
              event.stopPropagation();
              event.currentTarget.value = day ?? '';
              event.currentTarget.blur();
            }
          }}
          className="h-small rounded-md border-hairline border-accent bg-table-surface px-2 text-control font-normal text-ink shadow-input-focus outline-none"
        />
      </label>
    );
  return (
    <button
      ref={editor.button}
      type="button"
      aria-label={`${label}: ${words}`}
      onClick={editor.open}
      className={cn(propButtonClasses, late && 'font-medium text-pill-red-ink')}
    >
      <span className="tabular-nums">{words}</span>
      {after}
    </button>
  );
};

/** The estimate, changed in place: typed as the design writes it ("6h", "1h 30m"), saved by Enter or leaving the field. */
export const EstimateField = ({
  minutes,
  readOnly,
  after,
  onChange,
}: {
  readonly minutes: number | null;
  readonly readOnly: boolean;
  readonly after: React.ReactNode;
  readonly onChange: (minutes: number | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const editor = usePropEditor();
  const words = minutes === null ? '—' : timeWords(t, minutes);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // Set once the field is done with (saved or put back), so the blur its closing may fire saves nothing again.
  const settled = useRef(false);
  if (readOnly)
    return (
      <span className="inline-flex items-center gap-2">
        <span className="tabular-nums text-ink">{words}</span>
        {after}
      </span>
    );
  const save = (): boolean => {
    const read = readEstimate(typed);
    if (read === 'unreadable' || read === 'tooLong') {
      setProblem(
        t(
          read === 'tooLong'
            ? 'projects.panel.estimate.tooLong'
            : 'projects.panel.estimate.unreadable',
        ),
      );
      return false;
    }
    settled.current = true;
    editor.close();
    if (read !== minutes) onChange(read);
    return true;
  };
  if (editor.editing)
    return (
      <span className="-ml-2 inline-flex flex-col gap-1">
        <label className="inline-flex">
          <VisuallyHidden>{t('projects.panel.estimate')}</VisuallyHidden>
          <input
            // The field is what a click on the estimate asked for: it takes focus when it appears.
            autoFocus
            value={typed}
            autoComplete="off"
            spellCheck={false}
            placeholder={t('projects.panel.estimate.placeholder')}
            aria-invalid={problem === null ? undefined : true}
            aria-describedby={problem === null ? undefined : `${id}-problem`}
            onChange={(event) => {
              setTyped(event.target.value);
              setProblem(null);
            }}
            onBlur={() => {
              // What cannot be read stays in its field with the reason under it, never dropped unseen.
              if (!settled.current) save();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                save();
              } else if (event.key === 'Escape') {
                event.stopPropagation();
                settled.current = true;
                setProblem(null);
                editor.close();
              }
            }}
            className="h-small w-28 rounded-md border-hairline border-accent bg-table-surface px-2 text-control font-normal text-ink tabular-nums shadow-input-focus outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {problem !== null && (
          <span id={`${id}-problem`} role="alert" className="text-meta text-pill-red-ink">
            {problem}
          </span>
        )}
      </span>
    );
  return (
    <button
      ref={editor.button}
      type="button"
      aria-label={`${t('projects.panel.estimate')}: ${words}`}
      onClick={() => {
        setTyped(minutes === null ? '' : timeWords(t, minutes));
        setProblem(null);
        settled.current = false;
        editor.open();
      }}
      className={propButtonClasses}
    >
      <span className="tabular-nums">{words}</span>
      {after}
    </button>
  );
};
