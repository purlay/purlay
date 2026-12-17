/**
 * The line under a sign-in step's field where its answer is said: one line is kept for it, so the usual sentence moves nothing
 * under it. It is not a live region. The field it is about is described by it (`id`), so moving focus there reads it, and a
 * wait can count its minutes down here without being read out each time (`ui/announcer` says what focus does not).
 *
 * A sentence of two lines makes what is under it (`data-glides`) glide to its new place, on `transform` alone, never jump;
 * under reduced motion it is there at once.
 */
import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../../components/icon';
import { cn } from '../../ui/cn';
import { parseDuration } from '../../ui/motion';
import { prefersReducedMotion } from '../../ui/reduced-motion';

interface Box {
  readonly width: number;
  readonly height: number;
}

/** Moves what is under `line` from where it stood, `by` pixels away, to where it stands now. */
const glide = (line: HTMLElement, by: number): void => {
  const root = getComputedStyle(document.documentElement);
  const duration = parseDuration(root.getPropertyValue('--duration-layout'));
  if (duration === 0) return;
  const { bottom } = line.getBoundingClientRect();
  const step = line.closest('[data-step]') ?? document;
  for (const below of step.querySelectorAll<HTMLElement>('[data-glides]')) {
    // In a short window the other ways in stand beside the line, not under it.
    if (below.getBoundingClientRect().top < bottom || typeof below.animate !== 'function') continue;
    below.animate([{ transform: `translateY(${String(by)}px)` }, { transform: 'none' }], {
      duration,
      easing: root.getPropertyValue('--easing-standard').trim() || 'ease',
    });
  }
};

export const AnswerLine = ({
  id,
  tone = 'refused',
  words,
  capsLock = null,
}: {
  readonly id: string;
  readonly tone?: 'refused' | 'wait';
  readonly words: string | null;
  /** The words that say Caps Lock is on, while it is. */
  readonly capsLock?: string | null;
}): React.JSX.Element => {
  const line = useRef<HTMLDivElement>(null);
  const drawn = useRef<Box | null>(null);
  useLayoutEffect(() => {
    const element = line.current;
    if (element === null) return;
    const before = drawn.current;
    const now = { width: element.offsetWidth, height: element.offsetHeight };
    drawn.current = now;
    // Another width is the window's doing, not an answer's.
    if (before?.width !== now.width || before.height === now.height) return;
    if (!prefersReducedMotion()) glide(element, before.height - now.height);
  }, [words, capsLock]);
  return (
    <div
      ref={line}
      id={id}
      className="mt-1 mb-2 flex min-h-5 flex-col gap-1 text-label font-normal"
    >
      {words !== null && (
        <p
          className={cn(
            'sign-in-says flex items-start gap-1-5 text-pretty',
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
        <p className="sign-in-says flex items-center gap-1-5 text-warning-text">
          <Icon name="key-shift" size="sm" />
          {capsLock}
        </p>
      )}
    </div>
  );
};
