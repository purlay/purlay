/**
 * The sign-in card's steps as they change (`UX.md` §11). The active step sizes the card; the one that leaves stays under it
 * for the length of its fade, out of reach from the first frame (`inert`), so typing never waits for the motion. They slide
 * the way the person goes: forward comes from the right, back from the left, and the leaving one is gone before the coming one
 * shows, so two layouts are never read over each other. Only `transform` and `opacity` move, by the Web Animations API, and a
 * step that leaves as it was coming starts from where it is drawn. Under reduced motion the two cross in the calm fade
 * (`duration-calm`) and nothing moves.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { parseDuration } from '../../ui/motion';
import { prefersReducedMotion } from '../../ui/reduced-motion';

export interface DoorStep {
  /** One for each visit to a step, so a step that is come back to is a new one. */
  readonly key: number;
  readonly content: React.ReactNode;
}

const token = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Plays `frames` on a step, or answers `null` where the browser cannot or the length is nothing. */
const play = (
  element: HTMLElement,
  frames: Keyframe[],
  timing: { readonly duration: string; readonly easing: string; readonly delay?: string },
): Animation | null => {
  const duration = parseDuration(token(timing.duration));
  if (duration === 0 || typeof element.animate !== 'function') return null;
  return element.animate(frames, {
    duration,
    easing: token(timing.easing) || 'ease',
    delay: timing.delay === undefined ? 0 : parseDuration(token(timing.delay)),
    fill: 'both',
  });
};

const slide = (distance: string): string => `translateX(${distance})`;

const leave = (element: HTMLElement, back: boolean): Animation | null => {
  if (prefersReducedMotion()) {
    return play(element, [{ opacity: '1' }, { opacity: '0' }], {
      duration: '--duration-calm',
      easing: '--easing-standard',
    });
  }
  const { opacity, transform } = getComputedStyle(element);
  const distance = token('--space-4');
  return play(
    element,
    [
      { opacity: opacity === '' ? '1' : opacity, transform: transform === '' ? 'none' : transform },
      { opacity: '0', transform: slide(back ? distance : `-${distance}`) },
    ],
    { duration: '--duration-morph-out', easing: '--easing-exit' },
  );
};

const come = (element: HTMLElement, back: boolean): Animation | null => {
  if (prefersReducedMotion()) {
    return play(element, [{ opacity: '0' }, { opacity: '1' }], {
      duration: '--duration-calm',
      easing: '--easing-standard',
    });
  }
  const distance = token('--space-4');
  return play(
    element,
    [
      { opacity: '0', transform: slide(back ? `-${distance}` : distance) },
      { opacity: '1', transform: 'none' },
    ],
    {
      duration: '--duration-step',
      easing: '--easing-enter',
      delay: '--duration-morph-out',
    },
  );
};

const Step = ({
  state,
  back,
  onGone,
  children,
}: {
  readonly state: 'still' | 'coming' | 'leaving';
  readonly back: boolean;
  readonly onGone: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const element = useRef<HTMLDivElement>(null);
  const gone = useRef(onGone);
  const running = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    gone.current = onGone;
  });
  useLayoutEffect(() => {
    const step = element.current;
    if (step === null || state === 'still') return undefined;
    let current = true;
    // Read where it is drawn now, with whatever is still running, before that is let go.
    const before = running.current;
    const motion = state === 'leaving' ? leave(step, back) : come(step, back);
    before?.cancel();
    running.current = motion;
    const over = (): void => {
      if (!current) return;
      if (state === 'leaving') gone.current();
      // Nothing is left on a step once its motion is over.
      else motion?.cancel();
    };
    if (motion === null) over();
    else motion.finished.then(over, () => undefined);
    return (): void => {
      current = false;
    };
  }, [state, back]);
  return (
    <div ref={element} data-step="" inert={state === 'leaving'} className="sign-in-step">
      {children}
    </div>
  );
};

export const DoorSteps = ({
  step,
  back,
}: {
  readonly step: DoorStep;
  /** Whether `step` is one the person goes back to. */
  readonly back: boolean;
}): React.JSX.Element => {
  const [active, setActive] = useState(step);
  const [leaving, setLeaving] = useState<DoorStep | null>(null);
  const [changed, setChanged] = useState(false);
  if (active !== step) {
    if (active.key !== step.key) {
      setLeaving(active);
      setChanged(true);
    }
    setActive(step);
  }
  return (
    <div className="sign-in-steps">
      {leaving !== null && (
        <Step
          key={leaving.key}
          state="leaving"
          back={back}
          onGone={() => {
            setLeaving(null);
          }}
        >
          {leaving.content}
        </Step>
      )}
      <Step
        key={step.key}
        state={changed ? 'coming' : 'still'}
        back={back}
        onGone={() => undefined}
      >
        {step.content}
      </Step>
    </div>
  );
};
