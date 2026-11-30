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
 * No library: this is a list in a store, a timer per entry and a region. The timer
 * is an argument (`Schedule`, the realtime client's own type) so a test advances
 * time by calling a function, and the store is created by the provider, not at
 * import, so the build can prerender without a clock.
 */
import { createContext, useContext, useState } from 'react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Schedule } from '../lib/schedule';
import { browserSchedule } from '../lib/schedule';
import { Button } from './button';
import { IconButton } from './icon-button';
import { cn } from './cn';

/** Long enough to read a sentence and reach for Undo; short enough not to pile up. */
export const TOAST_DURATION_MS = 6_000;

/** The Projects product's toast (approved design, 2026-11-30): dark, bottom centre, at most three. */
export const WORK_TOAST_MAX = 3;
/** How long a Projects toast takes to sink away before it is gone (`duration-opening`; 0 is never waited on). */
const WORK_TOAST_LEAVE_MS = 150;

interface ToastInput {
  /** `work`: the Projects product's dark toast at the bottom centre; chat's raised card otherwise. */
  readonly look?: 'work';
  /** A Projects toast's glyph or face at its start: decorative, the words say it. */
  readonly lead?: React.ReactNode;
  /** A Projects toast's second line, quieter. */
  readonly detail?: string;
  /** An error is said at once (`role="alert"`), its glyph in red. */
  readonly tone?: 'info' | 'error';
  readonly title?: string;
  readonly tag?: string;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly durationMs?: number;
}

interface Toast {
  readonly look?: 'work';
  readonly lead?: React.ReactNode;
  readonly detail?: string;
  readonly tone?: 'info' | 'error';
  /** A Projects toast on its way out: drawn sinking, then gone. */
  readonly leaving?: boolean;
  readonly title?: string;
  readonly tag?: string;
  readonly id: number;
  readonly message: string;
  readonly action: { readonly label: string; readonly run: () => void } | null;
  readonly durationMs: number;
}

export interface ToastState {
  readonly toasts: readonly Toast[];
  readonly show: (input: ToastInput) => number;
  readonly dismiss: (id: number) => void;
  /** Stops the clock on a toast being read; `resume` starts it again from the full duration. */
  readonly pause: (id: number) => void;
  readonly resume: (id: number) => void;
}

export const createToastStore = (schedule: Schedule): StoreApi<ToastState> => {
  let next = 1;
  const timers = new Map<number, () => void>();
  const paused = new Set<number>();

  const store = createStore<ToastState>()((set, get) => {
    const stop = (id: number): void => {
      timers.get(id)?.();
      timers.delete(id);
    };
    const start = (id: number): void => {
      stop(id);
      const toast = get().toasts.find((candidate) => candidate.id === id);
      if (toast === undefined || paused.has(id)) return;
      timers.set(
        id,
        schedule(() => {
          get().dismiss(id);
        }, toast.durationMs),
      );
    };
    return {
      toasts: [],
      show: (input): number => {
        const id =
          (input.tag === undefined
            ? undefined
            : get().toasts.find((toast) => toast.tag === input.tag)?.id) ?? next++;
        const action =
          input.actionLabel === undefined || input.onAction === undefined
            ? null
            : { label: input.actionLabel, run: input.onAction };
        const toast: Toast = {
          id,
          ...(input.look === undefined ? {} : { look: input.look }),
          ...(input.lead === undefined ? {} : { lead: input.lead }),
          ...(input.detail === undefined ? {} : { detail: input.detail }),
          ...(input.tone === undefined ? {} : { tone: input.tone }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.tag === undefined ? {} : { tag: input.tag }),
          message: input.message,
          action,
          durationMs: input.durationMs ?? TOAST_DURATION_MS,
        };
        set((state) => ({
          toasts: state.toasts.some((entry) => entry.id === id)
            ? state.toasts.map((entry) => (entry.id === id ? toast : entry))
            : [...state.toasts, toast],
        }));
        start(id);
        // At most three Projects toasts at once: the oldest goes when a fourth comes.
        if (toast.look === 'work') {
          const work = get().toasts.filter(
            (entry) => entry.look === 'work' && entry.leaving !== true,
          );
          for (const old of work.slice(0, Math.max(0, work.length - WORK_TOAST_MAX)))
            get().dismiss(old.id);
        }
        return id;
      },
      dismiss: (id): void => {
        stop(id);
        paused.delete(id);
        const toast = get().toasts.find((entry) => entry.id === id);
        if (toast?.look === 'work' && toast.leaving !== true) {
          set((state) => ({
            toasts: state.toasts.map((entry) =>
              entry.id === id ? { ...entry, leaving: true } : entry,
            ),
          }));
          schedule(() => {
            set((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) }));
          }, WORK_TOAST_LEAVE_MS);
          return;
        }
        set((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) }));
      },
      pause: (id): void => {
        paused.add(id);
        stop(id);
      },
      resume: (id): void => {
        paused.delete(id);
        start(id);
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
}

export const useToast = (): UseToast => {
  const store = useToastStore();
  const show = useStore(store, (state) => state.show);
  const dismiss = useStore(store, (state) => state.dismiss);
  return { show, dismiss };
};

const workStackClasses =
  'pointer-events-none fixed inset-x-4 bottom-6 z-toast mx-auto flex max-w-toast-wide flex-col items-center gap-2 empty:hidden';

const workToastClasses =
  'work-type pointer-events-auto flex w-full items-start gap-2-5 rounded-xl bg-toast-bg py-3 pr-3 pl-3-5 text-note text-toast-ink shadow-float';

const toastClasses =
  'pointer-events-auto flex max-w-toast items-center gap-3 rounded-2xl border-hairline border-border-subtle bg-surface-100 py-2 pl-3 pr-2 text-body text-ink shadow-float animate-rise-in';

interface ToasterProps {
  /** The dismiss button's name, in the interface's language. */
  readonly dismissLabel: string;
}

export const Toaster = ({ dismissLabel }: ToasterProps): React.JSX.Element => {
  const store = useToastStore();
  const toasts = useStore(store, (state) => state.toasts);
  const { dismiss, pause, resume } = store.getState();
  /** The clock stops while a toast is read: under the pointer or with focus in it. */
  const reading = (id: number): React.HTMLAttributes<HTMLDivElement> => ({
    onPointerEnter: (): void => {
      pause(id);
    },
    onPointerLeave: (event): void => {
      if (!event.currentTarget.contains(document.activeElement)) resume(id);
    },
    onFocus: (): void => {
      pause(id);
    },
    onBlur: (event): void => {
      if (
        !event.currentTarget.contains(event.relatedTarget) &&
        !event.currentTarget.matches(':hover')
      )
        resume(id);
    },
    onKeyDown: (event): void => {
      if (event.key === 'Escape') dismiss(id);
    },
  });
  return (
    <>
      <div
        role="status"
        className="pointer-events-none fixed bottom-16 left-4 right-4 z-toast flex flex-col items-start gap-2 max-narrow:bottom-4"
      >
        {toasts
          .filter((toast) => toast.look !== 'work')
          .map((toast) => (
            <div key={toast.id} className={toastClasses} {...reading(toast.id)}>
              <span className="min-w-0 break-words">
                {toast.title !== undefined && (
                  <strong className="block text-label">{toast.title}</strong>
                )}
                {toast.message}
              </span>
              {toast.action === null ? null : (
                <Button
                  variant="ghost"
                  onClick={() => {
                    toast.action?.run();
                    dismiss(toast.id);
                  }}
                >
                  {toast.action.label}
                </Button>
              )}
              <IconButton
                label={dismissLabel}
                glyph="close"
                onClick={() => {
                  dismiss(toast.id);
                }}
              />
            </div>
          ))}
      </div>
      <div aria-live="polite" className={workStackClasses}>
        {toasts
          .filter((toast) => toast.look === 'work')
          .map((toast) => (
            <div
              key={toast.id}
              {...(toast.tone === 'error' ? { role: 'alert' } : {})}
              className={cn(
                workToastClasses,
                toast.leaving === true ? 'animate-work-toast-out' : 'animate-work-toast-in',
              )}
              {...reading(toast.id)}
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
                {toast.title !== undefined && (
                  <strong className="block font-semibold">{toast.title}</strong>
                )}
                {toast.message}
                {toast.detail === undefined ? null : (
                  <span className="block text-toast-ink-muted">{toast.detail}</span>
                )}
              </span>
              {toast.action === null ? null : (
                <button
                  type="button"
                  className="h-5 shrink-0 rounded-check px-1 text-control font-semibold text-toast-action hover:underline"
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
    </>
  );
};
