/**
 * The Projects screens' toast (approved design, 2026-11-30): the shared toast store's `work` toasts — dark, bottom centre,
 * at most three, rising 12px in and sinking as they go — with the design's lead (a glyph, or a person's face for "changed
 * by"), a quieter second line and one action. An error leads with the alert glyph in red and is said at once. Its own store,
 * made as chat's is (`createToastStore`), drawn by `WorkToaster`, which the Projects page mounts; it loads with the module,
 * so the shell carries none of it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { cn } from '../../../ui/cn';
import { browserSchedule } from '../../../lib/schedule';
import { createToastStore, type Toast } from '../../../ui/toast';
import { A_TOAST, keepFocusClearSoon, useAboveFoot } from '../../../ui/window-foot';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { isApiError } from '../../../data/errors';
import { useContentPorts } from '../../content/content-ports';
import { Face } from './face';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';
import { MODAL_PANEL, tabRound } from './phone-cycle';

interface WorkToastInput {
  readonly message: string;
  readonly detail?: string;
  /** The glyph at its start (check after a change, eye after following…); an error's is always the alert. */
  readonly glyph?: WorkGlyphName;
  /** A person at its start in place of a glyph: who changed what you were editing. */
  readonly face?: { readonly name: string; readonly username: string };
  readonly tone?: 'info' | 'error';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly durationMs?: number;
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
  const there = (): boolean => workStore.getState().toasts.some((toast) => toast.id === id);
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

/**
 * The quieter line of a toast that says a failed request: the request's id, for the person to quote (design §6.34); nothing
 * where the failure carries none. Spread into the toast's input.
 */
export const requestDetail = (t: Translate, failure: unknown): { readonly detail?: string } => {
  const id = requestIdOf(failure);
  return id === null ? {} : { detail: t('projects.requestId', { id: shortRequestId(id) }) };
};

/**
 * The one toast every Projects screen says things through. The same object on every render: a callback or a memo that names
 * it is not made again when its screen draws again, so the views' bar and the List's rows stay as drawn for an item's change
 * (D-369, D-448). It reads the store when it is called.
 */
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
    return workStore.getState().show({
      ...(input.actionLabel === undefined ? {} : { durationMs: ACTION_TOAST_MS }),
      ...(lead === undefined ? {} : { lead }),
      ...(tone === undefined ? {} : { tone }),
      ...input,
    });
  },
};

export const useWorkToast = (): WorkToast => workToast;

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
  const { t } = useI18n();
  return useCallback(
    (text: string, copied: string): void => {
      const { show } = workStore.getState();
      copy(text).then(
        () => {
          show({ message: copied, lead: <WorkGlyph name="link" /> });
        },
        () => {
          show({ message: t('failure.copy'), tone: 'error', lead: <WorkGlyph name="alert" /> });
        },
      );
    },
    [copy, t],
  );
};

/** At most three at once: the oldest goes when a fourth comes. */
const WORK_TOAST_MAX = 3;
/** How long a toast takes to sink away (`duration-opening`). */
const LEAVE_MS = 150;
/**
 * How long a pointer resting on a toast holds it (r3 M2): long enough to read it and reach its action, never for ever, since a
 * pointer comes to rest there on its way to the control under it. The focus in it still holds it while it is there.
 */
const HOVER_HOLD_MS = 10_000;

const stackClasses =
  'pointer-events-none fixed inset-x-4 top-2 bottom-(--toasts-foot) z-toast mx-auto flex max-w-toast-wide flex-col items-center justify-end-safe gap-2 empty:hidden max-phone:bottom-(--toasts-foot-phone)';
const toastClasses =
  'work-type work-inverse work-surface pointer-events-auto flex w-full items-start gap-2 rounded-popover bg-toast-bg py-3 pr-3 pl-3-5 text-note text-toast-ink shadow-float';

/** The Projects toasts, bottom centre; one stack, mounted once by the Projects page. */
export const WorkToaster = ({
  hoverHoldMs = HOVER_HOLD_MS,
}: {
  /** How long a resting pointer holds a toast; a test makes it short. */
  readonly hoverHoldMs?: number;
} = {}): React.JSX.Element => {
  const live = useStore(workStore, (state) => state.toasts);
  const foot = useAboveFoot(['bar'], 'var(--space-6)');
  // A phone is as wide as one toast: the shell's stand in the same place, and these stand above them.
  const footPhone = useAboveFoot(['bar', 'sheet', 'toasts'], 'var(--space-6)');
  useEffect(() => {
    drawnStacks += 1;
    return (): void => {
      drawnStacks -= 1;
    };
  }, []);
  const { dismiss, pause, resume } = workStore.getState();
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
    for (const old of live.slice(0, Math.max(0, live.length - WORK_TOAST_MAX))) dismiss(old.id);
  }, [live, dismiss]);
  useEffect(keepFocusClearSoon, [live, leaving, footPhone]);
  const drawn = [
    ...leaving.map((toast) => ({ toast, out: true })),
    ...live.map((toast) => ({ toast, out: false })),
  ];
  return (
    <div
      aria-live="polite"
      data-work-toasts=""
      // Its foot is where the toasts end; they fill it upwards, and stop at the window's top where a tall sheet leaves too little.
      className={stackClasses}
      style={{ '--toasts-foot': foot, '--toasts-foot-phone': footPhone } as React.CSSProperties}
      onKeyDown={(event) => {
        // While the item panel covers a phone's page, Tab goes from a toast back into it, round (`phone-cycle.ts`).
        const panel = document.querySelector(MODAL_PANEL);
        if (panel !== null) tabRound(event, panel);
      }}
    >
      {drawn.map(({ toast, out }) => (
        <div
          key={toast.id}
          {...A_TOAST}
          {...(toast.tone === 'error' ? { role: 'alert' } : {})}
          className={cn(toastClasses, out ? 'animate-work-toast-out' : 'animate-work-toast-in')}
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
          onKeyDown={(event) => {
            if (event.key === 'Escape') dismiss(toast.id);
          }}
        >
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
          <span className="min-w-0 flex-1 break-words">
            {toast.message}
            {toast.detail === undefined ? null : (
              <span className="block text-toast-ink-muted">{toast.detail}</span>
            )}
          </span>
          {toast.action === null || out ? null : (
            <button
              type="button"
              // 20 tall as words; the press it takes is 32 (polish v5.2: no target under 24).
              className="relative h-5 shrink-0 rounded-check px-1 text-control font-semibold text-toast-action after:absolute after:-inset-x-1 after:top-1/2 after:h-control after:-translate-y-1/2 hover:underline"
              onClick={() => {
                toast.action?.run();
                dismiss(toast.id);
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
};
