/**
 * Room for the bar for chosen rows (`parts/selection-bar.tsx`), which a DOM without layout cannot measure: every action is 100
 * wide, the count 80, its number alone 20, an icon 30, the line before Clear 10, what could not be changed 200, what is said of a
 * change on its way 140, with nothing between them; and its list is as wide as a test makes it.
 */
import { act } from '@testing-library/react';

const PART_WIDTH: Readonly<Record<string, number>> = {
  count: 80,
  number: 20,
  wait: 140,
  icon: 30,
  line: 10,
  failure: 200,
};
const ACTION_WIDTH = 100;

const BAR = '[data-selection-bar]';

/** Defines `name` on `target` until the function returned is called. */
const define = (target: object, name: string, descriptor: PropertyDescriptor): (() => void) => {
  const real = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, ...descriptor });
  return (): void => {
    if (real === undefined) Reflect.deleteProperty(target, name);
    else Object.defineProperty(target, name, real);
  };
};

const widthOf = (element: Element): number | undefined => {
  if (element.hasAttribute('data-measure-action')) return ACTION_WIDTH;
  return PART_WIDTH[element.getAttribute('data-measure') ?? ''];
};

export interface BarRoom {
  /** Makes the bar's list this wide, as a window made narrower or wider does. */
  readonly resize: (width: number) => void;
  readonly restore: () => void;
}

/** Lays out every bar for chosen rows drawn until `restore`, its list `width` wide. */
export const barRoom = (width: number): BarRoom => {
  let room = width;
  const watching = new Map<Element, (() => void)[]>();
  const rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
    ?.value as (this: Element) => DOMRect;
  const RealObserver = globalThis.ResizeObserver;
  class Watch extends RealObserver {
    readonly #changed: () => void;
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      this.#changed = (): void => {
        callback([], this);
      };
    }
    override observe(target: Element): void {
      super.observe(target);
      watching.set(target, [...(watching.get(target) ?? []), this.#changed]);
    }
  }
  const undo = [
    define(HTMLElement.prototype, 'offsetParent', {
      get(this: HTMLElement): Element | null {
        return this.matches(BAR) ? this.parentElement : null;
      },
    }),
    define(HTMLElement.prototype, 'clientWidth', {
      get(this: HTMLElement): number {
        return this.querySelector(`:scope > ${BAR}`) === null ? 0 : room;
      },
    }),
    define(Element.prototype, 'getBoundingClientRect', {
      value(this: Element): DOMRect {
        const measured = widthOf(this);
        return measured === undefined ? rect.call(this) : DOMRect.fromRect({ width: measured });
      },
    }),
    define(globalThis, 'ResizeObserver', { writable: true, value: Watch }),
  ];
  return {
    resize: (next): void => {
      room = next;
      const list = document.querySelector(BAR)?.parentElement;
      act(() => {
        for (const changed of list == null ? [] : (watching.get(list) ?? [])) changed();
      });
    },
    restore: (): void => {
      for (const put of undo) put();
    },
  };
};
