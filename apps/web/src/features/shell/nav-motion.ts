/**
 * The sidebar's motion (left menu v1 §7, `UX.md` §9): a module changed, a section folded or unfolded, the sidebar hidden or
 * shown, and the page a choice opens. Only `transform` and `opacity` move, by the Web Animations API, so every
 * motion is **interruptible**: a new one first freezes whatever is running where it is drawn (`commitStyles`, then `cancel`) and
 * starts from there, never from where the old one was going; nothing is left on an element once its motion is over. What leaves
 * goes first and faster; what arrives comes from the side it belongs to and leaves the same way.
 *
 * The lengths and curves are tokens read off the root. Under reduced motion nothing slides: what arrives fades in at its place
 * and what leaves fades out there, over the calm fade's 100 ms (`duration-calm`, the one length that rule keeps, D-376), and
 * the page itself is drawn at its new place at once. The end state is the same.
 */
import { parseDuration } from '../../ui/motion';
import { prefersReducedMotion } from '../../ui/reduced-motion';

const css = (name: string): string =>
  typeof document === 'undefined'
    ? ''
    : getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const ms = (name: string): number => parseDuration(css(name));

const px = (name: string): number => {
  const value = Number.parseFloat(css(name));
  return Number.isFinite(value) ? value : 0;
};

/** Every length and distance one transition reads, at the moment it starts. */
export interface NavMotion {
  readonly module: number;
  readonly layout: number;
  readonly pageDelay: number;
  readonly pageIn: number;
  readonly moduleShift: number;
  readonly rise: number;
  /** How far a page's count lifts when it changes (My work's counter, MW4). */
  readonly countLift: number;
  /** What leaves goes first and faster: the rail's places of the module left (D-437). */
  readonly exit: number;
  /** What arrives after it: the rail's places of the module opened. */
  readonly arrive: number;
  /** How far the rail's places lift out and drop in. */
  readonly placeRise: number;
  readonly standard: string;
  readonly enter: string;
  readonly exitEasing: string;
}

export const navMotion = (): NavMotion => ({
  module: ms('--duration-module'),
  layout: ms('--duration-layout'),
  pageDelay: ms('--duration-page-delay'),
  pageIn: ms('--duration-step'),
  moduleShift: px('--space-3'),
  rise: px('--space-1'),
  countLift: px('--space-0-5'),
  exit: ms('--duration-exit'),
  arrive: ms('--duration-arrive'),
  placeRise: px('--space-2'),
  standard: css('--easing-standard') || 'ease',
  enter: css('--easing-enter') || 'ease-out',
  exitEasing: css('--easing-exit') || 'ease-in',
});

const animates = (element: Element): element is HTMLElement =>
  element instanceof HTMLElement && typeof element.animate === 'function';

/** A motion this module started, not a stylesheet's animation or transition (a skeleton's shimmer, a hover). */
const scripted = (animation: Animation): boolean =>
  !('animationName' in animation) && !('transitionProperty' in animation);

/**
 * Stops the motions this module runs on these elements (and, with `subtree`, those inside them) where they are drawn now: the
 * values are written on the element, so the next motion starts from them. The stylesheet's own animations are left alone.
 */
export const freeze = (roots: readonly (Element | null)[], subtree = true): void => {
  for (const root of roots) {
    if (root === null || typeof root.getAnimations !== 'function') continue;
    for (const animation of root.getAnimations({ subtree }).filter(scripted)) {
      try {
        animation.commitStyles();
      } catch {
        // An element no longer rendered cannot take its values; it is about to be hidden anyway.
      }
      animation.cancel();
    }
  }
};

/** Takes off what `freeze` wrote, once the motion that started from it is over. */
const settle = (element: HTMLElement): void => {
  element.style.removeProperty('transform');
  element.style.removeProperty('opacity');
};

/** Whether `freeze` left the element mid-motion: the next motion starts from where it is drawn, not from its own start. */
const frozen = (element: HTMLElement): boolean =>
  element.style.transform !== '' || element.style.opacity !== '';

/** How a motion is asked to play. */
export interface MotionOptions {
  readonly duration: number;
  readonly delay?: number;
  readonly easing: string;
  /**
   * Under reduced motion: `fade` (the default) fades the element in or out at its place; `still` draws it there at once, for the
   * page itself, which a fade would blank.
   */
  readonly calm?: 'fade' | 'still';
}

/** How a motion plays now: as asked, or as the calm fade under reduced motion; null when nothing is to play. */
const timing = (
  options: MotionOptions,
): {
  readonly duration: number;
  readonly delay: number;
  readonly easing: string;
  readonly calm: boolean;
} | null => {
  if (!prefersReducedMotion())
    return options.duration > 0
      ? {
          duration: options.duration,
          delay: options.delay ?? 0,
          easing: options.easing,
          calm: false,
        }
      : null;
  const duration = ms('--duration-calm');
  if (options.calm === 'still' || duration <= 0) return null;
  return { duration, delay: 0, easing: css('--easing-standard') || 'ease', calm: true };
};

/**
 * Moves an element from `from` (or from where an interrupted motion left it) to its own place, and clears what it wrote when it
 * is done. Answers the motion, or null when there is nothing to play.
 */
export const arrive = (
  element: Element | null,
  from: Keyframe,
  options: MotionOptions,
): Animation | null => {
  const played = timing(options);
  if (element === null || !animates(element) || played === null) {
    if (element instanceof HTMLElement) settle(element);
    return null;
  }
  const to: Keyframe = { transform: 'none', opacity: 1 };
  // A calm fade starts from nothing, or from where an element part drawn is (a change turned back before it was done).
  const opacity = from['opacity'];
  const partDrawn = typeof opacity === 'number' && opacity > 0 && opacity < 1;
  const start: readonly Keyframe[] = frozen(element)
    ? []
    : [played.calm ? { opacity: partDrawn ? opacity : 0, transform: 'none' } : from];
  const animation = element.animate([...start, to], {
    duration: played.duration,
    delay: played.delay,
    easing: played.easing,
    fill: 'backwards',
  });
  animation.addEventListener('finish', () => {
    settle(element);
  });
  return animation;
};

/** Moves an element away to `to` and holds it there until `done` runs (the element is then hidden by its owner). */
export const leave = (
  element: Element | null,
  to: Keyframe,
  options: MotionOptions,
  done: () => void,
): Animation | null => {
  const played = timing(options);
  if (element === null || !animates(element) || played === null) {
    done();
    if (element instanceof HTMLElement) settle(element);
    return null;
  }
  const animation = element.animate([played.calm ? { opacity: 0 } : to], {
    duration: played.duration,
    delay: played.delay,
    easing: played.easing,
    fill: 'forwards',
  });
  animation.addEventListener('finish', () => {
    done();
    animation.cancel();
    settle(element);
  });
  return animation;
};

/** Translations, spelled once. */
export const shiftX = (by: number): string => `translateX(${String(by)}px)`;
export const shiftY = (by: number): string => `translateY(${String(by)}px)`;
