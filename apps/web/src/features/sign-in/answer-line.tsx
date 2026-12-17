/**
 * The line under a sign-in step's field where its answer is said: one line is kept for it, so the usual sentence moves nothing
 * under it. It is not a live region. The field it is about is described by it (`id`), so moving focus there reads it, and a
 * wait can count its minutes down here without being read out each time (`ui/announcer` says what focus does not).
 */
import { Icon } from '../../components/icon';
import { cn } from '../../ui/cn';

type Tone = 'refused' | 'wait';

export const AnswerLine = ({
  id,
  tone = 'refused',
  words,
  capsLock = null,
}: {
  readonly id: string;
  readonly tone?: Tone;
  readonly words: string | null;
  /** The words that say Caps Lock is on, while it is. */
  readonly capsLock?: string | null;
}): React.JSX.Element => (
  <div id={id} className="flex min-h-5 flex-col gap-1 text-label">
    {words !== null && (
      <p
        className={cn(
          'flex items-start gap-1-5 text-pretty',
          tone === 'wait' ? 'text-warning-text' : 'text-danger-text',
        )}
      >
        <span className="mt-0-5 inline-flex shrink-0">
          <Icon name={tone === 'wait' ? 'history' : 'failed'} />
        </span>
        {words}
      </p>
    )}
    {capsLock !== null && (
      <p className="flex items-center gap-1-5 text-warning-text">
        <Icon name="key-shift" size="sm" />
        {capsLock}
      </p>
    )}
  </div>
);
