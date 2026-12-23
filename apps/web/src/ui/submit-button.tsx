/**
 * A form's one submit button, saying what its press is doing on itself: its words at rest, a turning ring while the server is
 * asked, a tick once it said yes. The three faces share one cell (`stacked-faces`, `index.css`), so the button never changes
 * size; the one that shows is its name, and the form's own live region says each once.
 *
 * While it works, and while the form is `held` (a wait the server asked for), it is `aria-disabled` and refuses the press:
 * never `disabled`, which would drop the focus and its ring. A held one reads as unavailable; a working one keeps its fill.
 */
import { Icon } from '../components/icon';
import { cn } from './cn';

export type SubmitPhase = 'idle' | 'busy' | 'done';

interface SubmitButtonProps {
  readonly phase: SubmitPhase;
  /** The server asked for a wait: nothing is sent until it is over, and the sentence beside the button says until when. */
  readonly held?: boolean;
  readonly busyLabel: string;
  readonly doneLabel: string;
  /** Its words at rest. */
  readonly children: string;
}

const FILL =
  'work-on-fill border-transparent bg-primary text-on-accent shadow-primary not-focus-visible:hover:bg-primary-hover not-focus-visible:active:bg-primary-press';
const WORKING =
  'work-on-fill cursor-progress border-transparent bg-primary text-on-accent shadow-primary';
const HELD = 'cursor-not-allowed border-border-subtle bg-surface-200 text-ink-muted';

const Face = ({
  on,
  children,
}: {
  readonly on: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span data-face="" aria-hidden={!on} {...(on ? { 'data-on': '' } : {})}>
    <span className="inline-flex items-center gap-2">{children}</span>
  </span>
);

export const SubmitButton = ({
  phase,
  held = false,
  busyLabel,
  doneLabel,
  children,
}: SubmitButtonProps): React.JSX.Element => {
  const working = phase !== 'idle';
  const refuses = working || held;
  return (
    <button
      type="submit"
      aria-disabled={refuses || undefined}
      onClick={(event) => {
        if (refuses) event.preventDefault();
      }}
      className={cn(
        'press-submit inline-flex h-input w-full items-center justify-center rounded-control border-hairline px-4 text-body font-medium max-phone:h-touch',
        working ? WORKING : held ? HELD : FILL,
      )}
    >
      <span className="stacked-faces">
        <Face on={phase === 'idle'}>{children}</Face>
        <Face on={phase === 'busy'}>
          <span className={cn('inline-flex', phase === 'busy' && 'action-spin')}>
            <Icon name="working" />
          </span>
          {busyLabel}
        </Face>
        <Face on={phase === 'done'}>
          <Icon name="done" />
          {doneLabel}
        </Face>
      </span>
    </button>
  );
};
