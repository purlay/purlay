/**
 * The List's note line under a row (D-458): one quiet look, the table head's surface and a hairline, for what the List says of a
 * row that is not an error. A same-field conflict of a cell's save (spec §7.4, D-448), the amber alert: who changed the field
 * to what, and that the person's value was not saved, with **Keep theirs** (ghost) and **Use mine** (secondary). Another
 * person's change to other fields meanwhile, the info mark and OK. Its words wrap; nothing is cut beside the title (#2026).
 *
 * A conflict asks as a dialog (`role="alertdialog"`, named by its first sentence, described by its second) while the person is
 * still on the cell it is about: Keep theirs takes the focus, Tab and Shift+Tab stay on its two answers, Escape and Keep theirs
 * give the cell its focus back, and a press (once let go) or the focus elsewhere keeps theirs and leaves the focus where it
 * went. Moved on, it is said (`role="alert"`) and takes nothing, no Tab stop either (`walkButtons`). The line under the row
 * moves the rows below it; its height is read as drawn.
 */
import { useId, useLayoutEffect, useRef } from 'react';
import { isFieldRef, labelsWorn, type FieldRef, type SnapshotItem } from '@purlay/types';
import { fieldColumnOf, isChosenKind, valueWords } from '../fields/field-text';
import { placeKey } from '../fields/field-values';
import { knownPeople } from '../projects-api';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, PlainKey, Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import { isChosenColumn, type EditableColumn } from './cell-edit';
import type { ConflictWords, ConflictWriter, Phrase, ProjectWork, Sentence } from './project-views';

/** What a cell's value reads as in a sentence; null where the cell holds none (no date, nobody, no priority). */
const valueOf = (
  t: Translate,
  locale: Locale,
  work: Pick<ProjectWork, 'project' | 'members' | 'labels'>,
  column: Exclude<EditableColumn, FieldRef>,
  item: SnapshotItem,
): string | null => {
  switch (column) {
    case 'title':
      return `“${item.title}”`;
    case 'status':
      return work.project.statuses.find((status) => status.id === item.statusId)?.name ?? null;
    case 'assignee':
      return item.assigneeId === null
        ? null
        : (work.members.find((member) => member.user.id === item.assigneeId)?.user.displayName ??
            t('projects.work.former'));
    case 'start':
      return item.startsOn === null ? null : shortDay(locale, item.startsOn);
    case 'due':
      return item.dueOn === null ? null : shortDay(locale, item.dueOn);
    case 'priority':
      return item.priority === 'none' ? null : t(`projects.priority.${item.priority}`);
    case 'estimate':
      return item.estimateMinutes === null ? null : timeWords(t, item.estimateMinutes);
    case 'labels': {
      const names = labelsWorn(item, work.labels).map((label) => label.name);
      return names.length === 0 ? null : names.join(', ');
    }
  }
};

/** Where a name or a value goes in a sentence of the catalogue's: a mark the catalogue never holds. */
const NAME_SLOT = '\u{E000}';
const VALUE_SLOT = '\u{E001}';

/** A sentence of the catalogue's, its slots filled with the name and the value, each a phrase of its own. */
const sentenceOf = (text: string, name: string | null, value: string | null): Sentence =>
  text
    .split(/(\u{E000}|\u{E001})/u)
    .filter((part) => part !== '')
    .map((part): Phrase =>
      part === NAME_SLOT
        ? { text: name ?? '', mark: 'name' }
        : part === VALUE_SLOT
          ? { text: value ?? '', mark: 'value' }
          : { text: part, mark: 'plain' },
    );

/** What leaving the value as it stands is called: theirs, but where the last write was the person's own. */
const keepWord = ({ own }: ConflictWords): PlainKey =>
  own === true ? 'projects.list.conflict.keepIt' : 'projects.list.conflict.keepTheirs';

/** That a field changed by the person's own write from another tab: nobody is named. */
const ownWords = (t: Translate, field: string, value: string | null): string =>
  value === null
    ? t('projects.list.conflict.selfCleared', { field })
    : t('projects.list.conflict.selfChanged', { field, value: VALUE_SLOT });

/**
 * The note's two sentences (spec §12, #2025): "Jonas Berg changed the priority to Urgent while you were editing." and "Your
 * change to Low wasn't saved." — each ending in its full stop, the name and the values marked. Turkish names the field with
 * "olarak değiştirdi", so no suffix is put on a person's name or a status ("… yaptı" read oddly for both). `current` is the
 * item with their value; `wanted`, with the person's.
 */
export const conflictWords = (
  t: Translate,
  locale: Locale,
  work: Pick<ProjectWork, 'project' | 'members' | 'labels' | 'fields'>,
  column: EditableColumn,
  by: ConflictWriter,
  current: SnapshotItem,
  wanted: SnapshotItem,
): ConflictWords => {
  const own = by === 'oneself';
  const name = own ? '' : (by?.displayName ?? t('projects.list.conflict.someone'));
  if (isFieldRef(column))
    return valueConflictWords(t, locale, work, column, own ? null : name, current, wanted);
  const field = t(`projects.list.conflict.field.${column}`);
  const theirs = valueOf(t, locale, work, column, current);
  const mine = valueOf(t, locale, work, column, wanted);
  return {
    theirs: sentenceOf(
      own
        ? ownWords(t, t(`projects.work.field.${column}`), theirs)
        : theirs === null
          ? t('projects.list.conflict.cleared', { name: NAME_SLOT, field })
          : t('projects.list.conflict.changed', { name: NAME_SLOT, field, value: VALUE_SLOT }),
      name,
      theirs,
    ),
    mine: sentenceOf(
      mine === null
        ? t('projects.list.conflict.mineCleared', {
            field: t(`projects.list.conflict.clearing.${column}`),
          })
        : t(
            isChosenColumn(column)
              ? 'projects.list.conflict.mineChosen'
              : 'projects.list.conflict.mineTyped',
            { value: VALUE_SLOT },
          ),
      name,
      mine,
    ),
  };
};

/**
 * A project's field's two sentences (D-457), as an item's own field's: "Jonas Berg changed the Segment field to KOBİ while you
 * were editing." and "Your change to Kurumsal wasn't saved.", the field by its name.
 */
const valueConflictWords = (
  t: Translate,
  locale: Locale,
  work: Pick<ProjectWork, 'project' | 'members' | 'fields'>,
  column: FieldRef,
  /** Who changed it; null where it was the person themselves. */
  name: string | null,
  current: SnapshotItem,
  wanted: SnapshotItem,
): ConflictWords => {
  const place = work.fields.findIndex((each) => fieldColumnOf(each) === column);
  const field = work.fields[place];
  // A field deleted meanwhile has no name and no value to say: the note says it is gone.
  if (field === undefined)
    return {
      theirs: sentenceOf(
        name === null
          ? t('projects.fields.conflict.selfGone')
          : t('projects.fields.conflict.gone', { name: NAME_SLOT }),
        name,
        null,
      ),
      mine: sentenceOf(t('projects.fields.conflict.mineGone'), name, null),
    };
  const people = knownPeople(work.members, work.project.people) ?? [];
  const valueIn = (item: SnapshotItem): string | null =>
    valueWords(t, locale, field, item.values?.[placeKey(place)], people);
  const fieldName = field.name;
  const theirs = valueIn(current);
  const mine = valueIn(wanted);
  return {
    theirs: sentenceOf(
      name === null
        ? ownWords(t, t('projects.fields.conflict.selfField', { field: fieldName }), theirs)
        : theirs === null
          ? t('projects.fields.conflict.cleared', { name: NAME_SLOT, field: fieldName })
          : t('projects.fields.conflict.changed', {
              name: NAME_SLOT,
              field: fieldName,
              value: VALUE_SLOT,
            }),
      name,
      theirs,
    ),
    mine: sentenceOf(
      mine === null
        ? t('projects.fields.conflict.mineCleared', { field: fieldName })
        : t(
            !isChosenKind(field.kind)
              ? 'projects.list.conflict.mineTyped'
              : 'projects.list.conflict.mineChosen',
            { value: VALUE_SLOT },
          ),
      name,
      mine,
    ),
  };
};

/** How a note was answered: by a key or a button (the focus goes back to the cell), or by a press or a focus elsewhere. */
export type ConflictEnd = 'key' | 'away';

/** A sentence drawn: a name kept on one line, a value in the ink, both a step heavier than the words around them. */
const Said = ({
  sentence,
  id,
}: {
  readonly sentence: Sentence;
  readonly id?: string;
}): React.JSX.Element => (
  <span id={id}>
    {sentence.map((phrase, at) =>
      phrase.mark === 'plain' ? (
        phrase.text
      ) : (
        <b
          // A sentence's phrases are fixed in place: their order is their identity.
          key={at}
          className={cn('font-medium text-ink', phrase.mark === 'name' && 'whitespace-nowrap')}
        >
          {phrase.text}
        </b>
      ),
    )}
  </span>
);

interface NoteLineBase {
  /** Its height as drawn, read again whenever it changes: the List's window places the rows under it by it. */
  readonly onHeight: (height: number) => void;
}

export type NoteLineProps = NoteLineBase &
  (
    | {
        /** A same-field conflict: their value stands until the person decides. */
        readonly kind: 'conflict';
        readonly words: ConflictWords;
        /** Asked as a dialog: the person is still on the cell it is about. */
        readonly asking: boolean;
        /** Keep theirs: nothing is sent, their value stays. */
        readonly onKeep: (how: ConflictEnd) => void;
        /** Use mine: the person's value sent again, against the item as it now is. */
        readonly onUseMine: () => void;
      }
    | {
        /** Another person's change to other fields, said meanwhile (already said aloud by the screen). */
        readonly kind: 'changed';
        readonly words: string;
        readonly onDone: () => void;
      }
  );

/**
 * The note line's own box, closed by the rows' hairline: past the box's column, its card starting on the item's key and
 * ending a step in from the frame.
 */
const LINE = 'border-b-hairline border-table-divider pl-9 max-phone:pl-0';
const LINE_INSET = 'pb-2 pr-2 pl-8 max-phone:px-4';
const CARD =
  'flex items-start gap-2-5 rounded-row border-hairline border-table-divider bg-table-head px-3 py-2 text-note text-ink-secondary max-phone:flex-wrap';
const ACTIONS = 'flex shrink-0 items-center gap-1-5 max-phone:w-full max-phone:justify-end';

/**
 * How a press outside the asked line ends: its release, or the page taking it (a touch scroll, a context menu, which may never
 * send its release), so the focus it moved is never left unanswered.
 */
const PRESS_ENDS = ['pointerup', 'pointercancel', 'contextmenu'] as const;

/**
 * A line that does not ask is one of the List's lines, never a Tab stop of its own (D-446's one stop): its row takes the focus
 * on the way, → from it enters its buttons (`list-spanning-rows.tsx`), ← → Home End walk them, and ← on the first or Escape gives the
 * row back (D-458).
 */
const walkButtons = (event: React.KeyboardEvent<HTMLDivElement>): void => {
  const buttons = [...event.currentTarget.querySelectorAll('button')];
  const at = buttons.findIndex((button) => button === document.activeElement);
  if (at === -1) return;
  const row = event.currentTarget.closest<HTMLElement>('[role="row"]');
  const to =
    event.key === 'ArrowRight'
      ? buttons[Math.min(at + 1, buttons.length - 1)]
      : event.key === 'ArrowLeft'
        ? at === 0
          ? row
          : buttons[at - 1]
        : event.key === 'Home'
          ? buttons[0]
          : event.key === 'End'
            ? buttons.at(-1)
            : event.key === 'Escape'
              ? row
              : undefined;
  if (to === undefined || to === null) return;
  event.preventDefault();
  event.stopPropagation();
  to.focus();
};

export const NoteLine = (props: NoteLineProps): React.JSX.Element => {
  const { t } = useI18n();
  const { onHeight } = props;
  const nameId = useId();
  const descriptionId = useId();
  const box = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  const asking = props.kind === 'conflict' && props.asking;
  // Read before the frame is painted, so the rows under it are placed by its height, never first by a guess.
  useLayoutEffect(() => {
    const drawn = box.current;
    if (drawn === null) return;
    const measure = (): void => {
      onHeight(drawn.offsetHeight);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(drawn);
    return (): void => {
      watch.disconnect();
    };
  }, [onHeight]);
  // Asked, Keep theirs takes the focus, once; the line scrolls into view with it.
  useLayoutEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  // A new conflict on the same row reuses this line (its key is the row's): it is answered afresh.
  const said = props.words;
  useLayoutEffect(() => {
    settled.current = false;
  }, [said]);
  const keepWith = (how: ConflictEnd): void => {
    if (props.kind !== 'conflict' || settled.current) return;
    settled.current = true;
    props.onKeep(how);
  };
  const keepWithNow = useRef(keepWith);
  keepWithNow.current = keepWith;
  // A press anywhere outside the asked line keeps theirs, as a dialog's outside press closes it: once the press is done, after
  // its click. Kept as it went down, the line would leave under the pointer and the rows below move up before it is let go,
  // its click landing on another row or none. Meanwhile the focus the press moves is no answer of its own.
  const pressedOutside = useRef(false);
  useLayoutEffect(() => {
    if (!asking) return;
    let later: number | undefined;
    const done = (): void => {
      for (const end of PRESS_ENDS) document.removeEventListener(end, done, true);
      // The click is sent in the same task as the pointer's release: the next task comes after it. A second end (another
      // finger) waits for the same task, once.
      window.clearTimeout(later);
      later = window.setTimeout(() => {
        pressedOutside.current = false;
        keepWithNow.current('away');
      }, 0);
    };
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && dialog.current?.contains(event.target) === true) return;
      pressedOutside.current = true;
      for (const end of PRESS_ENDS) document.addEventListener(end, done, true);
    };
    document.addEventListener('pointerdown', outside, true);
    return (): void => {
      document.removeEventListener('pointerdown', outside, true);
      for (const end of PRESS_ENDS) document.removeEventListener(end, done, true);
      window.clearTimeout(later);
      pressedOutside.current = false;
    };
  }, [asking]);

  if (props.kind === 'changed')
    return (
      <div ref={box} data-note-line="" className={LINE}>
        <div className={LINE_INSET}>
          <div data-note-card="" className={CARD} onKeyDown={walkButtons}>
            <WorkGlyph name="info" className="mt-0-5 shrink-0 text-ink-tertiary" />
            <p className="m-0 min-w-0 flex-1 self-center text-pretty">{props.words}</p>
            <div className={ACTIONS}>
              <WorkButton
                tier="ghost"
                height="small"
                press="grown"
                tabIndex={-1}
                onClick={props.onDone}
              >
                {t('projects.list.note.done')}
              </WorkButton>
            </div>
          </div>
        </div>
      </div>
    );

  const { words, onUseMine } = props;
  return (
    <div ref={box} data-note-line="" className={LINE}>
      <div className={LINE_INSET}>
        <div
          ref={dialog}
          data-note-card=""
          {...(asking
            ? {
                role: 'alertdialog',
                'aria-labelledby': nameId,
                'aria-describedby': descriptionId,
                // Keys pressed in it are its own, never a step of the List's (`windowed-rows.tsx`) or an editor's.
                [CELL_EDITOR]: '',
                onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>): void => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    keepWith('key');
                    return;
                  }
                  if (event.key !== 'Tab') return;
                  // Its two answers hold the focus while it asks, as an alert dialog's do.
                  const answers = [...(dialog.current?.querySelectorAll('button') ?? [])];
                  const first = answers[0];
                  const last = answers.at(-1);
                  const from = document.activeElement;
                  const to = event.shiftKey
                    ? from === first
                      ? last
                      : undefined
                    : from === last
                      ? first
                      : undefined;
                  if (to === undefined) return;
                  event.preventDefault();
                  to.focus();
                },
                onBlur: (event: React.FocusEvent<HTMLDivElement>): void => {
                  const to = event.relatedTarget;
                  if (to === null || dialog.current?.contains(to) === true) return;
                  // A press outside moved it: kept once the press is done (above).
                  if (pressedOutside.current) return;
                  keepWith('away');
                },
              }
            : { role: 'alert', onKeyDown: walkButtons })}
          className={CARD}
        >
          <WorkGlyph name="alert" className="mt-0-5 shrink-0 text-pill-amber-ink" />
          <p className="m-0 min-w-0 flex-1 self-center text-pretty">
            <Said sentence={words.theirs} id={nameId} />{' '}
            <Said sentence={words.mine} id={descriptionId} />
          </p>
          <div className={ACTIONS}>
            <WorkButton
              ref={keep}
              tier="ghost"
              height="small"
              press="grown"
              {...(asking ? {} : { tabIndex: -1 })}
              onClick={() => {
                keepWith('key');
              }}
            >
              {t(keepWord(words))}
            </WorkButton>
            <WorkButton
              tier="secondary"
              height="small"
              press="grown"
              {...(asking ? {} : { tabIndex: -1 })}
              onClick={() => {
                if (settled.current) return;
                settled.current = true;
                onUseMine();
              }}
            >
              {t('projects.panel.useMine')}
            </WorkButton>
          </div>
        </div>
      </div>
    </div>
  );
};
