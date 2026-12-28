/**
 * What is in view, said by the test: its DOM lays nothing out, so the observer it comes with never calls back. An element is
 * told as soon as it is watched whether it is in view, as a browser does, and again when `bring` says it has come.
 */
import { act } from '@testing-library/react';

export interface InView {
  /** What the watched elements were measured against, as each observer was made. */
  readonly made: (IntersectionObserverInit | undefined)[];
  readonly bring: (element: Element) => Promise<void>;
  readonly restore: () => void;
}

export const installInView = (isInView: (element: Element) => boolean = () => true): InView => {
  const original = globalThis.IntersectionObserver;
  const watched = new Map<Element, (isIntersecting: boolean) => void>();
  const made: (IntersectionObserverInit | undefined)[] = [];
  globalThis.IntersectionObserver = class {
    private readonly callback: IntersectionObserverCallback;
    private readonly mine = new Set<Element>();
    public constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.callback = callback;
      made.push(options);
    }
    public observe(target: Element): void {
      const tell = (isIntersecting: boolean): void => {
        this.callback(
          [{ target, isIntersecting } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      };
      this.mine.add(target);
      watched.set(target, tell);
      queueMicrotask(() => {
        if (watched.get(target) === tell) tell(isInView(target));
      });
    }
    public disconnect(): void {
      for (const target of this.mine) watched.delete(target);
    }
  } as unknown as typeof IntersectionObserver;
  return {
    made,
    bring: async (element): Promise<void> => {
      await act(async () => {
        watched.get(element)?.(true);
        await Promise.resolve();
      });
    },
    restore: (): void => {
      globalThis.IntersectionObserver = original;
    },
  };
};
