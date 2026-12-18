/**
 * The rail's motion when the open module changes (D-437, `UX.md` §9): 300 ms in all, in the token lengths, on `transform` and
 * `opacity` alone, by the Web Animations API (`nav-motion.ts`).
 *
 * 1. What leaves goes first and faster: a copy of the old places and their tray, out of reach (`inert`, `aria-hidden`), lifts
 *    out upward and fades over the exit's length (`duration-exit`, `easing-exit`). The real ones are already folded away.
 * 2. After the page's short wait (`duration-page-delay`) the doors slide to their new places (`duration-layout`), the tint from
 *    the door it was on to the one chosen (`duration-module`), and the new tray comes with its door, fading in.
 * 3. Once the old places are gone (`duration-exit`), the new ones drop in under their door (`duration-arrive`, `easing-enter`).
 *
 * A new change stops what runs where it is drawn and starts from there: every position is measured as the layout's offset
 * (which a running transform does not move) plus what the running motion adds to it now. Under reduced motion nothing slides:
 * what leaves and what arrives fade over the calm fade's length, and the doors and the tint are drawn at their new places.
 *
 * The tray and the tint are one element each, behind the doors, placed here after every draw from the open group and the
 * current door; a group that changes size (a count arriving, a name wrapping) moves them with it.
 */
import { useLayoutEffect, useRef } from 'react';
import { arrive, freeze, leave, navMotion, shiftY } from './nav-motion';

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/** Where everything was at the end of the last draw, at rest, and a copy of the open places to lift out if they leave. */
interface Snapshot {
  readonly open: string | null;
  readonly groups: ReadonlyMap<string, number>;
  readonly tray: Box | null;
  readonly tint: Box | null;
  readonly places: { readonly copy: HTMLElement; readonly box: Box } | null;
}

const groupsOf = (container: HTMLElement): HTMLElement[] =>
  [...container.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.dataset['railGroup'] !== undefined,
  );

const groupOf = (container: HTMLElement, module: string | null): HTMLElement | null =>
  module === null
    ? null
    : (groupsOf(container).find((group) => group.dataset['railGroup'] === module) ?? null);

const boxOf = (group: HTMLElement): Box => ({
  top: group.offsetTop,
  left: group.offsetLeft,
  width: group.offsetWidth,
  height: group.offsetHeight,
});

/** The tint's box in the container: the current door's, in its group, under the group's own offset. */
const tintBoxOf = (container: HTMLElement): Box | null => {
  const door = container.querySelector<HTMLElement>('[data-door-current]');
  const group = door?.closest<HTMLElement>('[data-rail-group]') ?? null;
  return door === null || group === null
    ? null
    : {
        top: group.offsetTop + door.offsetTop,
        left: group.offsetLeft + door.offsetLeft,
        width: door.offsetWidth,
        height: door.offsetHeight,
      };
};

const placeAt = (element: HTMLElement | null, box: Partial<Box>): void => {
  if (element === null) return;
  for (const [side, value] of Object.entries(box))
    element.style.setProperty(side, `${String(value)}px`);
};

/** The vertical offset a transform as CSS writes it draws (`none`, a matrix or `translateY(-4px)`); 0 when it cannot be read. */
const offsetOf = (transform: unknown): number => {
  if (typeof transform !== 'string' || transform === '' || transform === 'none') return 0;
  try {
    const y = new DOMMatrixReadOnly(transform).m42;
    return Number.isFinite(y) ? y : 0;
  } catch {
    // A transform in a unit this cannot read is drawn where it rests: no offset is better than a wrong one.
    return 0;
  }
};

/**
 * Where this module's running motion draws an element that has no box (its places, folded away a moment ago, which a browser
 * reads as `none`): between its first and last frame, at the motion's progress.
 */
const offsetOfMotion = (element: Element): number => {
  const effect = element
    .getAnimations()
    .find((animation) => !('animationName' in animation))?.effect;
  if (effect === null || effect === undefined || !('getKeyframes' in effect)) return 0;
  const frames = (effect as KeyframeEffect).getKeyframes();
  const progress = effect.getComputedTiming().progress ?? 0;
  // A motion started from where another left it has one frame: it starts from the value written on the element.
  const from =
    frames.length > 1
      ? offsetOf(frames[0]?.['transform'])
      : offsetOf((element as HTMLElement).style.transform);
  const to = offsetOf(frames.at(-1)?.['transform']);
  return from + (to - from) * progress;
};

/** What a running motion adds to an element's place now, and how opaque it is drawn. */
const drawn = (element: Element | null): { readonly y: number; readonly opacity: number } => {
  if (element === null) return { y: 0, opacity: 1 };
  const style = getComputedStyle(element);
  const opacity = Number.parseFloat(style.opacity);
  const y =
    (style.transform === '' || style.transform === 'none') &&
    typeof element.getAnimations === 'function'
      ? offsetOfMotion(element)
      : offsetOf(style.transform);
  return { y, opacity: Number.isFinite(opacity) ? opacity : 1 };
};

/** Stops what this module runs on the elements, and takes off what it wrote: the next motion is given its start. */
const stop = (elements: readonly (HTMLElement | null)[]): void => {
  freeze(elements, false);
  for (const element of elements) {
    element?.style.removeProperty('transform');
    element?.style.removeProperty('opacity');
  }
};

/** A copy of a module's old places or tray, out of reach, where they were drawn, to lift out. */
const ghostOf = (
  original: HTMLElement,
  module: string,
  box: Partial<Box>,
  opacity: number,
  layer: Element,
): HTMLElement => {
  const ghost = original.cloneNode(true) as HTMLElement;
  for (const element of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) {
    for (const name of ['id', 'data-rove', 'data-rove-current', 'data-rail-places', 'hidden'])
      element.removeAttribute(name);
  }
  ghost.setAttribute('data-rail-ghost', module);
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.style.position = 'absolute';
  ghost.style.opacity = String(opacity);
  placeAt(ghost, box);
  layer.append(ghost);
  return ghost;
};

const snapshotOf = (container: HTMLElement, open: string | null): Snapshot => {
  const group = groupOf(container, open);
  const places = group?.querySelector<HTMLElement>('[data-rail-places]') ?? null;
  return {
    open,
    groups: new Map(
      groupsOf(container).map((each) => [each.dataset['railGroup'] ?? '', each.offsetTop]),
    ),
    tray: group === null ? null : boxOf(group),
    tint: tintBoxOf(container),
    places:
      group === null || places === null
        ? null
        : {
            copy: places.cloneNode(true) as HTMLElement,
            box: {
              top: group.offsetTop + places.offsetTop,
              left: group.offsetLeft + places.offsetLeft,
              width: places.offsetWidth,
              height: places.offsetHeight,
            },
          },
  };
};

const play = (container: HTMLElement, was: Snapshot, now: Snapshot): void => {
  const motion = navMotion();
  const tray = container.querySelector<HTMLElement>(':scope > [data-rail-tray]');
  const tint = container.querySelector<HTMLElement>(':scope > [data-door-tint]');
  const layer = container.querySelector(':scope > [data-rail-ghosts]');
  const groups = groupsOf(container);
  const leavingGroup = groupOf(container, was.open);
  const leaving = leavingGroup?.querySelector<HTMLElement>('[data-rail-places]');
  const arriving = groupOf(container, now.open)?.querySelector<HTMLElement>('[data-rail-places]');
  // Where everything is drawn now, before what runs is stopped: an interrupted change starts from there.
  const live = new Map(
    [...groups, tray, tint, leaving ?? null].map((element) => [element, drawn(element)]),
  );
  const liveOf = (element: HTMLElement | null): { readonly y: number; readonly opacity: number } =>
    live.get(element) ?? { y: 0, opacity: 1 };
  // A change turned back before it is done: the module arriving is still leaving as a copy. Its places and tray take over
  // from that copy where it is drawn, so nothing vanishes for a frame and comes back from nothing.
  const stillLeaving = [
    ...(layer?.querySelectorAll<HTMLElement>('[data-rail-ghost]') ?? []),
  ].filter((copy) => now.open !== null && copy.dataset['railGhost'] === now.open);
  const copyOf = (
    tray: boolean,
  ): { readonly top: number; readonly y: number; readonly opacity: number } | null => {
    const copy = stillLeaving.find((each) => each.hasAttribute('data-rail-tray') === tray);
    return copy === undefined
      ? null
      : { top: Number.parseFloat(copy.style.top) || 0, ...drawn(copy) };
  };
  const returning = { places: copyOf(false), tray: copyOf(true) };
  for (const ghost of layer?.querySelectorAll('[data-rail-ghost]') ?? []) ghost.remove();
  stop([...groups, tray, tint, leaving ?? null, arriving ?? null]);

  // 1. What leaves.
  if (layer !== null) {
    // The tray first, so the places paint over it.
    // Each where it is drawn: its rest, and what a running motion adds to it (the places ride their group's).
    const copies = [
      ...(was.tray === null || tray === null
        ? []
        : [
            ghostOf(
              tray,
              was.open ?? '',
              { ...was.tray, top: was.tray.top + liveOf(tray).y },
              liveOf(tray).opacity,
              layer,
            ),
          ]),
      ...(was.places === null
        ? []
        : [
            ghostOf(
              was.places.copy,
              was.open ?? '',
              {
                ...was.places.box,
                top: was.places.box.top + liveOf(leavingGroup).y + liveOf(leaving ?? null).y,
              },
              liveOf(leaving ?? null).opacity,
              layer,
            ),
          ]),
    ];
    for (const copy of copies)
      leave(
        copy,
        { opacity: 0, transform: shiftY(-motion.placeRise) },
        { duration: motion.exit, easing: motion.exitEasing },
        () => {
          copy.remove();
        },
      );
  }

  // 2. The doors, the tint and the tray.
  const slide = { duration: motion.layout, delay: motion.pageDelay, easing: motion.standard };
  const fromOf = (group: HTMLElement): number => {
    const module = group.dataset['railGroup'] ?? '';
    return (was.groups.get(module) ?? group.offsetTop) + liveOf(group).y - group.offsetTop;
  };
  for (const group of groups) {
    const from = fromOf(group);
    if (Math.abs(from) < 0.5) continue;
    arrive(group, { transform: shiftY(from), opacity: 1 }, { ...slide, calm: 'still' });
  }
  if (was.tint !== null && now.tint !== null && tint !== null) {
    const from = was.tint.top + liveOf(tint).y - now.tint.top;
    if (Math.abs(from) >= 0.5)
      arrive(
        tint,
        { transform: shiftY(from), opacity: 1 },
        { ...slide, duration: motion.module, calm: 'still' },
      );
  }
  const openGroup = groupOf(container, now.open);
  if (tray !== null && openGroup !== null)
    arrive(
      tray,
      { transform: shiftY(fromOf(openGroup)), opacity: returning.tray?.opacity ?? 0 },
      slide,
    );

  // 3. What arrives: after what leaves, or at once from its copy when it was leaving itself.
  if (
    returning.places !== null &&
    arriving !== undefined &&
    arriving !== null &&
    openGroup !== null
  ) {
    const rest = openGroup.offsetTop + arriving.offsetTop + fromOf(openGroup);
    arrive(
      arriving,
      {
        opacity: returning.places.opacity,
        transform: shiftY(returning.places.top + returning.places.y - rest),
      },
      { duration: motion.arrive, easing: motion.enter },
    );
    return;
  }
  arrive(
    arriving ?? null,
    { opacity: 0, transform: shiftY(-motion.placeRise) },
    { duration: motion.arrive, delay: motion.exit, easing: motion.enter },
  );
};

/** Draws the tray on the open group and the tint on the current door, at rest. */
const place = (container: HTMLElement, at: Pick<Snapshot, 'tray' | 'tint'>): void => {
  if (at.tray !== null)
    placeAt(container.querySelector<HTMLElement>(':scope > [data-rail-tray]'), at.tray);
  if (at.tint !== null)
    placeAt(container.querySelector<HTMLElement>(':scope > [data-door-tint]'), at.tint);
};

/** Places the tray and the tint, and plays the change of module when the open one changed since the last draw. */
export const useRailMotion = (
  container: React.RefObject<HTMLElement | null>,
  open: string | null,
): void => {
  const last = useRef<Snapshot | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (element === null) return;
    const now = snapshotOf(element, open);
    const was = last.current;
    last.current = now;
    place(element, now);
    if (was !== null && was.open !== open) play(element, was, now);
  });

  // A group that changes size without a draw of the rail (a name wrapping once the face loads) moves the tray and the tint.
  useLayoutEffect(() => {
    const element = container.current;
    const group = groupOf(element ?? document.createElement('div'), open);
    if (element === null || group === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      place(element, { tray: boxOf(group), tint: tintBoxOf(element) });
    });
    observer.observe(group);
    return (): void => {
      observer.disconnect();
    };
  }, [container, open]);
};
