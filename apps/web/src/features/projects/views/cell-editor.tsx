/**
 * The List's cells edited in place (D-448, spec §7): the title in a field over the title — from where the title starts, its
 * glyph and key left in sight — with its keys under it as keycaps, and the estimate in a 200px popover under its cell, the
 * Priority beside it left whole. Enter saves, Tab saves and moves on, Escape cancels; leaving either, by a press outside or by
 * the focus going elsewhere, saves what may be saved and puts back what may not, saying so (D-549).
 *
 * Every key typed in an editor is the editor's: none reaches the row (which would move it on Alt+↑/↓) or the List's grid. Only
 * the page's own chords go on — the next unread conversation (Alt+↑/↓), the palette (⌘/Ctrl K), the shortcuts (⌘/Ctrl /) and
 * the settings (⌘/Ctrl ,) — and an editor closed by what they open keeps its words: unmounted with an edit, it saves the edit
 * where the server would take it, else says that it was not saved. `[data-cell-editor]` makes it the topmost holder of
 * Shift+Escape (`global-keys.tsx`), which cancels the edit and marks nothing read.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { lengthPx } from '@purlay/tokens';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import { Kbd } from '../../../ui/kbd';
import { MAIN_ID } from '../../../ui/main';
import { useOutsidePress } from '../../../ui/use-outside-press';
import { timeWords } from '../estimate';
import { titleReason } from '../item-change';
import { popoverFieldClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { workMenuContentClasses } from '../parts/work-menu';
import {
  isChosenColumn,
  readEstimateDraft,
  readTitle,
  type CellSave,
  type EditableColumn,
  type EditEnd,
} from './cell-edit';

/** Whether an event's target is inside a cell's editor (the title's field, a popover, a cell's menu). */
export const inCellEditor = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(`[${CELL_EDITOR}]`) !== null;

/**
 * Whether the person is on a cell: the focus on it, or, in a cell chosen from, on the value it holds (the status's pill, which
 * its own menu gives the focus back to). Not in an editor of it open again, nor on a typed cell's own buttons (the title's
 * quick actions): the person has gone on from what they typed.
 */
export const isOnCell = (cell: Element, column: EditableColumn): boolean => {
  const focused = document.activeElement;
  if (focused === null) return false;
  if (focused === cell) return true;
  return isChosenColumn(column) && cell.contains(focused) && !inCellEditor(focused);
};

export interface CellEditorProps {
  readonly item: SnapshotItem;
  /** The item's key (OM-12): the editor's name says whose field it is. */
  readonly itemKey: string;
  /**
   * Saves a value the server would take; called only when it differs from the item's. `seen` is the item as it was when the
   * editor opened, which the save is guarded against: a write that landed while the person typed is not overwritten (#1980).
   */
  readonly onSave: (save: CellSave, seen: SnapshotItem) => void;
  readonly onEnd: (how: EditEnd) => void;
  /** Unmounted with an edit the server would refuse: the List says it was not saved. */
  readonly onDropped: () => void;
}

/** The page's own chords, which an editor lets go on to the page (`global-keys.tsx`). */
const leftToPage = (event: React.KeyboardEvent): boolean => {
  const command = event.metaKey || event.ctrlKey;
  if (event.altKey && !command && !event.shiftKey)
    return event.key === 'ArrowUp' || event.key === 'ArrowDown';
  return (
    command &&
    !event.altKey &&
    ['k', 'K', '/', ','].includes(event.key) &&
    !event.nativeEvent.isComposing
  );
};

/** What a key in an editor asks: the editor's end, or nothing (typed into it). */
const endOf = (event: React.KeyboardEvent): Exclude<EditEnd, 'away'> | null => {
  if (event.nativeEvent.isComposing) return null;
  if (event.key === 'Escape') return 'escape';
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (event.key === 'Enter' && !event.shiftKey) return 'enter';
  if (event.key === 'Tab') return event.shiftKey ? 'shift-tab' : 'tab';
  return null;
};

/** Where an editor's card stands: a step off the cell, two steps in from the window's edge, as a menu does. */
export const CARD_GAP_PX = lengthPx['space-1'];
export const CARD_EDGE_PX = lengthPx['space-2'];

/** A press in an editor stays in it: not a drag, a choice, a click that opens the item, or the row's menu. */
export const keepPress = {
  onPointerDown: (event: React.PointerEvent): void => {
    event.stopPropagation();
  },
  onClick: (event: React.MouseEvent): void => {
    event.stopPropagation();
  },
  onDoubleClick: (event: React.MouseEvent): void => {
    event.stopPropagation();
  },
  onContextMenu: (event: React.MouseEvent): void => {
    event.stopPropagation();
  },
} as const;

/**
 * Where a key or a press in an editor drawn elsewhere in the page (a cell's menu or picker, in a portal) stops: React carries it
 * up to the row otherwise, which would choose, open or move it. Only the page's own chords go on.
 */
export const EditorScope = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span
    className="contents"
    {...keepPress}
    onKeyDown={(event) => {
      if (!leftToPage(event)) event.stopPropagation();
    }}
  >
    {children}
  </span>
);

/**
 * Saves or says an edit an editor leaves behind when it is taken away unsettled (its row scrolled out of the window, another
 * screen opened): `exit` is what it would do as last drawn.
 */
const useExitOnUnmount = (exit: () => void): void => {
  const latest = useRef(exit);
  latest.current = exit;
  useEffect(
    () => (): void => {
      latest.current();
    },
    [],
  );
};

interface TypedCard {
  /** The card itself: what is outside it is known by this. */
  readonly card: React.RefObject<HTMLDivElement | null>;
  /** The ways out of the card, for its `Popover.Content`. */
  readonly waysOut: Pick<
    React.ComponentProps<typeof Popover.Content>,
    'onEscapeKeyDown' | 'onFocusOutside' | 'onKeyDown'
  >;
  /** Enter or Tab tried to save what may not be saved, and nothing was typed since: its reason is said. */
  readonly tried: boolean;
  /** Something was typed. */
  readonly typing: () => void;
}

/**
 * How the card of a typed value ends, the one rule for each of them (D-549): the Estimate's and those of a project's fields.
 * Escape puts the value back. Enter and Tab save it, or keep the card open on why it may not be saved. Left any other way, by a
 * press outside, by the focus taken elsewhere or by its cell going, it is saved, or put back and said not to be saved; a press
 * does so before what it does itself, so a click that takes the cell away finds it saved.
 */
export const useTypedCard = ({
  changed,
  valid,
  save,
  onEnd,
  onDropped,
}: {
  /** Whether what is typed is not what the card opened with. */
  readonly changed: boolean;
  /** Whether the server would take it. */
  readonly valid: boolean;
  /** Saves what is typed, where it is another value than the item's. */
  readonly save: () => void;
  readonly onEnd: (how: EditEnd) => void;
  readonly onDropped: () => void;
}): TypedCard => {
  const card = useRef<HTMLDivElement>(null);
  const settled = useRef(false);
  const [tried, setTried] = useState(false);
  const settle = (): void => {
    if (settled.current) return;
    settled.current = true;
    if (!changed) return;
    if (valid) save();
    else onDropped();
  };
  const finish = (how: EditEnd): void => {
    if (settled.current) return;
    if (how === 'escape') settled.current = true;
    else if (how !== 'away' && changed && !valid) {
      setTried(true);
      return;
    } else settle();
    onEnd(how);
  };
  const leave = (): void => {
    finish('away');
  };
  useExitOnUnmount(settle);
  useOutsidePress(true, card, leave);
  return {
    card,
    waysOut: {
      // Escape is the field's key below.
      onEscapeKeyDown: (event): void => {
        event.preventDefault();
      },
      onFocusOutside: leave,
      onKeyDown: (event): void => {
        const end = endOf(event);
        if (end !== null) {
          event.preventDefault();
          event.stopPropagation();
          finish(end);
          return;
        }
        if (!leftToPage(event)) event.stopPropagation();
      },
    },
    tried,
    typing: (): void => {
      setTried(false);
    },
  };
};

/** A keycap and the words for what it does, as a line of the editor's hints. */
export const KeyHint = ({
  shortcut,
  words,
}: {
  readonly shortcut: string;
  readonly words: string;
}): React.JSX.Element => (
  <span className="inline-flex items-center gap-1 whitespace-nowrap">
    <Kbd>{shortcut}</Kbd>
    {words}
  </span>
);

/** What is wrong with what is typed, said as it is typed (`role="alert"`), in red with the alert glyph. */
export const Reason = ({
  id,
  children,
}: {
  readonly id: string;
  readonly children: string;
}): React.JSX.Element => (
  <span id={id} role="alert" className="flex items-center gap-1 text-meta text-pill-red-ink">
    <WorkGlyph name="alert" size="sm" className="shrink-0" />
    {children}
  </span>
);

export const TitleEditor = ({
  item,
  itemKey,
  onSave,
  onEnd,
  onDropped,
}: CellEditorProps): React.JSX.Element => {
  const { t } = useI18n();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [seen] = useState(item);
  const original = seen.title;
  const [typed, setTyped] = useState(original);
  const settled = useRef(false);
  // The hint is drawn inside the page's `<main>`, as the List it belongs to is, so nothing on the page sits outside a landmark
  // (axe's `region`). Read once as it opens, never in an effect: it adds no pass to opening the field. No `<main>` is `body`.
  const [hintLayer] = useState(() => document.getElementById(MAIN_ID));
  // A title being edited had words: one left with nothing to see is said at once (`titleReason`).
  const reason = titleReason(t, typed, true);

  // The field is what F2, Enter or a double click asked for: it takes the focus as it appears, its words chosen.
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);

  /** Ends the edit by `how`; whether it ended (a key that would save words the server refuses keeps it open). */
  const finish = (how: EditEnd | 'blur'): void => {
    if (settled.current) return;
    if (how === 'escape') {
      settled.current = true;
      onEnd('escape');
      return;
    }
    const read = readTitle(typed);
    if (read.kind === 'invalid') {
      // A key keeps the field, its reason said beside it; leaving puts the title back and says it was not saved.
      if (how !== 'blur') return;
      settled.current = true;
      onDropped();
      onEnd('away');
      return;
    }
    settled.current = true;
    if (read.title !== original) onSave({ column: 'title', title: read.title }, seen);
    onEnd(how === 'blur' ? 'away' : how);
  };

  useExitOnUnmount((): void => {
    if (settled.current || typed === original) return;
    settled.current = true;
    const read = readTitle(typed);
    if (read.kind === 'invalid') onDropped();
    else if (read.title !== original) onSave({ column: 'title', title: read.title }, seen);
  });

  return (
    <Popover.Root open>
      <Popover.Anchor asChild>
        <span
          {...{ [CELL_EDITOR]: '' }}
          {...keepPress}
          className={cn(
            // Over the title, from where it starts: a borderless field's 2px inset edge (UX §2), on the editing fill; a reason
            // takes the fill away, so the red edge is the one signal.
            '-ml-1-5 flex h-small min-w-0 flex-1 items-center rounded-sm px-1-5 cell-editor-forced',
            reason === null
              ? 'bg-accent-soft shadow-title-focus-inset'
              : 'bg-table-surface shadow-title-error-inset',
          )}
        >
          <input
            ref={input}
            value={typed}
            autoComplete="off"
            spellCheck
            aria-label={t('projects.list.edit.title', { key: itemKey })}
            aria-describedby={hintId}
            aria-invalid={reason === null ? undefined : true}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
            onBlur={() => {
              finish('blur');
            }}
            onKeyDown={(event) => {
              const end = endOf(event);
              if (end !== null) {
                event.preventDefault();
                event.stopPropagation();
                finish(end);
                return;
              }
              if (!leftToPage(event)) event.stopPropagation();
            }}
            className="h-full w-full min-w-0 bg-transparent text-row text-ink outline-none"
          />
        </span>
      </Popover.Anchor>
      <Popover.Portal container={hintLayer}>
        <Popover.Content
          // A line of words under the field, never a place to go: no focus of its own, and no dialog to a screen reader.
          role="presentation"
          side="bottom"
          align="start"
          sideOffset={CARD_GAP_PX}
          collisionPadding={CARD_EDGE_PX}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          className={cn(
            workMenuContentClasses,
            'pointer-events-none min-w-0 px-2 py-1-5 text-meta text-ink-tertiary',
          )}
        >
          {reason === null ? (
            <span id={hintId} className="flex items-center gap-3">
              <KeyHint shortcut="Enter" words={t('projects.list.edit.saves')} />
              <KeyHint shortcut="Esc" words={t('projects.list.edit.cancels')} />
              <KeyHint shortcut="Tab" words={t('projects.list.edit.movesOn')} />
            </span>
          ) : (
            <Reason id={hintId}>{reason}</Reason>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

export const EstimateEditor = ({
  item,
  itemKey,
  onSave,
  onEnd,
  onDropped,
}: CellEditorProps): React.JSX.Element => {
  const { t } = useI18n();
  const fieldId = useId();
  const labelId = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [seen] = useState(item);
  const [original] = useState(() =>
    seen.estimateMinutes === null ? '' : timeWords(t, seen.estimateMinutes),
  );
  const [typed, setTyped] = useState(original);
  const read = readEstimateDraft(typed);
  const { card, waysOut, tried, typing } = useTypedCard({
    // Untouched, nothing is read back: "0m" shown is not the empty field that clears.
    changed: typed !== original,
    valid: read.kind !== 'invalid',
    save: () => {
      if (read.kind === 'minutes' && read.minutes !== item.estimateMinutes)
        onSave({ column: 'estimate', minutes: read.minutes }, seen);
    },
    onEnd,
    onDropped,
  });
  const reason =
    !tried || read.kind !== 'invalid'
      ? null
      : t(
          read.why === 'tooLong'
            ? 'projects.panel.estimate.tooLong'
            : 'projects.panel.estimate.unreadable',
        );
  const label = t('projects.list.edit.estimate', { key: itemKey });

  return (
    <Popover.Root open>
      {/* Under the whole cell, at its end edge, where the number is read. */}
      <Popover.Anchor className="pointer-events-none absolute inset-0" />
      <Popover.Portal>
        <Popover.Content
          ref={card}
          {...{ [CELL_EDITOR]: '' }}
          {...keepPress}
          aria-labelledby={labelId}
          side="bottom"
          align="end"
          sideOffset={CARD_GAP_PX}
          collisionPadding={CARD_EDGE_PX}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus({ preventScroll: true });
            input.current?.select();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          {...waysOut}
          className={cn(workMenuContentClasses, 'flex w-menu flex-col gap-1-5 p-2')}
        >
          <label id={labelId} htmlFor={fieldId} className="px-0-5 text-meta text-ink-tertiary">
            {label}
          </label>
          <input
            ref={input}
            id={fieldId}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            placeholder={t('projects.panel.estimate.placeholder')}
            aria-describedby={hintId}
            aria-invalid={reason === null ? undefined : true}
            onChange={(event) => {
              setTyped(event.target.value);
              typing();
            }}
            className={cn(popoverFieldClasses, 'text-right tabular-nums')}
          />
          {reason === null ? (
            <span id={hintId} className="px-0-5 text-balance text-meta text-ink-tertiary">
              {t('projects.list.edit.estimateHint')}
            </span>
          ) : (
            <Reason id={hintId}>{reason}</Reason>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
