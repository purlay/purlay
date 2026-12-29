/**
 * What the bar for chosen rows says (`selection-bar.tsx`): how many are chosen; what a change left undone, with Retry; and a change
 * on its way, in the place of whichever of the two is drawn. Said to a screen reader in a status region; `SaidRuler` is
 * what each of them measures, for the fit (`selection-fit.ts`).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { CountKey } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { FINGER_PRESS, WAITS } from './selection-actions';
import type { SelectionFit } from './selection-fit';
import { WorkButton, workButtonClasses } from './work-button';

/** What the last change left undone: how many, and the same change again for them. */
export interface BarFailure {
  readonly count: number;
  /** What is said of them, by their count. */
  readonly words: CountKey;
  readonly onRetry: () => void;
}

/** A change on its way: of how many, and what is said of them by their count. */
export interface BarWait {
  readonly count: number;
  readonly words: CountKey;
}

/** How long a change runs before the bar says so, in words and in how its actions look, so a quick one does not blink. */
const SAID_AFTER_MS = 200;

const COUNT = 'mr-2 text-control font-semibold tabular-nums max-phone:mr-0 max-phone:flex-1';
/** A number that stands for the words, its start nearer the bar's edge than theirs. */
const NUMBER = '-ml-1 text-control font-semibold tabular-nums';
const FAILURE = 'ml-2 flex items-center gap-2 text-control max-phone:ml-0 max-phone:flex-1';

/** Whether a wait has lasted long enough to be said. */
const useLongWait = (isWaiting: boolean): boolean => {
  const [isLong, setLong] = useState(false);
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = setTimeout(() => {
      setLong(true);
    }, SAID_AFTER_MS);
    return (): void => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [isWaiting]);
  return isWaiting && isLong;
};

/** The bar's words, `null` for what there is nothing to say of. */
export interface Said {
  readonly counted: string;
  readonly failed: string | null;
  readonly wait: string | null;
  /** What a number alone stands for: the rows left undone, else the chosen. */
  readonly number: string;
  /** What the status region holds. */
  readonly spoken: string;
}

export const useSaid = (
  count: number,
  failure: BarFailure | null,
  waiting: BarWait | null,
): Said => {
  const { t, format } = useI18n();
  const counted = t('projects.list.selected', { count });
  const isLong = useLongWait(waiting !== null);
  const wait = isLong && waiting !== null ? t(waiting.words, { count: waiting.count }) : null;
  // The status region is drawn empty and filled after: a region that arrives with its words is often not read out.
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    setSpoken(wait ?? counted);
  }, [wait, counted]);
  return {
    counted,
    failed: failure === null ? null : t(failure.words, { count: failure.count }),
    wait,
    number: format.number(failure?.count ?? count),
    spoken,
  };
};

/**
 * Retry's `ref`, and where the focus goes from it: with nothing left to try again it goes from the bar, and the focus to the bar's
 * first action, or to the "⋯" it went into.
 */
export const useFocusAfterRetry = (
  bar: React.RefObject<HTMLElement | null>,
): React.RefCallback<HTMLButtonElement> => {
  const hadFocus = useRef(false);
  const retry = useCallback(
    (button: HTMLButtonElement | null) => (): void => {
      hadFocus.current = button !== null && document.activeElement === button;
    },
    [],
  );
  useLayoutEffect(() => {
    if (!hadFocus.current) return;
    hadFocus.current = false;
    if (document.activeElement !== document.body) return;
    bar.current?.querySelector<HTMLElement>('[data-bar-action], [data-bar-more]')?.focus();
  });
  return retry;
};

/**
 * How many are chosen, or a change on its way; in the least room a number alone. On a phone, and where the list has no room for
 * both, what could not be changed takes the count's place: what stays chosen is exactly that.
 */
export const Counted = ({
  said: { counted, failed, number },
  fit,
  wait,
}: {
  readonly said: Said;
  readonly fit: SelectionFit;
  /** What is said of a change on its way, where there is room for it. */
  readonly wait: string | null;
}): React.JSX.Element => (
  <>
    <span
      aria-hidden="true"
      className={cn(COUNT, failed !== null && 'max-phone:hidden', !fit.counted && 'hidden')}
    >
      {failed === null && wait !== null ? wait : counted}
    </span>
    {fit.tight === 'number' ? (
      <span aria-hidden="true" className={cn(NUMBER, failed !== null && 'text-pill-red-ink')}>
        {number}
      </span>
    ) : null}
    {/* The number, or nothing, stands for it: a screen reader still hears it in full. */}
    {fit.tight === null || failed === null ? null : <VisuallyHidden>{failed}</VisuallyHidden>}
  </>
);

/** What could not be changed, with Retry. While a change runs its words are that change's, and Retry waits where it was pressed. */
export const LeftUndone = ({
  words,
  isWait,
  waiting,
  retry,
  onRetry,
}: {
  readonly words: string;
  /** Whether the words are of a change on its way. */
  readonly isWait: boolean;
  readonly waiting: boolean;
  readonly retry: React.Ref<HTMLButtonElement>;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className={cn(FAILURE, isWait ? 'text-ink' : 'text-pill-red-ink')}>
      <span className="max-phone:flex-1">{words}</span>
      <WorkButton
        ref={retry}
        tier="secondary"
        height="small"
        phone="touch"
        aria-disabled={waiting ? true : undefined}
        onClick={waiting ? undefined : onRetry}
        className={cn(FINGER_PRESS, WAITS)}
      >
        {t('common.retry')}
      </WorkButton>
    </span>
  );
};

/** What the bar's words measure, each in a box of its own: a margin is not in what a box measures. */
export const SaidRuler = ({
  said: { counted, failed, wait, number },
}: {
  readonly said: Said;
}): React.JSX.Element => {
  const { t } = useI18n();
  const measured = (part: string, words: string, className: string): React.JSX.Element => (
    <span data-measure={part} className="inline-flex">
      <span className={className}>
        {words}
        {className === FAILURE ? (
          <span className={workButtonClasses('secondary', 'small')}>{t('common.retry')}</span>
        ) : null}
      </span>
    </span>
  );
  return (
    <>
      {measured('count', counted, COUNT)}
      {measured('number', number, NUMBER)}
      {failed === null ? null : measured('failure', failed, FAILURE)}
      {wait === null ? null : measured('wait', wait, failed === null ? COUNT : FAILURE)}
    </>
  );
};
