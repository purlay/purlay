/**
 * The sidebar's motion (left menu v1 §7, `UX.md` §9): a level that is entered or left, a project switched, a module changed, the
 * sidebar hidden or shown, and the page a choice opens. Only `transform` and `opacity` move, by the Web Animations API, so every
 * motion is **interruptible**: a new one first freezes whatever is running where it is drawn (`commitStyles`, then `cancel`) and
 * starts from there, never from where the old one was going; nothing is left on an element once its motion is over. What leaves
 * goes first and faster; what arrives comes from the side it belongs to and leaves the same way.
 *
 * The lengths and curves are tokens read off the root, where reduced motion has already made every length 0: the change is then
 * drawn at once, the end state the same (the stylesheet's rule, D-366).
 */

const css = (name: string): string =>
  typeof document === 'undefined'
    ? ''
    : getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * A length in milliseconds. The built stylesheet may spell a token's `280ms` as `.28s`, so the unit is read, not assumed: a
 * bare `parseFloat` would take `.28s` for 0.28 ms and play nothing.
 */
export const toMilliseconds = (raw: string): number => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return /\ds$/.test(raw.trim()) ? value * 1000 : value;
};

const ms = (name: string): number => toMilliseconds(css(name));

const px = (name: string): number => {
  const value = Number.parseFloat(css(name));
  return Number.isFinite(value) ? value : 0;
};

/** Every length and distance one transition reads, at the moment it starts. */
export interface NavMotion {
  readonly level: number;
  readonly levelOut: number;
  readonly delay: number;
  readonly stagger: number;
  readonly module: number;
  readonly layout: number;
  readonly pageDelay: number;
  readonly pageIn: number;
  readonly shift: number;
  readonly moduleShift: number;
  readonly rise: number;
  readonly standard: string;
  readonly enter: string;
  readonly exit: string;
}

export const navMotion = (): NavMotion => ({
  level: ms('--duration-level'),
  levelOut: ms('--duration-level-out'),
  delay: ms('--duration-level-delay'),
  stagger: ms('--duration-level-stagger'),
  module: ms('--duration-module'),
  layout: ms('--duration-layout'),
  pageDelay: ms('--duration-page-delay'),
  pageIn: ms('--duration-step'),
  shift: px('--space-4'),
  moduleShift: px('--space-3'),
  rise: px('--space-1'),
  standard: css('--easing-standard') || 'ease',
  enter: css('--easing-enter') || 'ease-out',
  exit: css('--easing-exit') || 'ease-in',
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

/**
 * Clears what `freeze` wrote on every element under `root` that no motion is moving now: an interrupted motion that the next
 * change does not take up again ends at the element's own place, never faded or shifted.
 */
export const snapStill = (root: Element | null): void => {
  if (root === null) return;
  const marked = [root, ...root.querySelectorAll('[style]')];
  for (const element of marked) {
    if (!(element instanceof HTMLElement) || !frozen(element)) continue;
    if (typeof element.getAnimations === 'function' && element.getAnimations().some(scripted))
      continue;
    settle(element);
  }
};

/**
 * Moves an element from `from` (or from where an interrupted motion left it) to its own place, and clears what it wrote when it
 * is done. Answers the motion, or null when there is nothing to play.
 */
export const arrive = (
  element: Element | null,
  from: Keyframe,
  options: { readonly duration: number; readonly delay?: number; readonly easing: string },
): Animation | null => {
  if (element === null || !animates(element) || options.duration <= 0) {
    if (element instanceof HTMLElement) settle(element);
    return null;
  }
  const to: Keyframe = { transform: 'none', opacity: 1 };
  const animation = element.animate(frozen(element) ? [to] : [from, to], {
    duration: options.duration,
    delay: options.delay ?? 0,
    easing: options.easing,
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
  options: { readonly duration: number; readonly delay?: number; readonly easing: string },
  done: () => void,
): Animation | null => {
  if (element === null || !animates(element) || options.duration <= 0) {
    done();
    if (element instanceof HTMLElement) settle(element);
    return null;
  }
  const animation = element.animate([to], {
    duration: options.duration,
    delay: options.delay ?? 0,
    easing: options.easing,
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
