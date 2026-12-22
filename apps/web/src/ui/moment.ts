/**
 * A moment: the short SVG choreography that marks a step of a flow passing — signing in, a decision taken, a piece of work
 * done (D-468). It plays over the page, never in the page's layout, and never holds the step up:
 *
 * - the change it marks has already happened under it (the page went on, the form closed, the row is done); the moment only
 *   shows how;
 * - its layer takes no pointer (`pointer-events: none`), and a press or a key ends it at once, as does a scroll for one drawn
 *   over a place on the page, which a scroll would leave behind: nothing anyone does waits for it;
 * - it moves `transform`, `opacity` and a stroke's `stroke-dashoffset` alone, with the Web Animations API, so it lays nothing
 *   out; its whole length is one token (`duration-moment-*`), its stages are shares of that length, and its curves are tokens;
 * - under reduced motion nothing is drawn at all: the change simply is (`ui/reduced-motion.ts`).
 *
 * One plays at a time: a new one ends the last. The layer is named for view transitions (`index.css`), so one that starts as a
 * view changes keeps playing above that transition, not frozen into its picture of the old page.
 */
import { parseDuration } from './motion';
import { prefersReducedMotion } from './reduced-motion';

const SVG = 'http://www.w3.org/2000/svg';

/** The whole length of each moment there is. */
type MomentLength =
  '--duration-moment-sign-in' | '--duration-moment-decision' | '--duration-moment-done';

/**
 * The curves a moment moves on. `--easing-moment` is its own: it sets out gently and comes to rest gently, where the others leave
 * at speed, which a longer move shows as a jolt.
 */
type MomentEasing = '--easing-moment' | '--easing-enter' | '--easing-spring';

type Attributes = Readonly<Record<string, string | number>>;

/** What a moment draws with. */
export interface MomentStage {
  /** The layer: fixed over the viewport, so a box read with `getBoundingClientRect` is where it is drawn here. */
  readonly layer: HTMLElement;
  /** The moment's whole length in ms, which each stage takes its share of. */
  readonly length: number;
  readonly easing: (token: MomentEasing) => string;
  /**
   * A square SVG of its own, `side` CSS pixels wide and centred on `middle`, its drawing `units` across. A shape inside an SVG is
   * moved by the page's own thread, which stops while the page under the moment is being drawn; a whole SVG is moved by the
   * compositor, which does not. So what moves is a sheet, not a shape on it.
   */
  readonly sheet: (
    middle: Point,
    side: number,
    units: number,
    parent?: HTMLElement,
  ) => SVGSVGElement;
}

export interface MomentOptions {
  readonly length: MomentLength;
  /** Drawn over places on the page: a scroll would leave it behind them, so a scroll ends it too. */
  readonly anchored: boolean;
  /** Puts back what the moment changed on the page (an element it hid while its stand-in moved), however it ends. */
  readonly restore?: () => void;
}

/** An SVG element in `parent`, its attributes set. */
export const shape = <K extends keyof SVGElementTagNameMap>(
  parent: SVGElement,
  tag: K,
  attributes: Attributes,
): SVGElementTagNameMap[K] => {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  parent.append(element);
  return element;
};

/** Ends the moment that is playing, if one is. */
let endPlaying: (() => void) | null = null;

export const endMoment = (): void => {
  endPlaying?.();
};

/** Whether a moment is on the page now: another motion of the same step gives way to it. */
export const momentPlaying = (): boolean => endPlaying !== null;

const stageOn = (layer: HTMLElement, length: MomentLength): MomentStage => {
  const root = getComputedStyle(document.documentElement);
  return {
    layer,
    length: parseDuration(root.getPropertyValue(length)),
    easing: (token) => root.getPropertyValue(token).trim() || 'linear',
    sheet: (middle, side, units, parent = layer): SVGSVGElement => {
      const sheet = document.createElementNS(SVG, 'svg');
      sheet.setAttribute('viewBox', `0 0 ${String(units)} ${String(units)}`);
      Object.assign(sheet.style, {
        position: 'absolute',
        left: `${String(middle.x - side / 2)}px`,
        top: `${String(middle.y - side / 2)}px`,
        width: `${String(side)}px`,
        height: `${String(side)}px`,
        overflow: 'visible',
        willChange: 'transform, opacity',
      });
      parent.append(sheet);
      return sheet;
    },
  };
};

const NOTHING_TO_END = (): void => undefined;

/**
 * Plays a moment: `draw` puts its shapes on the stage and answers the animations it started; the layer goes once they have all
 * run, or at once when the moment is ended. Answers what ends this moment, and only this one. Nothing is drawn under reduced
 * motion.
 */
export const playMoment = (
  draw: (stage: MomentStage) => readonly Animation[],
  options: MomentOptions,
): (() => void) => {
  if (prefersReducedMotion()) return NOTHING_TO_END;
  endMoment();
  const layer = document.createElement('div');
  layer.className = 'moment-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);

  let animations: readonly Animation[];
  try {
    animations = draw(stageOn(layer, options.length));
  } catch (error) {
    // Decoration never stops the step it marks: a sign-in must go on though its moment cannot be drawn.
    layer.remove();
    options.restore?.();
    reportError(error);
    return NOTHING_TO_END;
  }
  const interruptions: readonly (keyof WindowEventMap)[] = options.anchored
    ? ['pointerdown', 'keydown', 'scroll', 'resize']
    : ['pointerdown', 'keydown', 'resize'];
  const end = (): void => {
    if (endPlaying !== end) return;
    endPlaying = null;
    for (const name of interruptions) window.removeEventListener(name, end, true);
    for (const animation of animations) animation.cancel();
    layer.remove();
    options.restore?.();
  };
  endPlaying = end;
  // Heard first (capture), so the press that ends it acts on the page under it as if it had never been there.
  for (const name of interruptions)
    window.addEventListener(name, end, { capture: true, passive: true });
  // A cancelled animation refuses `finished`: the moment is over either way.
  void Promise.all(animations.map((animation) => animation.finished)).then(end, end);
  return end;
};

/** The marks a reader, a key or this code finds an element by; a stand-in carries none of them. */
const FOUND_BY = /^(id|role|data-.*|aria-.*)$/;

/**
 * Holds in `copy` what is moving in `element` as it is drawn now: a copy carries no script's animation (a sign-in step on its way
 * out would be back, whole, under the next), and starts a stylesheet's again, which `data-stand-in` stops (`index.css`).
 */
const freeze = (element: HTMLElement, copy: HTMLElement): void => {
  const all = [element, ...element.querySelectorAll('*')];
  const twins = [copy, ...copy.querySelectorAll('*')];
  for (const animation of element.getAnimations({ subtree: true })) {
    // A transition only leads to a look the copy already has.
    if (animation instanceof CSSTransition) continue;
    const { effect } = animation;
    if (!(effect instanceof KeyframeEffect) || effect.pseudoElement !== null) continue;
    const { target } = effect;
    const twin = target === null ? undefined : twins[all.indexOf(target)];
    if (target === null || !(twin instanceof HTMLElement || twin instanceof SVGElement)) continue;
    const { opacity, transform } = getComputedStyle(target);
    Object.assign(twin.style, { opacity, transform });
  }
};

/**
 * A stand-in for `element` on the layer, drawn where `box` says: a deep copy with no ids, nothing a reader or a key can reach,
 * and the values its fields held. For a part of the page that goes as the moment starts (a form that closed), so the moment
 * can move what was there.
 */
export const standInFor = (element: HTMLElement, box: DOMRect): HTMLElement => {
  const copy = element.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error('a stand-in copies an HTML element');
  const fields = element.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input, textarea',
  );
  const copied = copy.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
  fields.forEach((field, at) => {
    const twin = copied[at];
    if (twin !== undefined) twin.value = field.value;
  });
  freeze(element, copy);
  // Only its look: code that finds the panel or an open dialog by its marks must find the real one, never this.
  for (const name of copy.getAttributeNames()) if (FOUND_BY.test(name)) copy.removeAttribute(name);
  for (const named of copy.querySelectorAll('[id]')) named.removeAttribute('id');
  copy.dataset['standIn'] = '';
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, {
    position: 'fixed',
    left: `${String(box.left)}px`,
    top: `${String(box.top)}px`,
    width: `${String(box.width)}px`,
    height: `${String(box.height)}px`,
    margin: '0',
    boxSizing: 'border-box',
    // Stacked by its place on the layer alone, whatever stacking the original had on the page (a panel's own layer).
    zIndex: 'auto',
  });
  return copy;
};

/** A computed colour with nothing in it: `transparent`, or any colour whose alpha is 0, as `rgba(…, 0)` reads. */
const CLEAR = /^transparent$|,\s*0\)$/;

/** The fill `element` sits on: its own, or the nearest one behind it that is not transparent. */
export const groundOf = (element: Element): string => {
  for (let behind: Element | null = element; behind !== null; behind = behind.parentElement) {
    const fill = getComputedStyle(behind).backgroundColor;
    if (fill !== '' && !CLEAR.test(fill)) return fill;
  }
  return getComputedStyle(document.body).backgroundColor;
};

/** A point on the page, in CSS pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export const centreOf = (box: DOMRect): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/** `translate(x, y)` for a transform keyframe. */
export const movedBy = ({ x, y }: Point): string => `translate(${String(x)}px, ${String(y)}px)`;
