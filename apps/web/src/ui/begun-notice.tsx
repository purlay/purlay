/**
 * The line a form shows when it brings back words that were not sent (#2483), as New idea first did (D-450): that they are
 * back, and Clear. Where something they were written over has changed since, it says what, before a save puts the person's in
 * its place; that is read out too, as no focus moves to it, and not again over the person as they enter what it asked for.
 */
import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n/i18n-provider';
import { useAnnounce } from './announcer';
import { cn } from './cn';

/** Where a finger presses it, Clear takes a finger's height around its line, and the line keeps its place. */
const FINGER =
  'coarse:relative coarse:after:absolute coarse:after:-inset-x-2 coarse:after:top-1/2 coarse:after:h-touch coarse:after:-translate-y-1/2';

export const BegunNotice = ({
  back,
  said,
  again = [],
  notKept = [],
  meanwhile = [],
  joined = [],
  onClear,
  className,
}: {
  readonly back: boolean;
  /** What the form says of the words that came back, in place of the usual line. */
  readonly said?: string;
  /** What had been chosen and did not come back, for it gives somebody a right: to be chosen again. */
  readonly again?: readonly string[];
  /** What had been typed and is never kept, for it is a secret or may hold one: to be entered again. */
  readonly notKept?: readonly string[];
  /** What changed meanwhile and a save puts the person's in place of, as the form's own labels say it. */
  readonly meanwhile?: readonly string[];
  /** What changed meanwhile and a save adds the person's change to. */
  readonly joined?: readonly string[];
  readonly onClear: () => void;
  readonly className?: string;
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const announce = useAnnounce();
  const changed = [
    ...(meanwhile.length === 0 ? [] : [t('begun.meanwhile', { fields: format.list(meanwhile) })]),
    ...(joined.length === 0 ? [] : [t('begun.joined', { fields: format.list(joined) })]),
  ].join(' ');
  const words = [
    back ? (said ?? t('begun.back')) : '',
    back && again.length > 0 ? t('begun.again', { fields: format.list(again) }) : '',
    back && notKept.length > 0 ? t('begun.notKept', { fields: format.list(notKept) }) : '',
    changed,
  ]
    .filter((each) => each !== '')
    .join('. ');
  const heard = useRef<readonly string[]>([]);
  // One thing to a line, so that one less of them is told from something new.
  const things = [...(back ? ['', ...again, ...notKept] : []), changed].join('\n');
  useEffect(() => {
    const before = heard.current;
    heard.current = words === '' ? [] : things.split('\n');
    if (heard.current.some((each) => !before.includes(each))) announce('polite', words);
  }, [announce, things, words]);
  if (words === '') return null;
  return (
    <p
      data-begun-notice=""
      className={cn(
        'm-0 flex items-center gap-2 rounded-md bg-surface-well px-3 py-2 text-meta text-ink-secondary',
        className,
      )}
    >
      <span className="min-w-0 flex-1">{words}</span>
      <button
        type="button"
        className={cn('rounded-sm font-medium text-accent-text hover:underline', FINGER)}
        onClick={onClear}
      >
        {t('begun.clear')}
      </button>
    </p>
  );
};
