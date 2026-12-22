/**
 * What a test of a moment (`ui/moment.ts`) needs: an animation it finishes itself, a page whose elements play them (the test DOM
 * has no Web Animations), and a person who asked for less motion.
 */

interface HeldAnimation {
  readonly animation: Animation;
  readonly finish: () => void;
  readonly cancelled: () => boolean;
}

/** An animation the test finishes, or watches being cancelled. */
export const anAnimation = (): HeldAnimation => {
  const { promise: finished, resolve, reject } = Promise.withResolvers<Animation>();
  let wasCancelled = false;
  const animation = {
    finished,
    cancel: (): void => {
      wasCancelled = true;
      reject(new Error('cancelled'));
    },
  } as unknown as Animation;
  return {
    animation,
    finish: (): void => {
      resolve(animation);
    },
    cancelled: (): boolean => wasCancelled,
  };
};

/** Every element plays animations that last until `stop`: a moment drawn while it holds is on the page to be looked at. */
export const holdingAnimations = (): { readonly stop: () => void } => {
  const plays = {
    animate: (): Animation => anAnimation().animation,
    getAnimations: (): Animation[] => [],
  };
  const own = Object.keys(plays).map(
    (name) => [name, Object.getOwnPropertyDescriptor(Element.prototype, name)] as const,
  );
  for (const [name, value] of Object.entries(plays))
    Object.defineProperty(Element.prototype, name, { configurable: true, value });
  return {
    stop: (): void => {
      for (const [name, was] of own)
        if (was === undefined) Reflect.deleteProperty(Element.prototype, name);
        else Object.defineProperty(Element.prototype, name, was);
    },
  };
};

/** The browser's answers for a person who asked for less motion. */
export const lessMotion = ((query: string) => ({
  matches: query.includes('reduce'),
  media: query,
  addEventListener: (): void => undefined,
  removeEventListener: (): void => undefined,
})) as unknown as typeof globalThis.matchMedia;

/** Runs `check` as for a person who asked for less motion. */
export const withLessMotion = (check: () => void): void => {
  const own = globalThis.matchMedia;
  globalThis.matchMedia = lessMotion;
  try {
    check();
  } finally {
    globalThis.matchMedia = own;
  }
};
