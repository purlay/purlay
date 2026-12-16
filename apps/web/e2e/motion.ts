/**
 * What the page started to animate, recorded as each animation starts rather than sampled with `document.getAnimations()`.
 *
 * A sample sees an animation only while it runs: a 250 ms move that lands between two reads of `expect.poll`, or a 100 ms fade
 * the runner's next read comes after, is never seen, and a busy machine decides the verdict. The recorder hears every start
 * instead: `Element.animate` (the Web Animations moves and fades), `transitionrun` (CSS transitions) and `animationstart` (CSS
 * animations), each read off its Animation the moment it is made, whatever its length (a 0 ms `Element.animate` included; a
 * CSS transition of 0 s never starts, and a CSS animation already over when its event comes is not listed any more).
 *
 * Whether a recorded animation is motion is decided by what it changes (`movesABox`): the box's place or size. A colour a hover
 * fades is not motion, and neither is a fade.
 */
import type { Page } from '@playwright/test';

/** One started animation: the properties its keyframes set, its keyframes, its length, and which of the marks its target matched. */
export interface StartedMotion {
  readonly properties: readonly string[];
  readonly frames: readonly Readonly<Record<string, string>>[];
  readonly duration: number;
  readonly on: readonly string[];
}

/** Where the page keeps the recorder, so a second `recordMotion` starts a new list without wrapping `animate` twice. */
const RECORDER = '__startedMotion';

/**
 * Starts recording, from now, every animation the page starts. `marks` names selectors: a record's `on` lists the names whose
 * selector its target matched when it started (an element that leaves the page later, such as a copy that fades out, is still
 * known by what it was). Calling it again empties the list and takes the new marks.
 */
export const recordMotion = (
  page: Page,
  marks: Readonly<Record<string, string>> = {},
): Promise<void> =>
  page.evaluate(
    ({ key, marks }) => {
      interface Recorder {
        started: StartedMotion[];
        marks: Readonly<Record<string, string>>;
      }
      const existing = Reflect.get(window, key) as Recorder | undefined;
      if (existing !== undefined) {
        existing.started = [];
        existing.marks = marks;
        return;
      }
      const recorder: Recorder = { started: [], marks };
      Reflect.set(window, key, recorder);
      const timing = new Set(['offset', 'easing', 'composite', 'computedOffset']);
      const recorded = new WeakSet<Animation>();
      const marked = (target: Element | null): string[] =>
        Object.entries(recorder.marks)
          .filter(([, selector]) => target?.matches(selector) === true)
          .map(([name]) => name);
      const record = (animation: Animation): void => {
        if (recorded.has(animation)) return;
        recorded.add(animation);
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect)) return;
        const frames = effect.getKeyframes().map((frame) =>
          Object.fromEntries(
            Object.entries(frame)
              .filter(([property]) => !timing.has(property))
              .map(([property, value]) => [property, String(value)]),
          ),
        );
        recorder.started.push({
          properties: [...new Set(frames.flatMap((frame) => Object.keys(frame)))],
          frames,
          duration: Number(effect.getTiming().duration),
          on: marked(effect.target),
        });
      };
      const animate = Object.getOwnPropertyDescriptors(Element.prototype).animate.value;
      if (typeof animate !== 'function') throw new Error('The Web Animations API is required');
      Element.prototype.animate = function (...args): Animation {
        const animation = animate.apply(this, args);
        record(animation);
        return animation;
      };
      // A CSS transition or animation is found by its property or name on the element (or pseudo-element) the event names. One that is already
      // over when its event is dispatched (a frame later than a loaded runner's 100 ms) is no longer listed; a transition is then
      // recorded by its property alone, which is what `movesABox` reads.
      document.addEventListener(
        'transitionrun',
        (event) => {
          const target = event.target instanceof Element ? event.target : null;
          const running = target
            ?.getAnimations({ subtree: true })
            .find(
              (animation) =>
                animation instanceof CSSTransition &&
                animation.effect instanceof KeyframeEffect &&
                animation.effect.target === target &&
                animation.effect.pseudoElement === (event.pseudoElement || null) &&
                animation.transitionProperty === event.propertyName,
            );
          if (running !== undefined) {
            record(running);
            return;
          }
          // Its length is then the one its style gives the property (computed lengths are in seconds).
          const style =
            target === null ? null : getComputedStyle(target, event.pseudoElement || null);
          const names = style?.transitionProperty.split(', ') ?? [];
          const lengths = style?.transitionDuration.split(', ') ?? [];
          const at = names.findIndex((name) => name === event.propertyName || name === 'all');
          recorder.started.push({
            properties: [
              event.propertyName.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
            ],
            frames: [],
            duration:
              at === -1 || lengths.length === 0
                ? Number.NaN
                : Number.parseFloat(lengths[at % lengths.length] ?? '') * 1000,
            on: marked(target),
          });
        },
        true,
      );
      document.addEventListener(
        'animationstart',
        (event) => {
          const target = event.target instanceof Element ? event.target : null;
          for (const animation of target?.getAnimations({ subtree: true }) ?? [])
            if (
              animation instanceof CSSAnimation &&
              animation.effect instanceof KeyframeEffect &&
              animation.effect.target === target &&
              animation.effect.pseudoElement === (event.pseudoElement || null) &&
              animation.animationName === event.animationName
            )
              record(animation);
        },
        true,
      );
    },
    { key: RECORDER, marks },
  );

/**
 * Every animation started since `recordMotion`, in the order they started. Read two frames on: a CSS transition the last step
 * started is announced (`transitionrun`) at the next frame, so it is in the list by then.
 */
export const startedMotion = (page: Page): Promise<StartedMotion[]> =>
  page.evaluate(async (key) => {
    const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
    await frame();
    await frame();
    const recorder = Reflect.get(window, key) as { started: StartedMotion[] } | undefined;
    if (recorder === undefined) throw new Error('recordMotion was not called on this page');
    return recorder.started;
  }, RECORDER);

/** The properties that place or size a box: animating one of them moves something on the screen. */
const GEOMETRY =
  /^(?:transform|translate|rotate|scale|top|right|bottom|left|inset\w*|margin\w*|padding\w*|width|height|(?:min|max)(?:Width|Height)|blockSize|inlineSize|offset[A-Z]\w*)$/;

/** The value a transform-like property has at rest: a keyframe that holds it there moves nothing. */
const AT_REST: Readonly<Record<string, string>> = {
  transform: 'none',
  translate: 'none',
  rotate: 'none',
  scale: 'none',
};

/**
 * Whether an animation moves or resizes a box: it animates a geometric property to a value other than its rest. A transition
 * known only by its property counts when the property is geometric. Colours, shadows and opacity never do. Its length is not
 * read here (see `movesVisibly`).
 */
export const movesABox = (motion: StartedMotion): boolean =>
  motion.properties.some(
    (property) =>
      GEOMETRY.test(property) &&
      (motion.frames.length === 0 ||
        motion.frames.some(
          (frame) => frame[property] !== undefined && frame[property] !== AT_REST[property],
        )),
  );

/**
 * Whether an animation moves a box on the screen: it moves a box and lasts. A 0 ms one is a jump, which is how reduced motion
 * plays every CSS motion (its duration tokens are 0 ms); an unknown length counts.
 */
export const movesVisibly = (motion: StartedMotion): boolean =>
  movesABox(motion) && motion.duration !== 0;

/** The calm fade's length (`duration-calm`): the one change reduced motion keeps. */
export const CALM_FADE_MS = 100;

/** Whether an animation fades longer than the calm fade, which reduced motion does not allow. */
export const fadesLongerThanCalm = (motion: StartedMotion): boolean =>
  motion.properties.includes('opacity') && !(motion.duration <= CALM_FADE_MS);
