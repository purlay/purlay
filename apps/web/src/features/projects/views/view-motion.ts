/**
 * The content's move when the view changes (views spec §8): the old view fades out moving 6px away, first and faster; the new one
 * comes 12px from the side its tab sits on and fades in a moment later. Only `transform` and `opacity` move, by the Web
 * Animations API: a new choice freezes whatever is running where it is drawn and starts from there. Under reduced motion both
 * are a 120 ms fade in place (`duration-calm`). A change inside a view (a filter, a sort) is drawn again in place, unmoved.
 *
 * The leaving view is a still copy of what was drawn — the views draw only their window of rows, so the copy is small — out of
 * reach of the keyboard and a screen reader, in a layer of its own that React never fills; the new view is drawn at once.
 */
import { lengthPx } from '@purlay/tokens';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { parseDuration } from '../../../ui/motion';
import { prefersReducedMotion } from '../../../ui/reduced-motion';
import { freeze, shiftX } from '../../shell/nav-motion';

const css = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const ms = (name: string): number => parseDuration(css(name));

/** How far the old view moves away and the new one travels, in pixels. */
const LEAVE_PX = lengthPx['space-1-5'];
const ARRIVE_PX = lengthPx['space-3'];

export interface ViewMotion {
  /** The view's own element: what moves in. */
  readonly content: React.RefObject<HTMLDivElement | null>;
  /** An empty layer over it, where the copy of the leaving view is drawn. */
  readonly layer: React.RefObject<HTMLDivElement | null>;
  /** Moves the drawn view out toward `to`, before the address changes; `order` is the bar's. */
  readonly leave: (from: string, to: string, order: readonly string[]) => void;
  /** The side the next view arrives from: 1 from the right, -1 from the left, 0 for none asked (Back, a link). */
  readonly side: React.RefObject<number>;
}

export const useViewMotion = (): ViewMotion => {
  const content = useRef<HTMLDivElement | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const side = useRef(0);

  const leave = useCallback((from: string, to: string, ids: readonly string[]): void => {
    const element = content.current;
    const over = layer.current;
    if (element === null || over === null || typeof element.animate !== 'function') return;
    side.current = Math.sign(ids.indexOf(to) - ids.indexOf(from)) || 1;
    // What is moving now stops where it is drawn, so the copy starts from there.
    freeze([element], false);
    over.replaceChildren();
    const copy = element.cloneNode(true);
    if (!(copy instanceof HTMLElement)) return;
    for (const marked of copy.querySelectorAll('[id]')) marked.removeAttribute('id');
    copy.removeAttribute('id');
    copy.style.height = `${String(element.offsetHeight)}px`;
    copy.style.overflow = 'hidden';
    element.style.transform = '';
    element.style.opacity = '';
    over.append(copy);
    const calm = prefersReducedMotion();
    const leaving = copy.animate(
      [{ opacity: 0, transform: calm ? 'none' : shiftX(-LEAVE_PX * side.current) }],
      {
        duration: calm ? ms('--duration-calm') : ms('--duration-view-out'),
        easing: css('--easing-exit') || 'ease-in',
        fill: 'forwards',
      },
    );
    leaving.addEventListener('finish', () => {
      copy.remove();
    });
  }, []);

  return { content, layer, leave, side };
};

/** Moves the new view in once it is drawn, from the side `leave` chose. */
export const useViewArrival = ({ content, side }: ViewMotion, currentId: string): void => {
  useLayoutEffect(() => {
    const element = content.current;
    const from = side.current;
    side.current = 0;
    if (element === null || from === 0 || typeof element.animate !== 'function') return;
    const calm = prefersReducedMotion();
    element.animate(
      [
        { opacity: 0, transform: calm ? 'none' : shiftX(ARRIVE_PX * from) },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: calm ? ms('--duration-calm') : ms('--duration-view-in'),
        delay: calm ? 0 : ms('--duration-view-delay'),
        easing: css('--easing-enter') || 'ease-out',
        fill: 'backwards',
      },
    );
  }, [content, side, currentId]);
};
