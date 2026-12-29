/**
 * A segmented control's track whose raised key slides to the chosen segment (owner, after v0.10.0: the view switchers move): the
 * rows' density, and the Overview's Dashboard | Table. The key is one element behind the segments, moved by `transform` alone
 * with the Web Animations API, from where it is drawn now, so a choice made mid-slide carries on from there (`apple-design`,
 * interruptible). Its width is set at once and the move scales from the old width, never animating a layout property. Under
 * reduced motion it is put in place at once. The chosen segment is the one marked `aria-pressed` or `aria-selected`.
 */
import { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../ui/cn';
import { parseDuration } from '../../../ui/motion';
import { prefersReducedMotion } from '../../../ui/reduced-motion';
import { freeze } from '../../shell/nav-motion';

const CHOSEN = '[aria-pressed="true"], [aria-selected="true"]';

/**
 * The track is a well, a tone below what it sits on, with no line round it; the chosen segment's key is raised and wears a
 * button's soft edge (D-400), so the choice reads by more than its shadow.
 */
const segmentTrackClasses =
  '*:chosen-forced relative isolate inline-flex shrink-0 rounded-primary bg-surface-well p-0-5';

/** Where the key goes: under the chosen segment, measured from the track's own left edge. */
const placeOf = (track: HTMLElement): { readonly left: number; readonly width: number } | null => {
  const chosen = track.querySelector<HTMLElement>(CHOSEN);
  if (chosen === null) return null;
  return { left: chosen.offsetLeft, width: chosen.offsetWidth };
};

/** The key's own look: a raised button's surface and soft edge. */
const KEY_LOOK = 'bg-table-surface inset-ring-button-edge';

export const SegmentTrack = ({
  chosen,
  className,
  keyLook = KEY_LOOK,
  children,
  ...rest
}: {
  /** What is chosen now: the key moves when it changes. */
  readonly chosen: string;
  readonly className?: string;
  /** The key's fill and edge, when a track's choices wear a tone of their own (an idea's evaluation). */
  readonly keyLook?: string;
  readonly children: React.ReactNode;
} & Pick<React.HTMLAttributes<HTMLDivElement>, 'role' | 'aria-label'>): React.JSX.Element => {
  const track = useRef<HTMLDivElement>(null);
  const key = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const drawn = useRef(false);
  useLayoutEffect(() => {
    const box = track.current;
    const mark = key.current;
    if (box === null || mark === null) return;
    const place = placeOf(box);
    if (place === null) {
      mark.style.opacity = '0';
      drawn.current = true;
      placed.current = false;
      return;
    }
    const was = placed.current ? mark.getBoundingClientRect() : null;
    // A first choice made on a track drawn with none (an idea not yet scored): the key rises in place rather than appearing.
    const rises = !placed.current && drawn.current;
    drawn.current = true;
    const boxLeft = box.getBoundingClientRect().left;
    freeze([mark], false);
    mark.style.width = `${String(place.width)}px`;
    mark.style.transform = `translateX(${String(place.left)}px)`;
    mark.style.opacity = '1';
    placed.current = true;
    if (prefersReducedMotion() || typeof mark.animate !== 'function') return;
    const css = getComputedStyle(document.documentElement);
    if (rises) {
      mark.animate(
        [
          { opacity: 0, transform: `translateX(${String(place.left)}px) scale(0.92)` },
          { opacity: 1, transform: `translateX(${String(place.left)}px) scale(1)` },
        ],
        {
          duration: parseDuration(css.getPropertyValue('--duration-view-line')),
          easing: css.getPropertyValue('--easing-standard').trim() || 'ease',
        },
      );
      return;
    }
    if (was === null) return;
    // From where it is drawn now (its presentation value, mid-slide too), at the width it had.
    const fromLeft = was.left - boxLeft;
    if (Math.abs(fromLeft - place.left) < 1 && Math.abs(was.width - place.width) < 1) return;
    mark.animate(
      [
        {
          transform: `translateX(${String(fromLeft)}px) scaleX(${String(was.width / place.width)})`,
        },
        { transform: `translateX(${String(place.left)}px) scaleX(1)` },
      ],
      {
        duration: parseDuration(css.getPropertyValue('--duration-view-line')),
        easing: css.getPropertyValue('--easing-standard').trim() || 'ease',
      },
    );
  }, [chosen]);
  // The segments change width with the window (a phone's tab is its glyph alone) and as the font arrives: the key follows, unmoved.
  useLayoutEffect(() => {
    const box = track.current;
    const mark = key.current;
    if (box === null || mark === null || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      const place = placeOf(box);
      if (place === null || mark.getAnimations().length > 0) return;
      mark.style.width = `${String(place.width)}px`;
      mark.style.transform = `translateX(${String(place.left)}px)`;
    });
    watch.observe(box);
    return (): void => {
      watch.disconnect();
    };
  }, []);
  return (
    <div ref={track} {...rest} className={cn(segmentTrackClasses, className)}>
      <span
        ref={key}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-0-5 bottom-0-5 left-0 -z-10 origin-left rounded-segment opacity-0 shadow-work-segment inset-ring transition-colors duration-hover ease-standard',
          keyLook,
        )}
      />
      {children}
    </div>
  );
};
