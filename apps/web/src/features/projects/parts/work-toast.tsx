/**
 * The Projects screens' toast (approved design, 2026-11-30): the shared toast store's `work` toasts — dark, bottom centre,
 * at most three, rising 12px in and sinking as they go — with the design's lead (a glyph, or a person's face for "changed
 * by"), a quieter second line and one action. An error leads with the alert glyph in red and is said at once. Its own store,
 * made as chat's is (`createToastStore`), drawn by `WorkToaster`, which the Projects page mounts; it loads with the module,
 * so the shell carries none of it.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { lengthPx } from '@purlay/tokens';
import { useStore } from 'zustand';
import { cn } from '../../../ui/cn';
import { forgetWithPerson, useSaidWhileHere } from '../../../lib/page-person';
import { browserSchedule } from '../../../lib/schedule';
import { useHeldWhileCovered } from '../../../ui/over-toasts';
import { useRowsClear } from '../../../ui/rows-clear';
import { ariaKeyShortcuts, currentPlatformIsMac, formatShortcut } from '../../../ui/keys';
import { createToastStore, waitsForPerson, type Toast, type ToastState } from '../../../ui/toast';
import { Tooltip } from '../../../ui/tooltip';
import { TOASTS } from '../../../ui/layers';
import { useToastStack } from '../../../ui/toast-round';
import {
  aToast,
  isNarrow,
  keepFocusClearSoon,
  useAboveFoot,
  useToastsPlace,
} from '../../../ui/window-foot';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { isApiError } from '../../../data/errors';
import { useContentPorts } from '../../content/content-ports';
import { Face } from './face';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

export interface WorkToastInput {
  /** What it is about, over the words, on one line: a long name is cut to the eye alone. */
  readonly title?: string;
  readonly message: string;
  readonly detail?: string;
  /** The glyph at its start (check after a change, eye after following…); an error's is always the alert. */
  readonly glyph?: WorkGlyphName;
  /** A person at its start in place of a glyph: who changed what you were editing. */
  readonly face?: { readonly name: string; readonly username: string };
  readonly tone?: 'info' | 'error';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  /** A second way on, before the action, which it leaves there: an Undo beside it is still to be had. */
  readonly firstActionLabel?: string;
  readonly onFirstAction?: () => void;
  readonly durationMs?: number;
  /** Waits until it is closed or its action taken, with a Close of this name: what it offers is nowhere else (#2490). */
  readonly closeLabel?: string;
  /** Its action leaves it there, with the focus, to be done again. */
  readonly staysOnAction?: boolean;
  /** A toast of the same tag replaces the one before rather than piling up. */
  readonly tag?: string;
}

export interface WorkToast {
  readonly show: (input: WorkToastInput) => number;
  readonly dismiss: (id: number) => void;
  /**
   * Calls `then` once when the toast `id` has gone, however it went (its time up, dismissed, pushed out by a fourth): what a
   * change held for its Undo waits on. Its action runs before it goes, so an Undo is known by then.
   */
  readonly whenGone: (id: number, then: () => void) => void;
}

const whenGone = (id: number, then: () => void): void => {
  const there = (): boolean => {
    const { toasts, waiting } = workStore.getState();
    return [...toasts, ...waiting].some((toast) => toast.id === id);
  };
  if (!there()) {
    then();
    return;
  }
  const stop = workStore.subscribe(() => {
    if (there()) return;
    stop();
    then();
  });
};

/** The request id a failure carries (`ApiError.requestId`), or none. */
export const requestIdOf = (failure: unknown): string | null =>
  isApiError(failure) ? failure.requestId : null;

/**
 * As much of a request id as is drawn (design §6.34): its first nine characters, a hyphen they end on left off (the server's ids
 * are UUIDs, whose ninth is one); the whole is what is copied.
 */
export const shortRequestId = (id: string): string =>
  id.slice(0, REQUEST_ID_SHOWN).replace(/-$/, '');
const REQUEST_ID_SHOWN = 9;

/**
 * How long a toast that offers an action (Undo for a move or a deleted view, often the only way back) waits: more than the
 * 6 s of a plain line, which is read but not acted on, so a slow reader or a keyboard user reaches it (WCAG 2.2.1). Hover and
 * focus still hold it while they are on it.
 */
export const ACTION_TOAST_MS = 12_000;

/** One store for every Projects screen: a toast outlives the screen that showed it, as a move's Undo must. */
const workStore = createToastStore(browserSchedule);
forgetWithPerson(workStore.getState().clear);

/**
 * At most three at once at a desk, beside those that wait for the person: the oldest that is not being read goes when a fourth
 * comes. On a narrow window what is drawn stays, and more wait.
 */
const say = (input: Parameters<ToastState['show']>[0]): number => {
  const id = workStore.getState().show(input);
  if (!isNarrow()) workStore.getState().crowdOut((toast) => !waitsForPerson(toast), id);
  return id;
};

/**
 * The quieter line of a toast that says a failed request: the request's id, for the person to quote (design §6.34); nothing
 * where the failure carries none. Spread into the toast's input.
 */
export const requestDetail = (t: Translate, failure: unknown): { readonly detail?: string } => {
  const id = requestIdOf(failure);
  return id === null ? {} : { detail: t('projects.requestId', { id: shortRequestId(id) }) };
};

/** Takes away the toast `id` while `action` is still what it offers: one said since under its tag is another's. */
export const dismissOffering = (id: number, action: () => void): void => {
  const { toasts, waiting, dismiss } = workStore.getState();
  const toast = [...toasts, ...waiting].find((each) => each.id === id);
  if (toast?.action?.run === action) dismiss(id);
};

const workToast: WorkToast = {
  dismiss: (id): void => {
    workStore.getState().dismiss(id);
  },
  whenGone,
  show: ({ face, glyph, tone, ...input }): number => {
    const lead =
      face !== undefined ? (
        <Face name={face.name} username={face.username} size="sm" />
      ) : tone === 'error' ? (
        <WorkGlyph name="alert" />
      ) : glyph === undefined ? undefined : (
        <WorkGlyph name={glyph} />
      );
    return say({
      ...(input.actionLabel === undefined && input.firstActionLabel === undefined
        ? {}
        : { durationMs: ACTION_TOAST_MS }),
      ...(lead === undefined ? {} : { lead }),
      ...(tone === undefined ? {} : { tone }),
      ...input,
    });
  },
};

/**
 * The one toast every Projects screen says things through, for as long as the person it says them to is here (#694). The same
 * object on every render: a callback or a memo that names it is not made again when its screen draws again, so the views' bar
 * and the List's rows stay as drawn for an item's change (D-369, D-448). It reads the store when it is called.
 */
export const useWorkToast = (): WorkToast => {
  const show = useSaidWhileHere(workToast.show);
  return useMemo(() => ({ ...workToast, show }), [show]);
};

/** The stacks drawn now: none while no Projects screen is open. */
let drawnStacks = 0;

/** Whether a Projects toast shown now would be drawn; what is answered after the person has left is said by the shell's. */
export const workToastDrawn = (): boolean => drawnStacks > 0;

/**
 * Puts text on the clipboard and says so in the Projects toast, as every other thing done in Projects is said (G0a audit B1):
 * "Link copied", or that the browser refused, so the person selects it by hand. The clipboard is the content ports' (a test
 * passes one that records); the words and the toast are Projects'.
 */
export const useWorkCopier = (): ((text: string, copied: string) => void) => {
  const { copy } = useContentPorts();
  const { show } = useWorkToast();
  const { t } = useI18n();
  return useCallback(
    (text: string, copied: string): void => {
      copy(text).then(
        () => {
          show({ message: copied, glyph: 'link' });
        },
        () => {
          show({ message: t('failure.copy'), tone: 'error' });
        },
      );
    },
    [copy, show, t],
  );
};

/** How long a toast takes to sink away (`duration-opening`). */
const LEAVE_MS = 150;
/**
 * How long a pointer resting on a toast holds it (r3 M2): long enough to read it and reach its action, never for ever, since a
 * pointer comes to rest there on its way to the control under it. The focus in it still holds it while it is there.
 */
const HOVER_HOLD_MS = 10_000;

const stackClasses =
  'pointer-events-none fixed toasts-over-page top-2 bottom-(--toasts-foot) toasts-layer mx-auto flex max-w-toast-wide flex-col items-center justify-end-safe gap-2 empty:hidden max-narrow:bottom-(--toasts-foot-narrow)';
const toastClasses =
  'work-type work-inverse work-surface pointer-events-auto flex w-full items-start gap-2 rounded-popover card-edge-forced bg-toast-bg py-3 pr-3 pl-3-5 text-note text-toast-ink shadow-float';

/**
 * The way to put away a toast that waits. 20 square as the action's words are tall; the press it takes is 32, a finger's 44 on
 * a phone, and stands clear of the action's, or a tap at the action's edge would close what it offers.
 */
const CloseToast = ({
  label,
  describedBy,
  onClose,
}: {
  readonly label: string;
  readonly describedBy: string | undefined;
  readonly onClose: () => void;
}): React.JSX.Element => (
  <button
    type="button"
    aria-label={label}
    aria-describedby={describedBy}
    className="relative ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded-check text-toast-ink-muted after:absolute after:top-1/2 after:left-1/2 after:size-control after:-translate-1/2 hover:text-toast-ink max-phone:ml-2 max-phone:after:size-touch"
    onClick={onClose}
  >
    <WorkGlyph name="close" size="sm" />
  </button>
);

const UNDO_KEYS = 'Mod+Z';
/** A toast's own padding (`py-3`), which its buttons stand in from its edge. */
const TOAST_PADDING_PX = lengthPx['space-3'];

/** 20 tall as words; the press it takes is 32 (polish v5.2: no target under 24), and on a phone 44 by 44 at least. */
const ToastActionButton = ({
  label,
  describedBy,
  undoes = false,
  onPress,
}: {
  readonly label: string;
  readonly describedBy: string | undefined;
  /** Whether Cmd/Ctrl+Z does the same (D-530): its tip prints the key. */
  readonly undoes?: boolean;
  readonly onPress: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const mac = currentPlatformIsMac();
  const button = (
    <button
      type="button"
      aria-describedby={describedBy}
      aria-keyshortcuts={undoes ? ariaKeyShortcuts(UNDO_KEYS, mac) : undefined}
      className="relative h-5 shrink-0 rounded-check px-1 text-control font-semibold text-toast-action after:absolute after:-inset-x-1 after:top-1/2 after:h-control after:-translate-y-1/2 hover:underline max-phone:after:inset-x-auto max-phone:after:left-1/2 max-phone:after:h-touch max-phone:after:w-full max-phone:after:min-w-touch max-phone:after:-translate-x-1/2"
      onClick={onPress}
    >
      {label}
    </button>
  );
  if (!undoes) return button;
  return (
    <Tooltip
      look="slip"
      within={TOAST_PADDING_PX}
      content={t('shortcuts.projects.undo')}
      shortcut={formatShortcut(UNDO_KEYS, mac).join(mac ? '' : '+')}
    >
      {button}
    </Tooltip>
  );
};

interface ToastWay {
  readonly label: string;
  readonly run: () => void;
}

/** What a toast offers: its action beside the words; with a way before it, both in a row of their own under them, it last. */
const ToastActions = ({
  first,
  action,
  undoes,
  describedBy,
  onAction,
}: {
  readonly first: ToastWay | null;
  readonly action: ToastWay | null;
  /** Whether its action is the Undo that Cmd/Ctrl+Z does next. */
  readonly undoes: boolean;
  readonly describedBy: string | undefined;
  readonly onAction: (run: () => void) => void;
}): React.JSX.Element | null => {
  const last =
    action === null ? null : (
      <ToastActionButton
        label={action.label}
        describedBy={describedBy}
        undoes={undoes}
        onPress={() => {
          onAction(action.run);
        }}
      />
    );
  if (first === null) return last;
  return (
    <span className="flex basis-full justify-end gap-3">
      <ToastActionButton label={first.label} describedBy={describedBy} onPress={first.run} />
      {last}
    </span>
  );
};

/** An item's key as words name it: the project's letters, a hyphen, the number. */
const ITEM_KEY = /(\p{Lu}[\p{Lu}\p{N}]*-\p{N}+)/u;

/** The line of what was left out, each item's key kept whole: a line may break at a hyphen, and "IAS-" says nothing (#2749). */
const keysWhole = (words: string): readonly React.ReactNode[] =>
  // Split by a captured pattern, every second part is a key.
  words.split(ITEM_KEY).map((part, at) =>
    at % 2 === 1 ? (
      <span key={at} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );

/** A toast's lead and words; `id` names the words for the buttons they describe. */
const ToastWords = ({
  toast,
  id,
}: {
  readonly toast: Toast;
  readonly id: string | undefined;
}): React.JSX.Element => (
  <>
    {toast.lead === undefined ? null : (
      <span
        aria-hidden="true"
        className={cn(
          'mt-hair inline-flex shrink-0',
          toast.tone === 'error' ? 'text-toast-danger' : 'text-toast-ink-muted',
        )}
      >
        {toast.lead}
      </span>
    )}
    <span key={toast.said} id={id} className="min-w-0 flex-1 break-words">
      {toast.title === undefined ? null : (
        <strong className="block truncate font-semibold">{toast.title}</strong>
      )}
      {toast.message}
      {toast.detail === undefined ? null : (
        <span data-toast-detail="" className="block text-toast-ink-muted">
          {keysWhole(toast.detail)}
        </span>
      )}
    </span>
  </>
);

interface Drawn {
  readonly toast: Toast;
  readonly out: boolean;
}

/**
 * As they came, those that wait for the person last, at the foot: what comes and goes over them moves none of them, and in a
 * window too low for all it is they that go under its foot until the others have gone, never an Undo or an error.
 */
const inOrder = (drawn: readonly Drawn[]): readonly Drawn[] => [
  ...drawn.filter(({ toast }) => !waitsForPerson(toast)),
  ...drawn.filter(({ toast }) => waitsForPerson(toast)),
];

/** The Projects toasts, bottom centre; one stack, mounted once by the Projects page. */
export const WorkToaster = ({
  hoverHoldMs = HOVER_HOLD_MS,
}: {
  /** How long a resting pointer holds a toast; a test makes it short. */
  readonly hoverHoldMs?: number;
} = {}): React.JSX.Element => {
  const { t } = useI18n();
  const live = useStore(workStore, (state) => state.toasts);
  const foot = useAboveFoot(['bar'], 'var(--space-6)');
  // A narrow window has no room beside the shell's toasts: these stand above them.
  const { foot: footNarrow, fits } = useToastsPlace(
    ['bar', 'composer', 'sheet', 'toasts'],
    'var(--space-6)',
  );
  const { pause, resume, release, hold, fit } = workStore.getState();
  useEffect(() => {
    drawnStacks += 1;
    return (): void => {
      drawnStacks -= 1;
      release();
    };
  }, [release]);
  useHeldWhileCovered(hold);
  const { ref: stack, leave, act } = useToastStack(workStore);
  // Per toast, what ends the hold of a pointer resting on it.
  const holds = useRef(new Map<number, () => void>());
  const endHold = (id: number): void => {
    holds.current.get(id)?.();
    holds.current.delete(id);
  };
  useEffect(
    () => (): void => {
      for (const end of holds.current.values()) end();
      holds.current.clear();
    },
    [],
  );
  // A toast gone from the store stays drawn while it sinks away.
  const [leaving, setLeaving] = useState<readonly Toast[]>([]);
  const shown = useRef<readonly Toast[]>([]);
  // Each sinking toast's own timer, kept past the next change of the stack: one shown just after another was dismissed (a view
  // renamed as it is made) once cleared the timer, and the dismissed toast stayed drawn for good. Cleared only as the stack goes.
  const sinking = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const gone = shown.current.filter((was) => !live.some((toast) => toast.id === was.id));
    shown.current = live;
    if (gone.length === 0) return;
    setLeaving((was) => [...was, ...gone]);
    const timer = setTimeout(() => {
      sinking.current.delete(timer);
      setLeaving((was) => was.filter((toast) => !gone.includes(toast)));
    }, LEAVE_MS);
    sinking.current.add(timer);
  }, [live]);
  useEffect(() => {
    const timers = sinking.current;
    return (): void => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    fit(fits);
  }, [fit, fits]);
  useEffect(keepFocusClearSoon, [live, leaving, footNarrow]);
  useRowsClear(live, leaving);
  // Two that wait for the person have buttons of the same names: each is described by its own toast's words.
  const stackId = useId();
  const wordsId = (toast: Toast): string | undefined =>
    waitsForPerson(toast) ? `${stackId}-${String(toast.id)}` : undefined;
  // The key takes back the newest change alone, so an older toast's Undo does not name it.
  const lastUndo = live.findLast(({ action }) => action?.label === t('common.undo'))?.id;
  const drawn = inOrder([
    ...leaving.map((toast) => ({ toast, out: true })),
    ...live.map((toast) => ({ toast, out: false })),
  ]);
  return (
    <div
      ref={stack}
      aria-live="polite"
      data-work-toasts=""
      {...TOASTS}
      // Its foot is where the toasts end; they fill it upwards, and stop at the window's top where a tall sheet leaves too little.
      className={stackClasses}
      style={{ '--toasts-foot': foot, '--toasts-foot-narrow': footNarrow } as React.CSSProperties}
    >
      {drawn.map(({ toast, toast: { action, firstAction }, out }) => (
        <div
          key={toast.id}
          {...aToast(toast.id)}
          {...(toast.tone === 'error' ? { role: 'alert' } : {})}
          className={cn(
            toastClasses,
            firstAction !== null && 'flex-wrap',
            out ? 'animate-work-toast-out' : 'animate-work-toast-in',
          )}
          onPointerEnter={(event) => {
            pause(toast.id);
            endHold(toast.id);
            const held = event.currentTarget;
            holds.current.set(
              toast.id,
              browserSchedule(() => {
                holds.current.delete(toast.id);
                if (!held.contains(document.activeElement)) resume(toast.id);
              }, hoverHoldMs),
            );
          }}
          onPointerLeave={(event) => {
            endHold(toast.id);
            if (!event.currentTarget.contains(document.activeElement)) resume(toast.id);
          }}
          onFocus={() => {
            pause(toast.id);
          }}
          onBlur={(event) => {
            // A pointer still on it holds it only while its hold lasts.
            if (
              !event.currentTarget.contains(event.relatedTarget) &&
              !(event.currentTarget.matches(':hover') && holds.current.has(toast.id))
            )
              resume(toast.id);
          }}
        >
          <ToastWords toast={toast} id={wordsId(toast)} />
          {out ? null : (
            <ToastActions
              first={firstAction}
              action={action}
              undoes={toast.id === lastUndo}
              describedBy={wordsId(toast)}
              onAction={(run) => {
                if (toast.staysOnAction === true) run();
                else act(toast.id, run);
              }}
            />
          )}
          {toast.closeLabel === undefined || out ? null : (
            <CloseToast
              label={toast.closeLabel}
              describedBy={wordsId(toast)}
              onClose={() => {
                leave(toast.id);
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
};
