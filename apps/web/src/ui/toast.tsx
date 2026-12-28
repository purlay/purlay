/**
 * A short message that leaves by itself, with an optional way to take the action
 * back — "Pasted text became a code block · Undo" (`UX.md` §5).
 *
 * **A toast is a live region, and the region exists before any toast does.**
 * Screen readers announce changes to a live region they already know about;
 * inserting a region and its content together is announced by some and not by
 * others. So `<Toaster />` mounts once, empty, `role="status"`, and toasts arrive
 * inside it.
 *
 * **It waits while it is being read or used.** The timer stops while the pointer
 * is over a toast or focus is in it, and starts again from the full duration when
 * both leave: an action that disappears as the cursor reaches it is worse than no
 * action. Escape dismisses the toast that has focus.
 *
 * **One that is drawn stays until its time is up or it is put away; one there is no room for waits its turn** (D-494): not drawn,
 * so not said, its time not begun. An error waits for nothing; where room is counted, no more than `TOASTS_MAX` are drawn for
 * all that, the oldest that is not being read going, as at a desk (`crowdOut`, #2499). One that waits for the person (`closeLabel`) stands beside them all: it is not counted, never goes
 * for another, and only another of its kind waits for it (#2490).
 *
 * No library: this is a list in a store, a timer per entry and a region. The timer
 * is an argument (`Schedule`, the realtime client's own type) so a test advances
 * time by calling a function, and the store is created by the provider, not at
 * import, so the build can prerender without a clock.
 */
import { createContext, useContext, useEffect, useState } from 'react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { forgetWithPerson, useSaidWhileHere } from '../lib/page-person';
import type { Schedule } from '../lib/schedule';
import { browserSchedule } from '../lib/schedule';
import { Button } from './button';
import { cn } from './cn';
import { IconButton } from './icon-button';
import { useHeldWhileCovered } from './over-toasts';
import { TOASTS } from './layers';
import { useToastStack } from './toast-round';
import { aToast, TOASTS_MAX, toastsAtFoot, useToastsPlace } from './window-foot';

/** Long enough to read a sentence and reach for Undo; short enough not to pile up. */
export const TOAST_DURATION_MS = 6_000;

interface ToastInput {
  /**
   * A product's own toaster's fields (the Projects screens', `features/projects/parts/work-toast`, which keeps a store of
   * its own made here): its glyph or face, a quieter line, an error's tone.
   */
  readonly lead?: React.ReactNode;
  readonly detail?: string;
  readonly tone?: 'info' | 'error';
  readonly title?: string;
  readonly tag?: string;
  readonly message: string;
  /**
   * It says where something is and its action goes there: on a narrow window the whole toast is that action, its words one line for
   * the title and one for the message, cut with an ellipsis (#2474). Never an Undo, nor words that must be read whole.
   */
  readonly opens?: boolean;
  /** The message on a narrow window, where it is shorter for standing right under the title. */
  readonly brief?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  /**
   * A second way on, drawn before the action: "F-59 olarak fikirlere eklendi · Düzenle · Geri al" (D-450 §11.5), the Undo
   * kept last, beside the close, where every other toast has it.
   */
  readonly firstActionLabel?: string;
  readonly onFirstAction?: () => void;
  readonly durationMs?: number;
  /**
   * The name of its Close, for a toast that waits until the person closes it or takes its action, whatever its duration: what
   * it offers is nowhere else (#2490). Only the Projects toaster draws it; the shell's has a Close on every toast.
   */
  readonly closeLabel?: string;
  /** Its action takes nothing away: the toast stays for it to be done again, as a text only here is copied again (#2554). */
  readonly staysOnAction?: boolean;
}

interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

export interface Toast {
  readonly lead?: React.ReactNode;
  readonly detail?: string;
  readonly tone?: 'info' | 'error';
  readonly title?: string;
  readonly tag?: string;
  readonly id: number;
  readonly message: string;
  readonly opens?: boolean;
  readonly brief?: string;
  /**
   * An error's, new each time it is said: the key of its words. The same words written in place change nothing in the live
   * region, so a screen reader would not hear an error again.
   */
  readonly said?: number;
  readonly action: ToastAction | null;
  readonly firstAction: ToastAction | null;
  readonly durationMs: number;
  readonly closeLabel?: string;
  readonly staysOnAction?: boolean;
}

const actionOf = (label: string | undefined, run: (() => void) | undefined): ToastAction | null =>
  label === undefined || run === undefined ? null : { label, run };

/** It waits for the person: no time, no maximum and no error takes it away, and it takes no place from those that pass. */
export const waitsForPerson = ({ closeLabel }: Toast): boolean => closeLabel !== undefined;
const passes = (toast: Toast): boolean => !waitsForPerson(toast);

/** How many that can be missed wait: the newest. One with an action (an Undo) is not dropped before it was seen. */
const WAITING_MAX = 3;
/** Plain words, or a message the inbox keeps too. */
const canBeMissed = (toast: Toast): boolean =>
  passes(toast) && (toast.action === null || toast.opens === true);
const newestWaiting = (waiting: readonly Toast[]): readonly Toast[] => {
  const dropped = waiting.filter(canBeMissed).slice(0, -WAITING_MAX);
  return waiting.filter((toast) => !dropped.includes(toast));
};

/**
 * Whether what is asked is the toast already there: by its tag, or else an error with no way on, said in the same words. One
 * with an action is its own, as each takes a different thing back or tries it again.
 */
const sameAs =
  (input: ToastInput) =>
  (there: Toast): boolean =>
    input.tag !== undefined
      ? there.tag === input.tag
      : input.tone === 'error' &&
        there.tone === 'error' &&
        there.tag === undefined &&
        input.onAction === undefined &&
        input.onFirstAction === undefined &&
        there.action === null &&
        there.firstAction === null &&
        there.message === input.message &&
        there.title === input.title &&
        there.detail === input.detail;

export interface ToastState {
  /** Those drawn. */
  readonly toasts: readonly Toast[];
  /** Those there is no room for yet, in the order they came. */
  readonly waiting: readonly Toast[];
  /** The stack says how many it has room for. With less than before, those drawn stay. */
  readonly fit: (room: number) => void;
  readonly show: (input: ToastInput) => number;
  readonly dismiss: (id: number) => void;
  /**
   * Of those `counted` names, takes the oldest away while there are more than the maximum: never one being read, nor `newest`,
   * the one just said. Answers with those of them still drawn. What a desk's stack does as a fourth comes (#2499); where room
   * is counted the store makes way by itself, for an error alone.
   */
  readonly crowdOut: (counted: (toast: Toast) => boolean, newest: number) => readonly number[];
  /** Takes every toast away: what was said to a person who has left is not said to whoever comes next (#2367). */
  readonly clear: () => void;
  /** Stops the clock on a toast being read; `resume` starts it again from the full duration. */
  readonly pause: (id: number) => void;
  readonly resume: (id: number) => void;
  /** Resumes every toast held: their stack left the page, and a held one would keep the next waiting for good. */
  readonly release: () => void;
  /** Stops every clock while the whole stack is covered (`over-toasts.ts`), and starts each again from its full duration. */
  readonly hold: (held: boolean) => void;
}

export const createToastStore = (schedule: Schedule): StoreApi<ToastState> => {
  let next = 1;
  let said = 0;
  const timers = new Map<number, () => void>();
  const paused = new Set<number>();
  let room = Infinity;
  let allHeld = false;

  const store = createStore<ToastState>()((set, get) => {
    const stop = (id: number): void => {
      timers.get(id)?.();
      timers.delete(id);
    };
    const start = (id: number): void => {
      stop(id);
      if (allHeld) return;
      const toast = get().toasts.find((candidate) => candidate.id === id);
      if (toast === undefined || paused.has(id)) return;
      // It waits to be closed: no time takes it away.
      if (waitsForPerson(toast)) return;
      timers.set(
        id,
        schedule(() => {
          get().dismiss(id);
        }, toast.durationMs),
      );
    };
    /** Each kind has the room to itself: one that waits for the person would keep every Undo after it waiting unseen. */
    const hasRoom = (toast: Toast): boolean =>
      get().toasts.filter((drawn) => waitsForPerson(drawn) === waitsForPerson(toast)).length < room;
    const fillRoom = (): void => {
      for (;;) {
        const { toasts, waiting } = get();
        const first = waiting.find(hasRoom);
        if (first === undefined) return;
        set({ toasts: [...toasts, first], waiting: waiting.filter((toast) => toast !== first) });
        start(first.id);
      }
    };
    /** While more than the maximum of those `counted` are drawn, the oldest that may go and nobody is reading goes. */
    const thin = (counted: (toast: Toast) => boolean, mayGo: (toast: Toast) => boolean): void => {
      for (;;) {
        const there = get().toasts.filter(counted);
        const oldest = there.find((toast) => mayGo(toast) && !paused.has(toast.id));
        if (there.length <= TOASTS_MAX || oldest === undefined) return;
        get().dismiss(oldest.id);
      }
    };
    /**
     * An error is drawn at once, so where room is counted the oldest that may go make way for it: none while the stack is
     * covered.
     */
    const makeWay = (mayGo: (toast: Toast) => boolean): void => {
      if (room !== Infinity && !allHeld) thin(passes, mayGo);
    };
    return {
      toasts: [],
      waiting: [],
      fit: (now): void => {
        room = now;
        fillRoom();
      },
      show: (input): number => {
        const id = [...get().toasts, ...get().waiting].find(sameAs(input))?.id ?? next++;
        // What was asked, whole (its words, title, tag and a product's own fields), with the actions and duration settled.
        const toast: Toast = {
          ...input,
          id,
          ...(input.tone === 'error' ? { said: ++said } : {}),
          action: actionOf(input.actionLabel, input.onAction),
          firstAction: actionOf(input.firstActionLabel, input.onFirstAction),
          durationMs: input.durationMs ?? TOAST_DURATION_MS,
        };
        const { toasts, waiting } = get();
        const inPlace = (entry: Toast): Toast => (entry.id === id ? toast : entry);
        if (toasts.some((entry) => entry.id === id)) set({ toasts: toasts.map(inPlace) });
        else if (toast.tone === 'error') {
          set({
            toasts: [...toasts, toast],
            waiting: waiting.filter((entry) => entry.id !== id),
          });
          makeWay((entry) => entry.id !== id);
        } else if (waiting.some((entry) => entry.id === id)) set({ waiting: waiting.map(inPlace) });
        else set({ waiting: newestWaiting([...waiting, toast]) });
        fillRoom();
        start(id);
        return id;
      },
      dismiss: (id): void => {
        stop(id);
        paused.delete(id);
        const without = (list: readonly Toast[]): readonly Toast[] =>
          list.filter((toast) => toast.id !== id);
        set((state) => ({ toasts: without(state.toasts), waiting: without(state.waiting) }));
        fillRoom();
      },
      crowdOut: (counted, newest): readonly number[] => {
        thin(counted, (toast) => toast.id !== newest);
        return get()
          .toasts.filter(counted)
          .map((toast) => toast.id);
      },
      clear: (): void => {
        set({ waiting: [] });
        for (const { id } of get().toasts) get().dismiss(id);
      },
      pause: (id): void => {
        paused.add(id);
        stop(id);
      },
      resume: (id): void => {
        paused.delete(id);
        start(id);
      },
      release: (): void => {
        for (const id of [...paused]) get().resume(id);
      },
      hold: (held): void => {
        if (held === allHeld) return;
        allHeld = held;
        for (const { id } of get().toasts) (held ? stop : start)(id);
        // What came meanwhile was not seen, so an Undo among it stays for its time.
        makeWay(canBeMissed);
      },
    };
  });
  return store;
};

const ToastContext = createContext<StoreApi<ToastState> | null>(null);

interface ToastProviderProps {
  readonly schedule?: Schedule;
  readonly children: React.ReactNode;
}

export const ToastProvider = ({ schedule, children }: ToastProviderProps): React.JSX.Element => {
  const [store] = useState(() => createToastStore(schedule ?? browserSchedule));
  useEffect(() => forgetWithPerson(store.getState().clear), [store]);
  return <ToastContext value={store}>{children}</ToastContext>;
};

const useToastStore = (): StoreApi<ToastState> => {
  const store = useContext(ToastContext);
  if (store === null) throw new Error('toasts need a <ToastProvider> above them');
  return store;
};

export interface UseToast {
  readonly show: (input: ToastInput) => number;
  readonly dismiss: (id: number) => void;
  readonly crowdOut: ToastState['crowdOut'];
}

export const useToast = (): UseToast => {
  const store = useToastStore();
  const show = useSaidWhileHere(useStore(store, (state) => state.show));
  const dismiss = useStore(store, (state) => state.dismiss);
  const crowdOut = useStore(store, (state) => state.crowdOut);
  return { show, dismiss, crowdOut };
};

const toastClasses =
  'pointer-events-auto flex max-w-toast items-center gap-3 rounded-overlay border-hairline border-border-subtle bg-surface-100 py-2 pl-3 pr-2 text-body text-ink shadow-float animate-rise-in';

/** On a narrow window, one that `opens`: as wide as the window lets it, and what the finger is on answers it. */
const opensClasses =
  'max-narrow:relative max-narrow:w-full max-narrow:has-data-opens:active:bg-surface-200';
/** Its button lies over the whole toast, its label not drawn but still its name; the close, drawn after it, stays on top. */
const wholeToastClasses =
  'max-narrow:absolute max-narrow:inset-0 max-narrow:h-auto max-narrow:rounded-overlay max-narrow:hover:bg-transparent max-narrow:active:bg-transparent';

/** An action runs, and its toast leaves: what it said is done. */
const ToastButton = ({
  action,
  onRun,
  whole = false,
}: {
  readonly action: ToastAction;
  readonly onRun: (run: () => void) => void;
  readonly whole?: boolean;
}): React.JSX.Element => (
  <Button
    variant="ghost"
    {...(whole
      ? { 'data-opens': '', 'aria-label': action.label, className: wholeToastClasses }
      : {})}
    onClick={() => {
      onRun(action.run);
    }}
  >
    {whole ? <span className="max-narrow:hidden">{action.label}</span> : action.label}
  </Button>
);

/** What a toast says. One that `opens` takes a line for each part on a narrow window; what is cut is cut to the eye alone. */
const Words = ({ toast }: { readonly toast: Toast }): React.JSX.Element => {
  const { title, message, brief, opens = false } = toast;
  if (!opens)
    return (
      <span
        key={toast.said}
        className={
          toast.firstAction === null ? 'min-w-0 break-words' : 'min-w-0 flex-1 break-words'
        }
      >
        {title !== undefined && <strong className="block text-label">{title}</strong>}
        {message}
      </span>
    );
  return (
    <span key={toast.said} className="min-w-0 break-words max-narrow:flex-1">
      {title !== undefined && (
        <strong className="block text-label max-narrow:truncate">{title}</strong>
      )}
      <span
        className={
          brief === undefined ? 'max-narrow:block max-narrow:truncate' : 'max-narrow:hidden'
        }
      >
        {message}
      </span>
      {brief === undefined ? null : (
        <span className="hidden truncate max-narrow:block">{brief}</span>
      )}
    </span>
  );
};

interface ToasterProps {
  /** The dismiss button's name, in the interface's language. */
  readonly dismissLabel: string;
}

export const Toaster = ({ dismissLabel }: ToasterProps): React.JSX.Element => {
  const store = useToastStore();
  const toasts = useStore(store, (state) => state.toasts);
  const { pause, resume, hold, fit } = store.getState();
  useHeldWhileCovered(hold);
  const { ref: stack, leave, act } = useToastStack(store);
  // On a narrow window, with no sidebar for the corner to be over, these stand above what is at its foot (#2433, #2474).
  const { foot, fits } = useToastsPlace(['bar', 'composer', 'sheet'], 'var(--space-4)');
  useEffect(() => {
    fit(fits);
  }, [fit, fits]);
  return (
    <div
      ref={stack}
      role="status"
      // Said beside the role: a dialog hides from a screen reader whatever is outside it but what says so (#2474).
      aria-live="polite"
      {...TOASTS}
      className="pointer-events-none fixed top-2 bottom-16 left-4 right-4 toasts-layer flex flex-col items-start justify-end-safe max-narrow:bottom-(--toasts-foot-narrow)"
      style={{ '--toasts-foot-narrow': foot } as React.CSSProperties}
    >
      {toasts.length === 0 ? null : (
        <div
          ref={toastsAtFoot}
          className="flex max-w-full flex-col items-start gap-2 max-narrow:w-full"
        >
          {toasts.map((toast) => {
            const done = (): void => {
              leave(toast.id);
            };
            const run = (action: () => void): void => {
              act(toast.id, action);
            };
            const opens = toast.opens === true;
            const close = (
              <IconButton
                label={dismissLabel}
                glyph="close"
                onClick={done}
                className={cn(opens && 'max-narrow:relative')}
              />
            );
            return (
              <div
                key={toast.id}
                {...aToast(toast.id)}
                className={cn(
                  toastClasses,
                  toast.firstAction !== null && 'flex-wrap gap-y-0',
                  opens && opensClasses,
                )}
                onPointerEnter={() => {
                  pause(toast.id);
                }}
                onPointerLeave={(event) => {
                  if (!event.currentTarget.contains(document.activeElement)) resume(toast.id);
                }}
                onFocus={() => {
                  pause(toast.id);
                }}
                onBlur={(event) => {
                  if (
                    !event.currentTarget.contains(event.relatedTarget) &&
                    !event.currentTarget.matches(':hover')
                  )
                    resume(toast.id);
                }}
              >
                <Words toast={toast} />
                {toast.firstAction === null ? null : (
                  // Two ways on take a row of their own under the words, which keep their one line; the close stays beside
                  // the words, and last in the order the keyboard reads, as in every toast.
                  <div className="order-last flex basis-full justify-end gap-1">
                    <ToastButton action={toast.firstAction} onRun={run} />
                    {toast.action === null ? null : (
                      <ToastButton action={toast.action} onRun={run} />
                    )}
                  </div>
                )}
                {toast.firstAction !== null || toast.action === null ? null : (
                  <ToastButton action={toast.action} onRun={run} whole={opens} />
                )}
                {close}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
