/**
 * How a place on the rail looks: a square, its glyph, its name for a screen reader and in a tip
 * that opens inward, and the one signal it is owed (D-110).
 *
 * The places themselves are links that already existed — the inbox, the open questions, search —
 * so they keep their own files and their own data, and take their shape from here. That keeps
 * one rail without the rail knowing what an inbox counts.
 */
import { Icon, type GlyphName } from '../../components/icon';
import { RailGlyph, type RailGlyphName } from '../../components/drawn-glyphs';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';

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

/** A glyph on the rail: the design's own drawing where it has one. */
export const RailMark = ({ glyph }: { readonly glyph: GlyphName }): React.JSX.Element => {
  const drawn = DRAWN[glyph];
  return drawn === undefined ? <Icon name={glyph} size="lg" /> : <RailGlyph name={drawn} />;
};

/** The classes of a rail place (40px square, radius 10), at rest or as the current page. */
export const railItemClasses = (current: boolean): string =>
  cn(
    'relative inline-grid size-rail-item shrink-0 place-items-center rounded-lg transition-colors duration-hover ease-standard max-narrow:h-touch max-narrow:w-touch',
    current
      ? 'bg-nav-selected text-accent-text'
      : 'text-nav-ink-muted hover:bg-nav-hover hover:text-nav-ink',
  );

/**
 * The classes of a product's door: 56px wide, its glyph and its 11px name under it, at rest or while its module is open. The
 * open module's tint is the rail's one moving indicator (`rail.tsx`), drawn behind the doors, so the door itself stays clear.
 */
export const railDoorClasses = (current: boolean): string =>
  cn(
    'relative flex w-door flex-col items-center gap-0-75 rounded-lg pt-1-5 pb-1-25 text-door transition-colors duration-hover ease-standard max-narrow:min-h-touch',
    current ? 'text-accent-text' : 'text-nav-ink-muted hover:bg-nav-hover hover:text-nav-ink',
  );

interface RailItemContentProps {
  readonly glyph: GlyphName;
  readonly label: string;
  /**
   * A count at the corner, or a dot that says it in words; never both. Both are the danger fill, ringed in the rail's
   * colour, as the design draws the inbox's count.
   */
  readonly signal?:
    | { readonly kind: 'count'; readonly text: string }
    | { readonly kind: 'dot'; readonly words: string };
}

export const RailItemContent = ({
  glyph,
  label,
  signal,
}: RailItemContentProps): React.JSX.Element => (
  <>
    <RailMark glyph={glyph} />
    <VisuallyHidden>{label}</VisuallyHidden>
    {signal?.kind === 'count' ? (
      <span className="absolute top-0-75 right-hair inline-flex h-3-5 min-w-3-5 items-center justify-center rounded-pill border-marker border-nav-rail bg-danger-fill px-0-75 text-badge-count text-on-accent tabular-nums">
        {signal.text}
      </span>
    ) : null}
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
