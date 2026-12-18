/**
 * How a place on the rail looks: a square, its glyph, its name for a screen reader and in a tip
 * that opens inward, and the one signal it is owed (D-110).
 *
 * The places themselves are links that already existed — the inbox, the open questions, search —
 * so they keep their own files and their own data, and take their shape from here. That keeps
 * one rail without the rail knowing what an inbox counts.
 */
import { Icon, type GlyphName } from '../../components/icon';
import { RAIL_GLYPHS, RailGlyph, type RailGlyphName } from '../../components/drawn-glyphs';
import { useEffect, useRef } from 'react';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { arrive, navMotion, shiftY } from './nav-motion';

/**
 * The places the approved design draws with its own lines (2026-11-30); any other place keeps the icon set's glyph at the
 * same size, in the same square.
 */
const DRAWN: Partial<Record<GlyphName, RailGlyphName>> = {
  channels: 'chat',
  projects: 'projects',
  inbox: 'inbox',
  search: 'search',
  saved: 'saved',
};

const isDrawn = (glyph: GlyphName | RailGlyphName): glyph is RailGlyphName => glyph in RAIL_GLYPHS;

/** A glyph on the rail: the design's own drawing where it has one. */
export const RailMark = ({
  glyph,
}: {
  readonly glyph: GlyphName | RailGlyphName;
}): React.JSX.Element => {
  const drawn = isDrawn(glyph) ? glyph : DRAWN[glyph];
  return drawn === undefined ? (
    <Icon name={glyph as GlyphName} size="lg" />
  ) : (
    <RailGlyph name={drawn} />
  );
};

/**
 * What a place stands on (D-437): the rail itself (a shared place at the foot), whose hover is a step under the rail, or the
 * open door's tray, whose hover is the left menu's. A place on the tray carries its name under its glyph on a narrow window,
 * where no tip opens under a finger.
 */
export type RailGround = 'rail' | 'tray';

/** The classes of a rail place (40px square, radius 10), at rest or as the current page, on its ground. */
export const railItemClasses = (current: boolean, ground: RailGround = 'rail'): string =>
  cn(
    'relative inline-grid size-rail-item shrink-0 place-items-center rounded-row transition-colors duration-hover ease-standard',
    ground === 'rail'
      ? 'max-narrow:h-touch max-narrow:w-touch'
      : 'max-narrow:flex max-narrow:h-auto max-narrow:min-h-touch max-narrow:w-door max-narrow:flex-col max-narrow:items-center max-narrow:gap-0-75 max-narrow:pt-1 max-narrow:pb-1-25',
    current
      ? 'bg-nav-selected text-accent-text'
      : cn(
          'text-nav-ink-muted hover:text-nav-ink',
          ground === 'rail' ? 'hover:bg-nav-rail-hover' : 'hover:bg-nav-hover',
        ),
  );

/**
 * The classes of a product's door: 56px wide, its glyph and its 11px name under it, at rest or while its module is open. The
 * open module's tint is the rail's one moving indicator (`rail.tsx`), drawn behind the doors, so the door itself stays clear.
 */
export const railDoorClasses = (current: boolean): string =>
  cn(
    'relative flex w-door flex-col items-center gap-0-75 rounded-row pt-1 pb-1-25 text-door transition-colors duration-hover ease-standard max-narrow:min-h-touch',
    current ? 'text-accent-text' : 'text-nav-ink-muted hover:bg-nav-rail-hover hover:text-nav-ink',
  );

interface RailItemContentProps {
  readonly glyph: GlyphName | RailGlyphName;
  readonly label: string;
  /** On the open door's tray: the name is drawn under the glyph on a narrow window, and heard everywhere. */
  readonly ground?: RailGround;
  /**
   * What the place is owed at its corner: a count or a dot of what waits for the person (the danger fill, ringed in the rail's
   * colour, as the design draws the inbox's count), or a neutral count of what the page holds (My work's open items, D-437),
   * a tone off the tray and said in words. Never two.
   */
  readonly signal?:
    | { readonly kind: 'count'; readonly text: string }
    | { readonly kind: 'dot'; readonly words: string }
    | { readonly kind: 'tally'; readonly text: string; readonly words: string };
}

export const RailItemContent = ({
  glyph,
  label,
  ground = 'rail',
  signal,
}: RailItemContentProps): React.JSX.Element => (
  <>
    <RailMark glyph={glyph} />
    {ground === 'tray' ? (
      // One name, heard everywhere and seen on a narrow window: two would be a name a screen reader hears twice. Seen, it is
      // centred under the glyph like a door's, and kept inside the tray: a long name wraps and a long word is hyphenated in
      // the page's language ("Kaydedilenler"), where one line would spill past the tray's edge.
      <span className="sr-only max-narrow:not-sr-only max-narrow:max-w-full max-narrow:text-center max-narrow:text-door max-narrow:font-normal max-narrow:hyphens-auto max-narrow:wrap-break-word">
        {label}
      </span>
    ) : (
      <VisuallyHidden>{label}</VisuallyHidden>
    )}
    {signal?.kind === 'count' ? (
      <span className="absolute top-0-75 right-hair inline-flex h-4 min-w-4 items-center justify-center rounded-pill bg-danger-fill ring-2 ring-nav-rail px-0-75 text-badge-count text-on-accent tabular-nums">
        {signal.text}
      </span>
    ) : null}
    {signal?.kind === 'tally' ? <Tally text={signal.text} words={signal.words} /> : null}
    {signal?.kind === 'dot' ? (
      <>
        <span
          aria-hidden="true"
          className="absolute top-2 right-2 size-dot rounded-pill border-hairline border-nav-rail bg-danger-fill"
        />
        <VisuallyHidden> {signal.words}</VisuallyHidden>
      </>
    ) : null}
  </>
);

/**
 * A place's neutral count at its corner, said in words after its name. A count that changes lifts by a hair and settles (the
 * step's length; nothing under reduced motion), so a number that moved is seen to (MW4); the first one is drawn still.
 */
const Tally = ({
  text,
  words,
}: {
  readonly text: string;
  readonly words: string;
}): React.JSX.Element => {
  const shown = useRef<HTMLSpanElement>(null);
  const was = useRef(text);
  useEffect(() => {
    if (was.current === text) return;
    was.current = text;
    const motion = navMotion();
    arrive(
      shown.current,
      { transform: shiftY(-motion.countLift) },
      { duration: motion.pageIn, easing: motion.enter, calm: 'still' },
    );
  }, [text]);
  return (
    <>
      <span
        aria-hidden="true"
        data-rail-tally
        className="absolute top-0-75 right-hair inline-flex h-4 min-w-4 items-center justify-center rounded-pill bg-work-nav-count ring-2 ring-nav-surface px-0-75 text-badge-count text-nav-ink tabular-nums max-narrow:right-1"
      >
        <span ref={shown} className="inline-block">
          {text}
        </span>
      </span>
      <VisuallyHidden>{`, ${words}`}</VisuallyHidden>
    </>
  );
};
