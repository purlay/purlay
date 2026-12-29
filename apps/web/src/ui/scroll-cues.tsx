/** The sign at each edge of a scrolling menu that has more items past it (D-466). */
import { useEffect, useRef, useState } from 'react';
import { cn } from './cn';
import { Icon } from '../components/icon';

/** What of a scrolling menu is out of sight: items above its top, items below its foot. */
export interface ScrollEdges {
  readonly above: boolean;
  readonly below: boolean;
}

const ALL_IN_SIGHT: ScrollEdges = { above: false, below: false };

/** Whole pixels only: a fraction of one is a zoomed window's rounding, not an item out of sight. */
export const scrollEdges = ({
  scrollTop,
  clientHeight,
  scrollHeight,
}: Pick<Element, 'scrollTop' | 'clientHeight' | 'scrollHeight'>): ScrollEdges => ({
  above: Math.floor(scrollTop) > 0,
  below: Math.ceil(scrollTop + clientHeight) < scrollHeight,
});

/** The surface the items stand on, which the sign is drawn in. */
interface CueGround {
  readonly fade: string;
  readonly fill: string;
}
const MENU_GROUND: CueGround = { fade: 'to-surface-100', fill: 'bg-surface-100' };
/** The surface of a Projects menu. */
export const WORK_GROUND: CueGround = { fade: 'to-table-surface', fill: 'bg-table-surface' };

/** What scrolls the items: the menu, or a part of it that scrolls by itself. */
export const SCROLLS_ITEMS = 'data-scrolls-items';

/**
 * One edge's sign: the items fade into a strip of the menu's own surface where a chevron points the way, so no item's words run
 * under the chevron. A press on the strip scrolls on, and never reaches the item the strip hides.
 */
const ScrollCue = ({
  edge,
  ground,
  onPress,
}: {
  readonly ground: CueGround;
  readonly edge: keyof ScrollEdges;
  readonly onPress: () => void;
}): React.JSX.Element => (
  <div
    data-scroll-cue={edge}
    className={cn(
      'pointer-events-none absolute inset-x-0 flex',
      // Past the menu's own padding, to its edge: a sticky line stops short of it.
      edge === 'above' ? '-top-1 flex-col-reverse' : '-bottom-1 flex-col',
    )}
  >
    <div
      className={cn(
        'h-3 from-transparent',
        ground.fade,
        edge === 'above' ? 'bg-linear-to-t' : 'bg-linear-to-b',
      )}
    />
    <div
      className={cn(
        'pointer-events-auto flex h-6 items-center justify-center text-ink-muted',
        ground.fill,
      )}
      onClick={onPress}
    >
      <Icon name={edge === 'above' ? 'more-above' : 'more-below'} size="sm" />
    </div>
  </div>
);

/**
 * A menu's items, and the sign at each edge that has more of them (D-466), as a long menu on a Mac shows its arrows. The signs
 * hang from sticky lines of no height, so they take no room. They are drawn for the eye: a screen reader is told of every item
 * already, and the keyboard's arrows reach each one.
 *
 * It is the menu's content, so it is mounted, and listens, only while the menu is open: a feed holds two closed menus a row.
 * Radix gives the menu its room after it is drawn, which the observer sees; the person's scrolling is the rest.
 */
export const ScrollCues = ({
  ground = MENU_GROUND,
  children,
}: {
  readonly ground?: CueGround;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const top = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<ScrollEdges>(ALL_IN_SIGHT);
  const menuOf = (): Element | null =>
    top.current?.closest(`[role="menu"], [${SCROLLS_ITEMS}]`) ?? null;
  useEffect(() => {
    const menu = menuOf();
    if (menu === null) return;
    const measure = (): void => {
      const next = scrollEdges(menu);
      setEdges((now) => (now.above === next.above && now.below === next.below ? now : next));
    };
    measure();
    menu.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(menu);
    return (): void => {
      menu.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);
  /** Half the menu's height: what was at the edge stays in sight. */
  const scrollOn = (direction: 1 | -1): void => {
    const menu = menuOf();
    if (menu !== null) menu.scrollTop += (direction * menu.clientHeight) / 2;
  };
  return (
    <>
      <div ref={top} aria-hidden="true" className="sticky top-0 h-0">
        {edges.above && (
          <ScrollCue
            edge="above"
            ground={ground}
            onPress={() => {
              scrollOn(-1);
            }}
          />
        )}
      </div>
      {children}
      <div aria-hidden="true" className="sticky bottom-0 h-0">
        {edges.below && (
          <ScrollCue
            edge="below"
            ground={ground}
            onPress={() => {
              scrollOn(1);
            }}
          />
        )}
      </div>
    </>
  );
};
