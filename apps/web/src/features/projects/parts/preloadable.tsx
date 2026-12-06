/**
 * A project screen's next chunks — its other views and the item panel — fetched while the screen is idle, and drawn without a
 * fallback once they are here (D-369).
 *
 * The first opening of the Board or of the panel took 0.3 to 0.5 s even with the CPU at full speed: the chunk's fetch, then
 * React holding back the content of a Suspense boundary that had just shown its fallback, for up to 300 ms, so that a burst
 * of arrivals is drawn at once. Fetching the chunk while idle takes away the first; `preloadable` takes away the second, as a
 * component whose chunk is already here is drawn directly, never through `lazy`, so nothing suspends.
 */
import { createElement, lazy, useEffect, useState, type ComponentType } from 'react';

interface Module<Props> {
  readonly default: ComponentType<Props>;
}

export interface Preloadable<Props> {
  /** The component: drawn directly when its chunk is here, through `lazy` (and the nearest Suspense) when it is not. */
  readonly Component: ComponentType<Props>;
  /** Fetches the chunk, once; a failed fetch is forgotten, so the next asks again. */
  readonly preload: () => Promise<ComponentType<Props>>;
}

export const preloadable = <Props extends object>(
  load: () => Promise<Module<Props>>,
): Preloadable<Props> => {
  let ready: ComponentType<Props> | null = null;
  let loading: Promise<ComponentType<Props>> | null = null;
  const preload = (): Promise<ComponentType<Props>> => {
    loading ??= load().then(
      (module) => {
        ready = module.default;
        return module.default;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
    return loading;
  };
  const Lazy = lazy(async () => ({ default: await preload() }));
  const Component = (props: Props): React.ReactNode => {
    // Chosen once for the life of this element: changing from the lazy one to the direct one would mount it again.
    const [Direct] = useState(() => ready);
    return Direct === null ? createElement(Lazy, props) : createElement(Direct, props);
  };
  return { Component, preload };
};

/** How long the browser may wait for an idle moment before the chunks are fetched anyway. */
const IDLE_WITHIN_MS = 2_000;
/** Where the browser cannot say when it is idle (Safari): soon after the screen is drawn. */
const IDLE_FALLBACK_MS = 300;

/**
 * Runs each preload once the page is idle after the screen that calls it is drawn. A failed fetch is not reported here:
 * nothing was asked for yet, and the opening that needs the chunk fetches it again and says so if it fails.
 */
export const usePreloadWhenIdle = (preloads: readonly (() => Promise<unknown>)[]): void => {
  useEffect(() => {
    const run = (): void => {
      for (const preload of preloads) {
        preload().catch(() => undefined);
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(run, { timeout: IDLE_WITHIN_MS });
      return (): void => {
        window.cancelIdleCallback(handle);
      };
    }
    const handle = window.setTimeout(run, IDLE_FALLBACK_MS);
    return (): void => {
      window.clearTimeout(handle);
    };
  }, [preloads]);
};
