/**
 * A button whose press does work the server answers (buttons v1 §6): Create, Save. It shows its cycle (`action-cycle.ts`) on
 * itself, never moving the focus: at rest, a turning ring and "Creating…" only when the answer is slow, solid green "Created",
 * or "Try again" in red. It keeps its width through all of them, and its name is always its words at rest, so a screen reader
 * hears what it is; what happens is said in its own polite line: the waiting words once they show, then Created or the
 * failure, each once. Where the screen's toast says the work was made, Created is the toast's to say alone. While it works it is `aria-disabled` and `aria-busy`, never
 * `disabled`, which would drop the focus and its ring.
 *
 * Openers (New item, New project) are plain buttons: they answer at once, so they only sink as they are pressed.
 */
import { forwardRef } from 'react';
import type { Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import type { ActionCycle } from './action-cycle';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';
import { workButtonClasses, type ButtonHeight, type PhoneHeight, type Tier } from './work-button';

export interface ActionLabels {
  /** While it waits: "Creating…". */
  readonly pending: string;
  /** Once done, briefly: "Created". */
  readonly done: string;
  /** Once failed, until pressed again or a few seconds pass: "Try again". */
  readonly retry: string;
  /** Said politely once it fails; the reason itself is the screen's to say, where it says it now. */
  readonly failed: string;
}

export interface ActionButtonProps extends Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'children' | 'onClick'
> {
  readonly cycle: ActionCycle;
  /** Its work, run through the cycle on a press; a submit button leaves it to its form, whose submit calls `cycle.press`. */
  readonly work?: () => Promise<unknown>;
  /** What the dialog or form does once its work is done, after "Created" has shown (see `ActionCycle.press`). */
  readonly afterDone?: () => void;
  readonly labels: ActionLabels;
  readonly tier?: Tier;
  readonly height?: ButtonHeight;
  /** As `WorkButton`'s: 44 on a phone where it asks for the touch target. */
  readonly phone?: PhoneHeight;
  readonly glyph?: WorkGlyphName;
  /** The screen says a success in a toast of its own: the polite line then leaves Created to it, so it is heard once. */
  readonly toastSaysDone?: boolean;
  /** Its words at rest, and always its name. */
  readonly children: string;
}

/** A Create's words through its cycle. */
export const createLabels = (t: Translate): ActionLabels => ({
  pending: t('projects.action.creating'),
  done: t('projects.action.created'),
  retry: t('projects.action.retry'),
  failed: t('projects.action.notCreated'),
});

/** A Save's words through its cycle. */
export const saveLabels = (t: Translate): ActionLabels => ({
  pending: t('projects.action.saving'),
  done: t('projects.action.saved'),
  retry: t('projects.action.retry'),
  failed: t('projects.action.notSaved'),
});

/** Marks the face that shows (`stacked-faces`, `index.css`). */
const on = (shown: boolean): { readonly 'data-on'?: '' } => (shown ? { 'data-on': '' } : {});

export const ActionButton = forwardRef<HTMLButtonElement, ActionButtonProps>(
  (
    {
      cycle,
      work,
      afterDone,
      labels,
      tier = 'primary',
      height,
      phone,
      glyph,
      toastSaysDone = false,
      type = 'button',
      className,
      children,
      ...rest
    },
    ref,
  ) => {
    const { phase } = cycle;
    const busy = phase === 'waiting' || phase === 'pending';
    const ended = phase === 'done' || phase === 'failed' ? phase : undefined;
    return (
      <>
        <button
          {...rest}
          ref={ref}
          type={type}
          data-phase={phase}
          aria-busy={busy || undefined}
          aria-disabled={busy || undefined}
          onClick={(event) => {
            // Working already: neither the work again nor the form's submit.
            if (busy) {
              event.preventDefault();
              return;
            }
            if (work !== undefined) cycle.press(work, afterDone);
          }}
          className={cn('group', workButtonClasses(tier, height, ended, phone), className)}
        >
          <span className="stacked-faces">
            <span data-face="" {...on(phase === 'idle' || phase === 'waiting')}>
              {glyph === undefined ? null : <WorkGlyph name={glyph} />}
              {children}
            </span>
            <span data-face="" aria-hidden="true" {...on(phase === 'pending')}>
              <WorkGlyph name="waiting" className="action-spin" />
              {labels.pending}
            </span>
            <span data-face="" aria-hidden="true" {...on(phase === 'done')}>
              <WorkGlyph name="drawn" />
              {labels.done}
            </span>
            <span data-face="" aria-hidden="true" {...on(phase === 'failed')}>
              <WorkGlyph name="refresh" />
              {labels.retry}
            </span>
          </span>
        </button>
        <VisuallyHidden role="status" aria-live="polite">
          {phase === 'pending'
            ? labels.pending
            : phase === 'done' && !toastSaysDone
              ? labels.done
              : phase === 'failed'
                ? labels.failed
                : ''}
        </VisuallyHidden>
      </>
    );
  },
);
ActionButton.displayName = 'ActionButton';
