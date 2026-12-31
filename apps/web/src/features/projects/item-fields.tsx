/** The item panel's property fields (`item-panel.tsx`): a property's row, the title, a day, an estimate. */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { isNowhere } from '../../ui/focus-home';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSingleKeys } from '../shortcuts/single-keys-context';
import { readEstimate, timeWords } from './estimate';
import { FIELD_KEYS } from './keys';
import { Face } from './parts/face';
import { useAsked } from './parts/use-asked';
import { PROP_LABEL_HEIGHT, PROP_VALUE_HEIGHT } from './parts/panel-waiting';
import { DayPicker } from './parts/day-picker';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import { shortDay } from './health-words';
import { titleProblem } from './work-item-text';

/** A property's row: its name with its glyph in the label column (`size-props-label`), its value beside it. */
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
    {/* A phone's row is a finger's 44, so its value is pressed over the touch height its neighbours do not share (UX §13); a value
        that wraps keeps its first line in the label's 44, 6px under the row's top as a 32 control is (review, 2026-12-19). */}
    <dt
      className={cn(
        'flex w-props-label shrink-0 items-center gap-2 text-control font-normal text-ink-secondary max-phone:w-props-label-narrow',
        PROP_LABEL_HEIGHT,
      )}
    >
      <WorkGlyph name={glyph} size="sm" />
      {label}
    </dt>
    <dd
      className={cn(
        'm-0 flex min-w-0 flex-1 flex-wrap items-center gap-2 max-phone:py-1-5',
        PROP_VALUE_HEIGHT,
      )}
    >
      {children}
    </dd>
  </div>
);

/** A property's value that opens its choices: the design's quiet button, its fill only under the pointer. */
// On a phone each is pressed over a finger's 44, the whole of its row's height (UX §13 Narrow).
export const propButtonClasses =
  'max-phone:relative max-phone:after:absolute max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2 -ml-2 inline-flex min-h-control min-w-24 items-center gap-2 rounded-segment px-2 py-0-5 text-left text-control font-normal text-ink transition-colors duration-hover ease-standard hover:bg-table-hover data-[state=open]:bg-table-hover';

/** The amber note beside a field changed while the person was editing: by whom, or by nobody named where it was themselves. */
export const ChangedChip = ({
  by,
}: {
  readonly by: { readonly name: string; readonly username: string } | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        'inline-flex h-pill animate-fade-in items-center gap-1 rounded-pill bg-pill-amber-bg pr-2 text-pill text-pill-amber-ink',
        by === null ? 'pl-2' : 'pl-1',
      )}
    >
      {by === null ? null : <Face name={by.name} username={by.username} size="xs" />}
      {by === null
        ? t('projects.panel.changedMeanwhile')
        : t('projects.panel.changedBy', { name: by.name })}
    </span>
  );
};

/** The title, changed in place: Enter or leaving the field saves it, Escape puts it back. */
export const TitleField = ({
  item,
  onBegin,
  onEnd,
  onChange,
}: {
  readonly item: SnapshotItem;
  /** The field took focus: the item as it is now is what the person's edit is made against. */
  readonly onBegin: () => void;
  /** The field lost it, after it saved what it holds. */
  readonly onEnd: () => void;
  readonly onChange: (title: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  // What is typed, the title it was last taken from, and whether the field has the focus: a live write of the title is not
  // let take away what the person is typing (#1991). Their save is then refused as stale, and the conflict decides.
  const typed = useRef(title);
  typed.current = title;
  const takenFrom = useRef(item.title);
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current && typed.current !== takenFrom.current) return;
    takenFrom.current = item.title;
    setTitle(item.title);
  }, [item.title]);
  // Enter saved and the field kept the focus: what is typed next is a new edit, made against the item as it is by then.
  const saved = useRef(false);
  const problem = titleProblem(title);
  const save = (): void => {
    if (problem !== null || title.trim() === item.title) {
      if (problem !== null) setTitle(item.title);
      return;
    }
    // Clean again: a refusal, or somebody else's write, is then shown in the field as to anyone who has typed nothing.
    takenFrom.current = title.trim();
    setTitle(title.trim());
    saved.current = true;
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
          if (saved.current) {
            saved.current = false;
            onBegin();
          }
          setTitle(event.target.value.replace(/[\r\n]+/g, ' '));
        }}
        onFocus={() => {
          focused.current = true;
          saved.current = false;
          onBegin();
        }}
        onBlur={() => {
          focused.current = false;
          save();
          onEnd();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            save();
          } else if (event.key === 'Escape' && title !== item.title) {
            event.stopPropagation();
            takenFrom.current = item.title;
            setTitle(item.title);
          }
        }}
        className="-mx-1-5 block field-sizing-content w-full resize-none rounded-md bg-transparent px-1-5 py-0-5 text-panel-title text-ink outline-none transition duration-hover ease-standard hover:bg-table-hover focus:bg-table-surface focus:shadow-title-focus"
      />
    </label>
  );
};

/**
 * The design's quiet value button that opens a field in its place, and gives focus back when the field closes: once the closing
 * is drawn, however late (a select's is a transition), since until then the field still holds the focus.
 */
export const usePropEditor = (): {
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
    if (isNowhere()) button.current?.focus();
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

const namedOf = (label: string, words: string, note: string | null): string =>
  note === null ? `${label}: ${words}` : `${label}: ${words}, ${note}`;

const FieldNote = ({ words }: { readonly words: string | null }): React.JSX.Element | null =>
  words === null ? null : (
    <>
      {/* Not drawn, the value and its note being flex items: it keeps their words apart in what the button shows. */}{' '}
      <span className="font-normal text-ink-tertiary">{words}</span>
    </>
  );

/**
 * A day of the item, changed in place: a click opens the day picker (`parts/day-picker.tsx`) at the value, which a pick, a
 * quick choice or a typed day changes; Escape puts nothing back because nothing changed. The start and the due date are a
 * pair: each refuses a day past the other, and both draw the days between them.
 */
export const DayField = ({
  label,
  day,
  readOnly,
  late,
  note,
  onChange,
  today,
  min,
  max,
  range,
  refusal,
  asked,
  shortcut,
  onBegin,
  onEnd,
}: {
  readonly label: string;
  readonly day: string | null;
  /** The key that opens it, said to a screen reader; none for the start, or where single keys are off. */
  readonly shortcut?: string | undefined;
  readonly readOnly: boolean;
  readonly late: boolean;
  /** What is said after the value: drawn there, and part of the name, which holds all the button shows. */
  readonly note: string | null;
  /** The picker opened: the item as it is now is what the person's pick is made against. */
  readonly onBegin: () => void;
  /** The picker closed, after any pick. */
  readonly onEnd: () => void;
  readonly onChange: (day: string | null) => void;
  /** The workspace's day, which the picker marks and its Today picks. */
  readonly today: string;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly range?: { readonly from: string | null; readonly to: string | null };
  /** What is said when a day past `min` or `max` is typed. */
  readonly refusal?: string;
  /** When the field was asked for from elsewhere (the item menu's Change due date, D): it opens then, once each time. */
  readonly asked?: number;
}): React.JSX.Element => {
  const { locale } = useI18n();
  const words = day === null ? '—' : shortDay(locale, day);
  if (readOnly)
    return (
      <span
        className={cn('inline-flex items-center gap-2', late && 'font-medium text-pill-red-ink')}
      >
        <span className="tabular-nums">{words}</span>
        <FieldNote words={note} />
      </span>
    );
  return (
    <DayPicker
      label={label}
      value={day}
      today={today}
      {...(min === undefined ? {} : { min })}
      {...(max === undefined ? {} : { max })}
      {...(range === undefined ? {} : { range })}
      {...(refusal === undefined ? {} : { refusal })}
      {...(asked === undefined ? {} : { asked })}
      onOpen={onBegin}
      onClose={onEnd}
      onChange={onChange}
      trigger={
        <button
          type="button"
          aria-label={namedOf(label, words, note)}
          aria-keyshortcuts={shortcut}
          className={cn(propButtonClasses, 'group', late && 'font-medium text-pill-red-ink')}
        >
          <span className={cn('tabular-nums', day === null && 'text-ink-tertiary')}>{words}</span>
          <FieldNote words={note} />
        </button>
      }
    />
  );
};

/** The estimate, changed in place: typed as the design writes it ("6h", "1h 30m"), saved by Enter or leaving the field. */
export const EstimateField = ({
  minutes,
  readOnly,
  note,
  asked,
  onBegin,
  onEnd,
  onChange,
}: {
  readonly minutes: number | null;
  readonly readOnly: boolean;
  /** What is said after the value: drawn there, and part of the name, which holds all the button shows. */
  readonly note: string | null;
  /** When the field was asked for from elsewhere (⌘K's Estimate…): it opens then, once each time. */
  readonly asked: number | undefined;
  /** The field was opened: the item as it is now is what the person's edit is made against. */
  readonly onBegin: () => void;
  /** The field was closed, after any save. */
  readonly onEnd: () => void;
  readonly onChange: (minutes: number | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const editor = usePropEditor();
  // Closed by a save, Escape or a blur alike: the edit is over once the change a save made has been sent.
  useEffect(() => {
    if (!editor.editing) onEnd();
  }, [editor.editing]);
  const words = minutes === null ? '—' : timeWords(t, minutes);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const { shown } = useSingleKeys();
  // Set once the field is done with (saved or put back), so the blur its closing may fire saves nothing again.
  const settled = useRef(false);
  const open = (): void => {
    setTyped(minutes === null ? '' : timeWords(t, minutes));
    setProblem(null);
    settled.current = false;
    onBegin();
    editor.open();
  };
  useAsked(asked, !readOnly, open);
  if (readOnly)
    return (
      <span className="inline-flex items-center gap-2">
        <span className="tabular-nums text-ink">{words}</span>
        <FieldNote words={note} />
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
      aria-label={namedOf(t('projects.panel.estimate'), words, note)}
      aria-keyshortcuts={shown(FIELD_KEYS.estimate)}
      onClick={open}
      className={propButtonClasses}
    >
      <span className={cn('tabular-nums', minutes === null && 'text-ink-tertiary')}>{words}</span>
      <FieldNote words={note} />
    </button>
  );
};
